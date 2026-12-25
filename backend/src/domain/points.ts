import type { Sql } from '../lib/db.ts';

export interface Award { userId: string; kind: string; sourceId: string; points: number; date: string; dailyCap: number; now: Date }
/** Gives points and the same amount of charge, up to the daily cap. The same source never pays twice. */
export async function award(t: Sql, a: Award): Promise<number> {
  await t.run('insert into point_balances (user_id) values ($1) on conflict do nothing', [a.userId]);
  await t.one('select 1 from point_balances where user_id = $1 for update', [a.userId]);
  const today = await t.one('select coalesce(sum(points), 0)::int n from points_ledger where user_id = $1 and local_date = $2 and points > 0', [a.userId, a.date]);
  const points = Math.max(0, Math.min(a.points, a.dailyCap - today!.n));
  const added = await t.run('insert into points_ledger (user_id, kind, source_id, points, charge, local_date, at) values ($1, $2, $3, $4, $4, $5, $6) on conflict do nothing', [a.userId, a.kind, a.sourceId, points, a.date, a.now.toISOString()]);
  if (!added || !points) return 0;
  await t.run('update point_balances set points = points + $2, charge = charge + $2, xp = xp + $2 where user_id = $1', [a.userId, points]);
  return points;
}
/** Takes charge for a territory move. The caller already holds the balance row. */
export async function spendCharge(t: Sql, userId: string, sourceId: string, charge: number, date: string, now: Date) {
  await t.run('insert into points_ledger (user_id, kind, source_id, points, charge, local_date, at) values ($1, $2, $3, 0, $4, $5, $6)', [userId, 'zone_move', sourceId, -charge, date, now.toISOString()]);
  await t.run('update point_balances set charge = charge - $2 where user_id = $1', [userId, charge]);
}
export const levelFor = (xp: number) => Math.floor(Math.sqrt(xp / 100)) + 1;
