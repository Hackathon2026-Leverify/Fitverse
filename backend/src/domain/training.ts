import type { Sql } from '../lib/db.ts';
import { getSetting } from '../lib/settings.ts';
import { daysBetween } from '../lib/time.ts';
import { award } from './points.ts';

/** Epley's estimate. Unreliable above twelve reps, so none is given. */
export const estimateMax = (kg: number, reps: number) => reps < 1 || reps > 12 || kg <= 0 ? null : reps === 1 ? kg : Math.round(kg * (1 + reps / 30) * 100) / 100;

interface SetRow { exercise_id: string; load_kind: string; weight_kg: number | null; reps: number | null; distance_m: number | null; duration_s: number | null }
type RecordKind = 'e1rm' | 'reps' | 'distance' | 'duration';
function bests(sets: SetRow[]) {
  const best = new Map<string, { exerciseId: string; kind: RecordKind; value: number }>();
  for (const s of sets) {
    const [kind, value]: [RecordKind, number | null] = s.load_kind === 'time' ? ['duration', s.duration_s] : s.load_kind === 'dist' ? ['distance', s.distance_m] : s.load_kind === 'body' ? ['reps', s.reps] : ['e1rm', estimateMax(s.weight_kg ?? 0, s.reps ?? 0)];
    if (value && value > (best.get(s.exercise_id)?.value ?? 0)) best.set(s.exercise_id, { exerciseId: s.exercise_id, kind, value });
  }
  return [...best.values()];
}

export interface Summary { totalSets: number; volumeKg: number; minutes: number; verification: string; points: number; records: { exerciseId: string; kind: string; value: number; previous: number | null }[]; streak: number; note: string | null }
export const MIN_SETS = 3, MIN_MINUTES = 8, CREDIT_HOURS = 48;

/** The quickest the logged work could be done: a second a rep, timed work in full, and running no faster than 7 m/s. */
const fastestSeconds = (sets: SetRow[]) => sets.reduce((sum, s) => sum + Math.max(s.duration_s ?? 0, (s.distance_m ?? 0) / 7, (s.duration_s || s.distance_m) ? 0 : s.reps ?? 0) + 5, 0);

/** Works out totals, records, points and streak. Runs when a workout is finished, and again if an admin clears a flag. */
export async function settleWorkout(t: Sql, w: { id: string; user_id: string; started_at: Date; finished_at: Date; local_date: string }, now: Date, cleared = false): Promise<Summary> {
  const sets = await t.many<SetRow>('select s.exercise_id, e.load_kind, s.weight_kg, s.reps, s.distance_m, s.duration_s from workout_sets s join exercises e on e.id = s.exercise_id where s.workout_id = $1 order by s.logged_at', [w.id]);
  const seconds = (w.finished_at.getTime() - w.started_at.getTime()) / 1000, minutes = Math.round(seconds / 60);
  const volumeKg = Math.round(sets.reduce((sum, s) => sum + (s.weight_kg ?? 0) * (s.reps ?? 0), 0) * 100) / 100;
  const from = w.started_at.toISOString(), to = w.finished_at.toISOString();

  let flag: { reason: string; detail: object } | null = null;
  if (!cleared) {
    const other = await t.one(`select id from workouts where user_id = $1 and id <> $2 and status = 'finished' and started_at < $4 and finished_at > $3 limit 1`, [w.user_id, w.id, from, to]);
    if (sets.length && seconds < fastestSeconds(sets)) flag = { reason: 'too_fast', detail: { seconds, fastestPossible: Math.round(fastestSeconds(sets)) } };
    else if (other) flag = { reason: 'overlapping_workouts', detail: { other: other.id } };
  }
  const visit = await t.one(`select 1 from checkins where user_id = $1 and at between $2::timestamptz - interval '60 minutes' and $3::timestamptz limit 1`, [w.user_id, from, to]);
  const verification = flag ? 'flagged' : visit ? 'gym_checkin' : 'unverified';
  await t.run('update workouts set total_sets = $2, volume_kg = $3, verification = $4 where id = $1', [w.id, sets.length, volumeKg, verification]);
  const summary: Summary = { totalSets: sets.length, volumeKg, minutes, verification, points: 0, records: [], streak: 0, note: null };
  if (flag) {
    await t.run('insert into activity_flags (user_id, reason, subject_type, subject_id, detail, created_at) values ($1, $2, $3, $4, $5::jsonb, $6)', [w.user_id, flag.reason, 'workout', w.id, JSON.stringify(flag.detail), now.toISOString()]);
    summary.note = 'This workout is saved, but its times need a review before it earns points.';
    summary.streak = (await t.one('select current from streaks where user_id = $1', [w.user_id]))?.current ?? 0;
    return summary;
  }

  let improved = 0;
  for (const b of bests(sets)) {
    const old = await t.one('select value from personal_records where user_id = $1 and exercise_id = $2 and kind = $3 for update', [w.user_id, b.exerciseId, b.kind]);
    if (old && old.value >= b.value) continue;
    await t.run(`insert into personal_records (user_id, exercise_id, kind, value, workout_id, achieved_at) values ($1, $2, $3, $4, $5, $6)
      on conflict (user_id, exercise_id, kind) do update set value = excluded.value, workout_id = excluded.workout_id, achieved_at = excluded.achieved_at`, [w.user_id, b.exerciseId, b.kind, b.value, w.id, to]);
    summary.records.push({ ...b, previous: old?.value ?? null });
    if (old) improved++; // A first attempt sets the baseline. Only beating it earns points.
  }

  const enough = sets.length >= MIN_SETS && seconds >= MIN_MINUTES * 60;
  if (!enough) summary.note = `Points start at ${MIN_SETS} sets and ${MIN_MINUTES} minutes.`;
  else {
    const s = await t.one('select current, longest, last_date from streaks where user_id = $1 for update', [w.user_id]);
    const gap = s?.last_date ? daysBetween(s.last_date, w.local_date) : null;
    let current = s?.current ?? 0;
    if (gap === null || gap > 3) current = 1; else if (gap > 0) current++; // up to two rest days keep a streak alive
    if (gap === null || gap > 0) await t.run('insert into streaks (user_id, current, longest, last_date) values ($1, $2, $2, $3) on conflict (user_id) do update set current = $2, longest = greatest(streaks.longest, $2), last_date = $3', [w.user_id, current, w.local_date]);
    summary.streak = current;
    if (!cleared && now.getTime() - w.finished_at.getTime() > CREDIT_HOURS * 36e5) summary.note = `Workouts added more than ${CREDIT_HOURS} hours late do not earn points.`;
    else {
      const r = await getSetting(t, 'points'), give = (kind: string, sourceId: string, points: number) => award(t, { userId: w.user_id, kind, sourceId, points, date: w.local_date, dailyCap: r.dailyCap, now });
      summary.points += await give('workout', w.id, r.workout + r.perSet * Math.min(sets.length, r.maxSets));
      summary.points += await give('records', w.id, r.record * Math.min(improved, r.maxRecords));
      summary.points += await give('streak', w.local_date, r.streakStep * Math.min(current, r.maxStreakSteps));
      if (!summary.points) summary.note = 'You have reached today’s points limit.';
    }
  }
  return summary;
}
