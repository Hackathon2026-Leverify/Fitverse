import { z } from 'zod';
import type { Row, Sql } from '../lib/db.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import { idParam, page, text, uuid, type Ctx, type Router } from '../lib/http.ts';
import { estimateMax, settleWorkout } from '../domain/training.ts';
import { localTime } from '../lib/time.ts';

const routineBody = z.strictObject({ name: text(60), level: z.enum(['beginner', 'intermediate', 'advanced']).nullable().default(null), estMinutes: z.int().min(1).max(300).nullable().default(null),
  exercises: z.array(z.strictObject({ exerciseId: text(40), sets: z.int().min(1).max(20), reps: z.int().min(1).max(1000), weightKg: z.number().min(0).max(600).nullable().default(null), restS: z.int().min(0).max(900).default(90) })).min(1).max(30) });
const MAX_HOURS = 6;

export function trainingRoutes(api: Router, ctx: Ctx) {
  const { db } = ctx;
  api.get('/v1/exercises', {
    summary: 'Exercise library', tag: 'Training', auth: 'user', query: z.object({ category: text(40).optional(), level: z.enum(['beginner', 'intermediate', 'advanced']).optional(), search: text(60).optional() }),
    run: async ({ query: q }) => ({ exercises: await db.many(`select id, name, category, muscles, load_kind "loadKind", level, instructions, media_url "mediaUrl" from exercises where ($1::text is null or category = $1) and ($2::text is null or level = $2) and ($3::text is null or strpos(lower(name || ' ' || muscles), lower($3)) > 0) order by category, name`, [q.category ?? null, q.level ?? null, q.search ?? null]) }),
  });
  api.get('/v1/exercises/:id/progress', {
    summary: 'Your best set of an exercise in each workout', tag: 'Training', auth: 'user', params: z.object({ id: text(40) }),
    run: async ({ params, user }) => ({
      records: await db.many('select kind, value, achieved_at "achievedAt" from personal_records where user_id = $1 and exercise_id = $2', [user.id, params.id]),
      history: await db.many(`select w.id "workoutId", w.local_date "date", max(case when s.reps between 1 and 12 and s.weight_kg > 0 then round(case when s.reps = 1 then s.weight_kg else s.weight_kg * (1 + s.reps / 30.0) end, 2) end) "estimatedMaxKg", max(s.weight_kg) "topWeightKg", max(s.reps) "topReps", sum(s.distance_m)::int "distanceM", max(s.duration_s) "topDurationS"
        from workout_sets s join workouts w on w.id = s.workout_id where w.user_id = $1 and s.exercise_id = $2 and w.status = 'finished' and w.verification <> 'flagged' group by w.id order by w.started_at desc limit 100`, [user.id, params.id]),
    }),
  });

  const routineList = (where: string, params: unknown[]) => db.many(`select r.id, r.name, r.level, r.est_minutes "estMinutes", r.owner_id is null "builtIn", (select jsonb_agg(jsonb_build_object('exerciseId', x.exercise_id, 'name', e.name, 'loadKind', e.load_kind, 'sets', x.sets, 'reps', x.reps, 'weightKg', x.weight_kg, 'restS', x.rest_s) order by x.position)
    from routine_exercises x join exercises e on e.id = x.exercise_id where x.routine_id = r.id) exercises from routines r where ${where} order by r.owner_id nulls last, r.name`, params);
  async function fill(t: Sql, routineId: string, items: z.output<typeof routineBody>['exercises']) {
    const ids = [...new Set(items.map(i => i.exerciseId))], known = await t.many('select id from exercises where id = any($1::text[])', [ids]);
    if (known.length !== ids.length) throw invalid('unknown_exercise', 'One of those exercises is not in the library.');
    await t.run('delete from routine_exercises where routine_id = $1', [routineId]);
    for (const [i, x] of items.entries()) await t.run('insert into routine_exercises (routine_id, position, exercise_id, sets, reps, weight_kg, rest_s) values ($1, $2, $3, $4, $5, $6, $7)', [routineId, i, x.exerciseId, x.sets, x.reps, x.weightKg, x.restS]);
  }
  api.get('/v1/routines', { summary: 'Built-in routines and your own', tag: 'Training', auth: 'user', run: async ({ user }) => ({ routines: await routineList('r.owner_id is null or r.owner_id = $1', [user.id]) }) });
  api.post('/v1/routines', {
    summary: 'Make a routine', tag: 'Training', auth: 'user', status: 201, body: routineBody,
    run: ({ body, user }) => db.tx(async t => { const r = (await t.one('insert into routines (owner_id, name, level, est_minutes) values ($1, $2, $3, $4) returning id', [user.id, body.name, body.level, body.estMinutes]))!; await fill(t, r.id, body.exercises); return { id: r.id }; }),
  });
  api.put('/v1/routines/:id', {
    summary: 'Change your routine', tag: 'Training', auth: 'user', params: idParam, body: routineBody,
    run: ({ params, body, user }) => db.tx(async t => { if (!await t.run('update routines set name = $3, level = $4, est_minutes = $5 where id = $1 and owner_id = $2', [params.id, user.id, body.name, body.level, body.estMinutes])) throw notFound('Routine'); await fill(t, params.id, body.exercises); }),
  });
  api.del('/v1/routines/:id', { summary: 'Delete your routine', tag: 'Training', auth: 'user', params: idParam, async run({ params, user }) { if (!await db.run('delete from routines where id = $1 and owner_id = $2', [params.id, user.id])) throw notFound('Routine'); } });

  const mine = async (sql: Sql, id: string, userId: string, lock = false) => { const w = await sql.one(`select * from workouts where id = $1 and user_id = $2${lock ? ' for update' : ''}`, [id, userId]); if (!w) throw notFound('Workout'); return w; };
  const mustBeOpen = (w: Row) => { if (w.status !== 'open') throw conflict('workout_closed', 'This workout is already finished.'); };
  /** Phones work offline, so they send their own times. These limits keep them believable. */
  const checkTime = (at: Date, what: string) => { const age = ctx.now().getTime() - at.getTime(); if (age < -2 * 6e4) throw invalid('time_in_future', `${what} is in the future. Check the phone’s clock.`); if (age > 7 * 864e5) throw invalid('time_too_old', `${what} is more than a week ago.`); };

  api.post('/v1/workouts', {
    summary: 'Start a workout. Sending the same clientId again returns the same workout', tag: 'Training', auth: 'user', status: 201,
    body: z.strictObject({ clientId: uuid, title: text(60).optional(), routineId: uuid.optional(), startedAt: z.iso.datetime({ offset: true }).optional() }),
    async run({ body, user }) {
      const startedAt = body.startedAt ? new Date(body.startedAt) : ctx.now(); checkTime(startedAt, 'The start time');
      const routine = body.routineId ? await db.one('select name from routines where id = $1 and (owner_id is null or owner_id = $2)', [body.routineId, user.id]) : null;
      if (body.routineId && !routine) throw notFound('Routine');
      await db.run('insert into workouts (user_id, client_id, routine_id, title, started_at) values ($1, $2, $3, $4, $5) on conflict (user_id, client_id) do nothing', [user.id, body.clientId, body.routineId ?? null, body.title ?? routine?.name ?? 'Workout', startedAt.toISOString()]);
      return db.one('select id, title, status, started_at "startedAt" from workouts where user_id = $1 and client_id = $2', [user.id, body.clientId]);
    },
  });
  api.post('/v1/workouts/:id/sets', {
    summary: 'Log a set. Sending the same clientId again changes nothing', tag: 'Training', auth: 'user', status: 201, params: idParam,
    body: z.strictObject({ clientId: uuid, exerciseId: text(40), weightKg: z.number().min(0).max(600).optional(), reps: z.int().min(1).max(1000).optional(), distanceM: z.int().min(1).max(300000).optional(), durationS: z.int().min(1).max(86400).optional(), restS: z.int().min(0).max(7200).optional() }),
    run: ({ params, body: b, user }) => db.tx(async t => {
      const w = await mine(t, params.id, user.id, true);
      const existing = await t.one('select id from workout_sets where workout_id = $1 and client_id = $2', [w.id, b.clientId]);
      if (existing) return { id: existing.id, estimatedMaxKg: estimateMax(b.weightKg ?? 0, b.reps ?? 0) };
      mustBeOpen(w);
      const e = await t.one('select load_kind from exercises where id = $1', [b.exerciseId]);
      if (!e) throw invalid('unknown_exercise', 'That exercise is not in the library.');
      const need = { time: { durationS: b.durationS }, dist: { distanceM: b.distanceM, durationS: b.durationS }, body: { reps: b.reps }, bar: { weightKg: b.weightKg, reps: b.reps }, db: { weightKg: b.weightKg, reps: b.reps }, stack: { weightKg: b.weightKg, reps: b.reps } }[e.load_kind as string] ?? {};
      const missing = Object.entries(need).filter(([, v]) => v === undefined).map(([k]) => k);
      if (missing.length) throw invalid('missing_values', `This exercise needs: ${missing.join(', ')}.`, { missing });
      if ((await t.one('select count(*) n from workout_sets where workout_id = $1', [w.id]))!.n >= 200) throw conflict('too_many_sets', 'A workout can hold 200 sets.');
      const s = (await t.one('insert into workout_sets (workout_id, client_id, exercise_id, weight_kg, reps, distance_m, duration_s, rest_s, logged_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id', [w.id, b.clientId, b.exerciseId, b.weightKg ?? null, b.reps ?? null, b.distanceM ?? null, b.durationS ?? null, b.restS ?? null, ctx.now().toISOString()]))!;
      return { id: s.id, estimatedMaxKg: estimateMax(b.weightKg ?? 0, b.reps ?? 0) };
    }),
  });
  api.del('/v1/workouts/:id/sets/:setId', {
    summary: 'Remove a set from an open workout', tag: 'Training', auth: 'user', params: z.object({ id: uuid, setId: uuid }),
    run: ({ params, user }) => db.tx(async t => { mustBeOpen(await mine(t, params.id, user.id, true)); if (!await t.run('delete from workout_sets where id = $1 and workout_id = $2', [params.setId, params.id])) throw notFound('Set'); }),
  });
  api.post('/v1/workouts/:id/finish', {
    summary: 'Finish, and get records, points and streak', tag: 'Training', auth: 'user', params: idParam, body: z.strictObject({ finishedAt: z.iso.datetime({ offset: true }).optional(), notes: z.string().trim().max(1000).default('') }),
    run: ({ params, body, user }) => db.tx(async t => {
      const w = await mine(t, params.id, user.id, true); mustBeOpen(w);
      const finished = body.finishedAt ? new Date(body.finishedAt) : ctx.now(), started = new Date(w.started_at); checkTime(finished, 'The finish time');
      if (finished < started) throw invalid('finish_before_start', 'The finish time is before the start.');
      if (finished.getTime() - started.getTime() > MAX_HOURS * 36e5) throw invalid('too_long', `A workout can last up to ${MAX_HOURS} hours. Send the time you actually finished.`);
      if (!await t.one('select 1 from workout_sets where workout_id = $1 limit 1', [w.id])) throw conflict('no_sets', 'Log a set first, or discard this workout.');
      const date = localTime(finished, user.tz).date;
      await t.run(`update workouts set status = 'finished', finished_at = $2, local_date = $3, notes = $4 where id = $1`, [w.id, finished.toISOString(), date, body.notes]);
      return settleWorkout(t, { id: w.id, user_id: user.id, started_at: started, finished_at: finished, local_date: date }, ctx.now());
    }),
  });
  api.post('/v1/workouts/:id/discard', { summary: 'Throw away an open workout', tag: 'Training', auth: 'user', params: idParam, run: ({ params, user }) => db.tx(async t => { mustBeOpen(await mine(t, params.id, user.id, true)); await t.run(`update workouts set status = 'discarded' where id = $1`, [params.id]); }) });
  const columns = 'id, title, status, started_at "startedAt", finished_at "finishedAt", total_sets "totalSets", volume_kg "volumeKg", verification';
  api.get('/v1/workouts', { summary: 'Your workouts, newest first', tag: 'Training', auth: 'user', query: z.object(page), run: async ({ user, query }) => ({ workouts: await db.many(`select ${columns} from workouts where user_id = $1 and status <> 'discarded' order by started_at desc limit $2 offset $3`, [user.id, query.limit, query.offset]) }) });
  api.get('/v1/workouts/:id', {
    summary: 'One workout with its sets', tag: 'Training', auth: 'user', params: idParam,
    async run({ params, user }) {
      const w = await db.one(`select ${columns}, notes from workouts where id = $1 and user_id = $2`, [params.id, user.id]); if (!w) throw notFound('Workout');
      return { ...w, sets: await db.many('select s.id, s.exercise_id "exerciseId", e.name, s.weight_kg "weightKg", s.reps, s.distance_m "distanceM", s.duration_s "durationS", s.rest_s "restS" from workout_sets s join exercises e on e.id = s.exercise_id where s.workout_id = $1 order by s.logged_at, s.id', [params.id]) };
    },
  });
  api.get('/v1/me/records', { summary: 'Your personal records', tag: 'Training', auth: 'user', run: async ({ user }) => ({ records: await db.many('select r.exercise_id "exerciseId", e.name, r.kind, r.value, r.achieved_at "achievedAt" from personal_records r join exercises e on e.id = r.exercise_id where r.user_id = $1 order by e.name', [user.id]) }) });
}
