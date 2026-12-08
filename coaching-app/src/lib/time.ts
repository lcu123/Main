import { DateTime } from "luxon";

/** The office's time zone. Every schedule in the app is in this zone. */
export const ZONE = process.env.APP_TIME_ZONE || "America/Los_Angeles";

/** Texts only go out between these hours (local). */
export const WAKING_START = 8;
export const WAKING_END = 20;

export const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function local(d: Date | DateTime = new Date()): DateTime {
  return (d instanceof Date ? DateTime.fromJSDate(d) : d).setZone(ZONE);
}

export function isWakingHours(now: Date): boolean {
  const h = local(now).hour;
  return h >= WAKING_START && h < WAKING_END;
}

/** "HH:MM" -> [h, m]; throws on bad input. */
export function parseHm(hm: string): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) throw new Error(`Bad time "${hm}"`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error(`Bad time "${hm}"`);
  return [h, min];
}

/** The next time on weekday `day` (1 = Monday) at "HH:MM", strictly after `after`. */
export function nextWeekly(day: number, hm: string, after: Date = new Date()): Date {
  const [h, m] = parseHm(hm);
  const base = local(after);
  let t = base.set({ hour: h, minute: m, second: 0, millisecond: 0 });
  t = t.plus({ days: (day - t.weekday + 7) % 7 });
  if (t <= base) t = t.plus({ weeks: 1 });
  return t.toJSDate();
}

/** Monday 00:00 local of the week holding `d`. */
export function weekStart(d: Date): DateTime {
  return local(d).startOf("week");
}

export function ymd(d: Date | DateTime): string {
  return local(d).toFormat("yyyy-LL-dd");
}

/** "Monday, December 14th at 6:00 am" */
export function longWhen(d: Date): string {
  const t = local(d);
  return `${t.toFormat("cccc, LLLL")} ${ordinal(t.day)} at ${t.toFormat("h:mm a").toLowerCase()}`;
}

/** "Monday at 6:00 AM" */
export function shortWhen(d: Date): string {
  return local(d).toFormat("cccc 'at' h:mm a");
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** A local date + "HH:MM" -> Date. `date` is YYYY-MM-DD. */
export function atLocal(date: string, hm: string): Date {
  const [h, m] = parseHm(hm);
  const t = DateTime.fromISO(date, { zone: ZONE }).set({ hour: h, minute: m });
  if (!t.isValid) throw new Error(`Bad date "${date}"`);
  return t.toJSDate();
}
