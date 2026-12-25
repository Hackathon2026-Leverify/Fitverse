const formats = new Map<string, Intl.DateTimeFormat>();
function parts(at: Date, tz: string) {
  let f = formats.get(tz);
  if (!f) formats.set(tz, f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  return Object.fromEntries(f.formatToParts(at).map(p => [p.type, p.value]));
}
export interface LocalTime { date: string; minute: number; hour: number; weekday: number }
/** The wall clock in a time zone. weekday is ISO: 1 is Monday. */
export function localTime(at: Date, tz: string): LocalTime {
  const p = parts(at, tz), date = `${p.year}-${p.month}-${p.day}`;
  return { date, hour: +p.hour, minute: +p.hour * 60 + +p.minute, weekday: new Date(`${date}T00:00:00Z`).getUTCDay() || 7 };
}
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
export const isTimeZone = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
