import { eq } from "drizzle-orm";
import type { DB } from "./db";
import { profile, users, type CheckInSlot, type CoachAlert, type Profile } from "./schema";
import { UserError, type Actor } from "./tasks";
import { nextWeekly, parseHm } from "./time";

export async function getProfile(db: DB): Promise<Profile> {
  const [p] = await db.select().from(profile).where(eq(profile.id, 1));
  if (p) return p;
  await db.insert(profile).values({ id: 1 }).onConflictDoNothing();
  const [created] = await db.select().from(profile).where(eq(profile.id, 1));
  return created;
}

export const ANSWER_FIELDS = ["whatIDo", "bigGoal12mo", "opportunities", "blockers", "outsideAmbitions"] as const;
export type AnswerField = (typeof ANSWER_FIELDS)[number];

export async function saveAnswer(db: DB, _actor: Actor, field: AnswerField, value: string) {
  if (!ANSWER_FIELDS.includes(field)) throw new UserError("Unknown question.");
  await getProfile(db);
  await db
    .update(profile)
    .set({ [field]: value.trim().slice(0, 5000), updatedAt: new Date() })
    .where(eq(profile.id, 1));
}

export async function setOnboardingStep(db: DB, step: number) {
  await getProfile(db);
  await db.update(profile).set({ onboardingStep: step }).where(eq(profile.id, 1));
}

/** "+19165551234" from "(916) 555-1234", "916-555-1234", "+1 916 555 1234". US numbers only. */
export function toE164(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const d = e164.replace(/\D/g, "").replace(/^1/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : e164;
}

function checkSlots(slots: CheckInSlot[]): CheckInSlot[] {
  if (slots.length > 7) throw new UserError("Up to 7 check-in texts a week.");
  const seen = new Set<string>();
  const out: CheckInSlot[] = [];
  for (const s of slots) {
    if (!Number.isInteger(s.day) || s.day < 1 || s.day > 7) throw new UserError("Pick a day for each check-in.");
    const [h, m] = parseHm(s.time);
    if (h < 8 || h >= 20) throw new UserError("Check-in texts can only go out between 8am and 8pm.");
    const time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    const key = `${s.day}-${time}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ day: s.day, time });
  }
  return out.sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
}

export async function saveSchedule(
  db: DB,
  _actor: Actor,
  input: {
    callDay: number;
    callTime: string;
    clientPhone: string;
    checkInSchedule: CheckInSlot[];
    reminderTime?: string;
    coachAlert?: CoachAlert;
    textsPaused?: boolean;
  },
) {
  if (!Number.isInteger(input.callDay) || input.callDay < 1 || input.callDay > 7) throw new UserError("Pick a call day.");
  let callTime: string;
  try {
    const [h, m] = parseHm(input.callTime);
    callTime = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  } catch {
    throw new UserError("Pick a call time.");
  }
  const phone = toE164(input.clientPhone);
  if (!phone) throw new UserError("Enter a 10-digit US mobile number.");
  let slots: CheckInSlot[];
  try {
    slots = checkSlots(input.checkInSchedule);
  } catch (e) {
    throw e instanceof UserError ? e : new UserError("Check the check-in times.");
  }
  if (input.reminderTime) {
    const [h] = parseHm(input.reminderTime);
    if (h < 8 || h >= 20) throw new UserError("The reminder can only go out between 8am and 8pm.");
  }
  if (input.coachAlert && !["email", "text", "off"].includes(input.coachAlert)) throw new UserError("Pick how the coach hears about replies.");

  const p = await getProfile(db);
  const changedCallTime = p.callDay !== input.callDay || p.callTime !== callTime;
  await db
    .update(profile)
    .set({
      callDay: input.callDay,
      callTime,
      checkInSchedule: slots,
      ...(input.reminderTime ? { reminderTime: input.reminderTime } : {}),
      ...(input.coachAlert ? { coachAlert: input.coachAlert } : {}),
      ...(input.textsPaused !== undefined ? { textsPaused: input.textsPaused } : {}),
      // A new regular slot moves the next call too, unless a call is already set for a different time on purpose.
      ...(changedCallTime || !p.nextCallAt ? { nextCallAt: nextWeekly(input.callDay, callTime) } : {}),
      updatedAt: new Date(),
    })
    .where(eq(profile.id, 1));
  await db.update(users).set({ phone }).where(eq(users.role, "client"));
}

export async function finishOnboarding(db: DB, _actor: Actor, agreed: boolean) {
  if (!agreed) throw new UserError("Tick the box to agree to show up each week.");
  const p = await getProfile(db);
  await db
    .update(profile)
    .set({
      agreedAt: new Date(),
      onboardingStep: 9,
      nextCallAt: p.nextCallAt ?? nextWeekly(p.callDay, p.callTime),
    })
    .where(eq(profile.id, 1));
}

export async function saveCoachNotes(db: DB, actor: Actor, notes: string) {
  if (actor.role !== "coach") throw new UserError("Only the coach can do that.");
  await getProfile(db);
  await db.update(profile).set({ coachNotes: notes.slice(0, 10000) }).where(eq(profile.id, 1));
}

export async function setNextCall(db: DB, when: Date) {
  await getProfile(db);
  await db.update(profile).set({ nextCallAt: when }).where(eq(profile.id, 1));
}
