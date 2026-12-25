import { mayEnter, type GymCard } from './gyms.ts';

export interface Preferences { budgetMinor: number | null; maxDistanceM: number; preferredHour: number; vibe: string; tier: string; access: 'mixed' | 'women' | 'men'; equipment: string[]; facilities: string[]; wantsTrainer: boolean; wantsMultiGym: boolean }
export interface Reason { code: string; good: boolean; text: string; data?: Record<string, unknown> }
export interface Match { score: number; reasons: Reason[] }

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const clock = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const WEIGHT = { budget: 25, distance: 20, equipment: 20, hours: 15, crowd: 10, rating: 10, facilities: 8, trainer: 6, tier: 5, passport: 8 };

/** Null when the person could never use this gym. A part we know nothing about is left out of the score, not guessed. */
export function matchGym(gym: GymCard, want: Preferences, gender: string | null, homeCurrency: string | null, typicalPeople: number | undefined): Match | null {
  const usable = gym.hours.filter(h => mayEnter(h.access, gender) && (want.access === 'mixed' || h.access === want.access));
  if (gym.hours.length && !gym.hours.some(h => mayEnter(h.access, gender))) return null;
  let total = 0, earned = 0; const reasons: Reason[] = [];
  const part = (kind: keyof typeof WEIGHT, value: number, reason: Reason | null) => { total += WEIGHT[kind]; earned += WEIGHT[kind] * clamp(value); if (reason) reasons.push(reason); };

  const month = gym.prices.month;
  if (want.budgetMinor !== null && month && month.currency === homeCurrency) {
    const over = month.amountMinor - want.budgetMinor;
    part('budget', over <= 0 ? 1 : 1 - over / Math.max(1, want.budgetMinor) * 2, over <= 0 ? { code: 'within_budget', good: true, text: 'Within your monthly budget' } : { code: 'over_budget', good: false, text: 'Over your monthly budget', data: { overMinor: over, currency: month.currency } });
  }
  if (gym.distanceM !== null) {
    const km = gym.distanceM / 1000, near = gym.distanceM <= want.maxDistanceM;
    part('distance', near ? 1 - .5 * gym.distanceM / want.maxDistanceM : .2, { code: near ? 'close' : 'far', good: near, text: `${km.toFixed(1)} km away`, data: { distanceM: gym.distanceM } });
  }
  if (want.equipment.length) {
    const missing = want.equipment.filter(e => !gym.equipment.includes(e));
    part('equipment', 1 - missing.length / want.equipment.length, missing.length ? { code: 'missing_equipment', good: false, text: `Missing ${missing.length} of the ${want.equipment.length} things you want to train with`, data: { missing } } : { code: 'has_equipment', good: true, text: 'Has all the equipment you want' });
  }
  if (want.facilities.length) {
    const missing = want.facilities.filter(e => !gym.facilities.includes(e));
    part('facilities', 1 - missing.length / want.facilities.length, missing.length ? { code: 'missing_facilities', good: false, text: 'Missing some facilities you want', data: { missing } } : { code: 'has_facilities', good: true, text: 'Has the facilities you want' });
  }
  if (gym.hours.length) {
    const minute = want.preferredHour * 60, days = new Set(usable.filter(h => h.opensMin <= minute && h.closesMin > minute).map(h => h.weekday)).size, at = clock(want.preferredHour);
    part('hours', days ? .4 + .6 * days / 7 : usable.length ? .2 : 0, days ? { code: 'open_at_your_hour', good: true, text: `Open to you at ${at}, ${days === 7 ? 'every day' : `${days} days a week`}`, data: { days, hour: want.preferredHour } }
      : usable.length ? { code: 'closed_at_your_hour', good: false, text: `Not open to you at ${at}`, data: { hour: want.preferredHour } } : { code: 'no_access_match', good: false, text: `No ${want.access}-only hours`, data: { access: want.access } });
  }
  if (typicalPeople !== undefined && gym.capacity && want.vibe !== 'any') {
    const full = clamp(typicalPeople / gym.capacity), good = want.vibe === 'quiet' ? 1 - full : full;
    part('crowd', good, { code: full > .6 ? 'usually_busy' : 'usually_quiet', good: good >= .5, text: `Usually ${full > .6 ? 'busy' : 'quiet'} at ${clock(want.preferredHour)}`, data: { percent: Math.round(full * 100), label: 'historical' } });
  }
  if (gym.ratingCount >= 3) part('rating', (gym.rating - 2.5) / 2.5, gym.rating >= 4.3 ? { code: 'well_rated', good: true, text: `Rated ${gym.rating.toFixed(1)} by ${gym.ratingCount} people` } : gym.rating < 3 ? { code: 'poorly_rated', good: false, text: `Rated ${gym.rating.toFixed(1)} by ${gym.ratingCount} people` } : null);
  if (want.wantsTrainer) part('trainer', gym.hasTrainers ? 1 : 0, gym.hasTrainers ? { code: 'has_trainers', good: true, text: 'Trainers available' } : { code: 'no_trainers', good: false, text: 'No trainers listed' });
  if (want.tier !== 'any') part('tier', gym.tier === want.tier ? 1 : 0, null);
  if (want.wantsMultiGym) part('passport', gym.passport ? 1 : 0, gym.passport ? { code: 'on_passport', good: true, text: 'Included in Gym Passport' } : { code: 'not_on_passport', good: false, text: 'Not in Gym Passport' });
  return { score: total ? Math.min(99, Math.round(earned / total * 100)) : 0, reasons };
}
