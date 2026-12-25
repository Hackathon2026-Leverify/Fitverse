import { z } from 'zod';
import type { Sql } from './db.ts';

/** Rules an admin can change without a release. Stored in app_config; anything missing uses the default here. */
export const settingSchemas = {
  account: z.strictObject({ minAge: z.int().min(13).max(21) }),
  points: z.strictObject({
    dailyCap: z.int().min(0).max(10000), workout: z.int().min(0).max(1000), perSet: z.int().min(0).max(100), maxSets: z.int().min(0).max(200),
    record: z.int().min(0).max(1000), maxRecords: z.int().min(0).max(20), streakStep: z.int().min(0).max(100), maxStreakSteps: z.int().min(0).max(60), gymVisit: z.int().min(0).max(1000),
  }),
  territory: z.strictObject({
    claimCost: z.int().min(1).max(1000), attackCost: z.int().min(1).max(1000), reinforceCost: z.int().min(1).max(1000), movesPerDay: z.int().min(1).max(200),
    movesPerZonePerDay: z.int().min(1).max(50), protectHours: z.int().min(0).max(168), visitDays: z.int().min(1).max(60), maxCrewSize: z.int().min(2).max(500),
  }),
};
export type Settings = { [K in keyof typeof settingSchemas]: z.infer<(typeof settingSchemas)[K]> };
export const defaultSettings: Settings = {
  account: { minAge: 16 },
  points: { dailyCap: 300, workout: 50, perSet: 3, maxSets: 20, record: 25, maxRecords: 3, streakStep: 5, maxStreakSteps: 7, gymVisit: 20 },
  territory: { claimCost: 40, attackCost: 30, reinforceCost: 20, movesPerDay: 8, movesPerZonePerDay: 3, protectHours: 12, visitDays: 7, maxCrewSize: 50 },
};
export async function getSetting<K extends keyof Settings>(sql: Sql, key: K): Promise<Settings[K]> {
  const row = await sql.one('select value from app_config where key = $1', [key]);
  return { ...defaultSettings[key], ...(row?.value ?? {}) };
}
