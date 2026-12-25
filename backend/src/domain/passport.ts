import type { Ctx } from '../lib/http.ts';
import type { Row, Sql } from '../lib/db.ts';
import { audit } from '../lib/audit.ts';
import { readPassCode } from '../lib/security.ts';
import { getSetting } from '../lib/settings.ts';
import { localTime } from '../lib/time.ts';
import type { PaymentEvent } from '../providers/payments.ts';
import { mayEnter, sessionAt, type Session } from './gyms.ts';
import { award } from './points.ts';

const REFUSALS = {
  invalid_code: 'This is not a valid FITVERSE code.',
  code_expired: 'This code has expired. Ask the member to refresh it.',
  code_used: 'This code has already been used.',
  account_inactive: 'This account is not active.',
  gym_not_partner: 'This gym is not accepting Gym Passport.',
  no_subscription: 'This member has no active Gym Passport.',
  plan_too_low: 'This member’s plan does not include this gym.',
  no_visits_left: 'This member has used every visit in this period.',
  already_visited: 'This member has already checked in here today.',
  daily_limit: 'This member has reached their plan’s daily visit limit.',
  gym_full_today: 'This gym has reached its Passport limit for today.',
  gym_closed: 'The gym is closed now, according to its listed hours.',
  access_restricted: 'This session is for women only or men only, and this member’s profile does not match.',
  booking_required: 'This gym needs a booking for Passport visits.',
  staff_member: 'Staff cannot use Gym Passport at their own gym.',
} as const;
export type Refusal = keyof typeof REFUSALS;
export type ScanResult = { accepted: true; checkinId: string; memberName: string; planName: string; visitsLeft: number; pointsEarned: number } | { accepted: false; reason: Refusal; message: string };
const refuse = (reason: Refusal): ScanResult => ({ accepted: false, reason, message: REFUSALS[reason] });

export async function scanPassport(ctx: Ctx, gymId: string, staffId: string, code: string): Promise<ScanResult> {
  const now = ctx.now(), pass = readPassCode(code, ctx.config.passSecret);
  if (!pass) return refuse('invalid_code');
  if (pass.expires <= now.getTime()) return refuse('code_expired');
  return ctx.db.tx(async t => {
    // Lock order is always partner, then subscription. Two scans at once wait for each other here.
    const gym = await t.one(`select g.status gym_status, c.timezone, pp.status, pp.tier, pp.payout_kind, pp.payout_minor, pp.revenue_share_bp, pp.currency, pp.daily_visit_limit, pp.requires_booking,
      ST_X(g.location::geometry) lng, ST_Y(g.location::geometry) lat from passport_partners pp join gyms g on g.id = pp.gym_id join cities c on c.id = g.city_id where pp.gym_id = $1 for update of pp`, [gymId]);
    if (!gym || gym.status !== 'active' || gym.gym_status !== 'verified') return refuse('gym_not_partner');
    const member = await t.one('select full_name, gender, status from users where id = $1', [pass.userId]);
    if (member?.status !== 'active') return refuse('account_inactive');
    if (await t.one('select 1 from gym_staff where gym_id = $1 and user_id = $2', [gymId, pass.userId])) return refuse('staff_member');
    const sub = await t.one(`select s.id, s.visits_allowed, s.visits_used, p.tier, p.name, p.max_visits_per_day from subscriptions s join passport_plans p on p.id = s.plan_id
      where s.user_id = $1 and s.status = 'active' and s.period_start <= $2 and s.period_end > $2 for update of s`, [pass.userId, now.toISOString()]);
    // After the lock, so the same code scanned at two gyms at once gets a clear answer at both.
    if (await t.one('select 1 from checkins where code_id = $1', [pass.id])) return refuse('code_used');
    if (!sub) return refuse('no_subscription');
    if (sub.tier < gym.tier) return refuse('plan_too_low');
    const today = localTime(now, gym.timezone).date;
    const visits = await t.many(`select gym_id from checkins where user_id = $1 and method = 'passport' and local_date = $2`, [pass.userId, today]);
    if (visits.some(v => v.gym_id === gymId)) return refuse('already_visited');
    if (sub.visits_used >= sub.visits_allowed) return refuse('no_visits_left');
    if (visits.length >= sub.max_visits_per_day) return refuse('daily_limit');
    const hours = await t.many<Session>('select weekday, opens_min "opensMin", closes_min "closesMin", access from gym_hours where gym_id = $1', [gymId]);
    const session = sessionAt(hours, now, gym.timezone);
    if (!session) return refuse('gym_closed');
    if (!mayEnter(session.access, member.gender)) return refuse('access_restricted');
    if (gym.daily_visit_limit && (await t.one(`select count(*) n from checkins where gym_id = $1 and method = 'passport' and local_date = $2`, [gymId, today]))!.n >= gym.daily_visit_limit) return refuse('gym_full_today');
    if (gym.requires_booking && !await t.one(`select 1 from bookings where user_id = $1 and gym_id = $2 and status = 'confirmed' and starts_at between $3::timestamptz - interval '2 hours' and $3::timestamptz + interval '1 hour'`, [pass.userId, gymId, now.toISOString()])) return refuse('booking_required');

    const last = await t.one(`select c.at, round(ST_Distance(g.location, ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)::geography))::int metres, g.id from checkins c join gyms g on g.id = c.gym_id where c.user_id = $1 order by c.at desc limit 1`, [pass.userId, gym.lng, gym.lat]);
    const checkin = (await t.one(`insert into checkins (user_id, gym_id, subscription_id, code_id, method, scanned_by, at, local_date) values ($1, $2, $3, $4, 'passport', $5, $6, $7) returning id`, [pass.userId, gymId, sub.id, pass.id, staffId, now.toISOString(), today]))!;
    await t.run('update subscriptions set visits_used = visits_used + 1 where id = $1', [sub.id]);
    if (last && last.metres > 2000 && last.metres / Math.max(1, (now.getTime() - new Date(last.at).getTime()) / 1000) > 35) // faster than 126 km/h
      await t.run('insert into activity_flags (user_id, reason, subject_type, subject_id, detail, created_at) values ($1, $2, $3, $4, $5::jsonb, $6)', [pass.userId, 'impossible_travel', 'checkin', checkin.id, JSON.stringify({ metres: last.metres, fromGym: last.id }), now.toISOString()]);

    let amount: number | null = gym.payout_kind === 'per_visit' ? gym.payout_minor : null, currency = gym.currency; // monthly partners are paid by the monthly job
    if (gym.payout_kind === 'revenue_share') {
      // The gym's share of what the member actually paid, spread over the visits that payment bought.
      const paid = await t.one(`select amount_minor, currency from payments where purpose = 'passport' and subject_id = $1 and status = 'succeeded' limit 1`, [sub.id]);
      amount = Math.floor((paid?.amount_minor ?? 0) * gym.revenue_share_bp / 10000 / sub.visits_allowed); currency = paid?.currency ?? currency;
    }
    if (amount !== null) await t.run('insert into gym_earnings (gym_id, checkin_id, kind, amount_minor, currency, earned_on) values ($1, $2, $3, $4, $5, $6)', [gymId, checkin.id, gym.payout_kind, amount, currency, today]);
    const rules = await getSetting(t, 'points');
    const pointsEarned = await award(t, { userId: pass.userId, kind: 'gym_visit', sourceId: today, points: rules.gymVisit, date: today, dailyCap: rules.dailyCap, now });
    return { accepted: true, checkinId: checkin.id, memberName: member.full_name, planName: sub.name, visitsLeft: sub.visits_allowed - sub.visits_used - 1, pointsEarned } as ScanResult;
  });
}

/** Handles one message from a payment company. Safe to call twice with the same message. */
export async function applyPaymentEvent(ctx: Ctx, provider: string, event: PaymentEvent): Promise<string> {
  const now = ctx.now();
  return ctx.db.tx(async t => {
    const payment = await t.one('select * from payments where provider = $1 and provider_ref = $2 for update', [provider, event.providerRef]);
    if (await t.one('select 1 from payment_events where provider = $1 and event_id = $2', [provider, event.eventId])) return 'already_handled';
    const outcome = !payment ? 'unknown_payment' : payment.status !== 'pending' ? 'already_settled'
      : event.amountMinor !== payment.amount_minor || event.currency !== payment.currency ? 'amount_mismatch' : event.kind === 'failed' ? 'failed' : await activate(t, payment, now);
    if (outcome === 'failed') await t.run(`update payments set status = 'failed', settled_at = $2 where id = $1`, [payment!.id, now.toISOString()]);
    if (outcome === 'activated' || outcome === 'needs_refund') await t.run(`update payments set status = 'succeeded', settled_at = $2 where id = $1`, [payment!.id, now.toISOString()]);
    if (outcome === 'needs_refund' || outcome === 'amount_mismatch') await audit(t, null, `payment.${outcome}`, 'payment', payment!.id, { provider, event: event.eventId, received: event.amountMinor, currency: event.currency });
    await t.run('insert into payment_events (provider, event_id, payment_id, kind, outcome, received_at) values ($1, $2, $3, $4, $5, $6)', [provider, event.eventId, payment?.id ?? null, event.kind, outcome, now.toISOString()]);
    return outcome;
  });
}
async function activate(t: Sql, payment: Row, now: Date): Promise<string> {
  if (payment.purpose !== 'passport') return 'unsupported_purpose';
  await t.one('select 1 from users where id = $1 for update', [payment.user_id]);
  const current = await t.one(`select id, visits_used, visits_allowed, period_end from subscriptions where user_id = $1 and status = 'active' for update`, [payment.user_id]);
  if (current) {
    if (new Date(current.period_end) > now && current.visits_used < current.visits_allowed) return 'needs_refund'; // paid twice: people decide, not code
    await t.run(`update subscriptions set status = 'expired' where id = $1`, [current.id]);
  }
  await t.run(`update subscriptions s set status = 'active', period_start = $2::timestamptz, period_end = $2::timestamptz + make_interval(days => p.period_days) from passport_plans p where s.id = $1 and p.id = s.plan_id`, [payment.subject_id, now.toISOString()]);
  return 'activated';
}

/** Daily housekeeping. Safe to run more than once. */
export async function runJobs(ctx: Ctx) {
  const now = ctx.now();
  const expired = await ctx.db.run(`update subscriptions set status = 'expired' where status = 'active' and period_end <= $1`, [now.toISOString()]);
  const abandoned = await ctx.db.run(`update subscriptions set status = 'abandoned' where status = 'pending' and created_at < $1::timestamptz - interval '2 days'`, [now.toISOString()]);
  const monthly = await ctx.db.run(`insert into gym_earnings (gym_id, kind, amount_minor, currency, earned_on)
    select pp.gym_id, 'monthly', pp.payout_minor, pp.currency, date_trunc('month', $1::timestamptz at time zone c.timezone)::date from passport_partners pp join gyms g on g.id = pp.gym_id join cities c on c.id = g.city_id
    where pp.status = 'active' and pp.payout_kind = 'monthly' on conflict do nothing`, [now.toISOString()]);
  const tokens = await ctx.db.run(`delete from refresh_tokens where expires_at < $1::timestamptz - interval '7 days'`, [now.toISOString()]);
  return { expired, abandoned, monthly, tokens };
}
