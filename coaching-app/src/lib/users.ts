import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import type { DB } from "./db";
import { loginCodes, loginFailures, users, type Role, type User } from "./schema";
import { toE164 } from "./profile";
import type { Sender } from "./quo";

/** A code works for this long after it is texted. */
export const CODE_MINUTES = 10;
/** Wrong guesses before a code stops working. */
export const CODE_MAX_TRIES = 5;
/** At most this many codes per login in WINDOW_MIN minutes, so nobody can flood a phone. */
export const CODES_PER_WINDOW = 3;
/** Wrong codes, across all codes, before a login is locked for WINDOW_MIN minutes. */
export const MAX_FAILS = 10;
export const WINDOW_MIN = 15;

export type CodeRequest =
  | { state: "sent"; userId: number; phoneHint: string }
  | { state: "test_mode"; userId: number; phoneHint: string; code: string }
  | { state: "not_found" }
  | { state: "no_phone" }
  | { state: "too_many" }
  | { state: "send_failed"; error: string };

export type CodeCheck = { ok: true; user: User } | { ok: false; error: string };

/** Keyed hash of a code; the code itself is never stored. */
function hashCode(secret: string, userId: number, code: string): string {
  return createHmac("sha256", secret).update(`${userId}:${code}`).digest("hex");
}

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** "(•••) •••-2576" */
export function phoneHint(e164: string): string {
  return `(•••) •••-${e164.slice(-4)}`;
}

/** Finds a login by its email, or by its mobile number in any common US format. */
export async function findLogin(db: DB, raw: string): Promise<User | null> {
  const s = raw.trim();
  if (!s) return null;
  if (s.includes("@")) {
    const [u] = await db.select().from(users).where(eq(users.email, s.toLowerCase()));
    return u ?? null;
  }
  const phone = toE164(s);
  if (!phone) return null;
  const [u] = await db.select().from(users).where(eq(users.phone, phone));
  return u ?? null;
}

function failKey(userId: number) {
  return `user:${userId}`;
}

async function locked(db: DB, userId: number, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - WINDOW_MIN * 60_000);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(loginFailures)
    .where(and(eq(loginFailures.email, failKey(userId)), gte(loginFailures.at, since)));
  return n >= MAX_FAILS;
}

/**
 * Texts a fresh 6-digit code to the login's own mobile. Any older unused code stops working.
 * In test mode (TEXTS_MODE not "live") nothing is sent and the code comes back for the log.
 */
export async function requestCode(db: DB, deps: { send: Sender; secret: string; now?: Date }, raw: string): Promise<CodeRequest> {
  const now = deps.now ?? new Date();
  const u = await findLogin(db, raw);
  if (!u) return { state: "not_found" };
  if (!u.phone) return { state: "no_phone" };
  if (await locked(db, u.id, now)) return { state: "too_many" };

  const since = new Date(now.getTime() - WINDOW_MIN * 60_000);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(loginCodes)
    .where(and(eq(loginCodes.userId, u.id), gte(loginCodes.createdAt, since)));
  if (n >= CODES_PER_WINDOW) return { state: "too_many" };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.update(loginCodes).set({ usedAt: now }).where(and(eq(loginCodes.userId, u.id), isNull(loginCodes.usedAt)));
  const [row] = await db
    .insert(loginCodes)
    .values({ userId: u.id, codeHash: hashCode(deps.secret, u.id, code), createdAt: now, expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000) })
    .returning();

  const r = await deps.send(u.phone, `Show Up login code: ${code}. It works for ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this text.`);
  if (r.state === "failed") {
    await db.update(loginCodes).set({ usedAt: now }).where(eq(loginCodes.id, row.id));
    return { state: "send_failed", error: r.error };
  }
  const hint = phoneHint(u.phone);
  return r.state === "dry_run" ? { state: "test_mode", userId: u.id, phoneHint: hint, code } : { state: "sent", userId: u.id, phoneHint: hint };
}

const WRONG = "That code is wrong or has run out. Check the text, or tap Start again for a new code.";

/** Checks a typed code against the login's newest live code. A code works once. */
export async function checkCode(db: DB, deps: { secret: string; now?: Date }, userId: number, typed: string): Promise<CodeCheck> {
  const now = deps.now ?? new Date();
  if (!Number.isInteger(userId) || userId <= 0) return { ok: false, error: WRONG };
  if (await locked(db, userId, now)) return { ok: false, error: `Too many wrong codes. Wait ${WINDOW_MIN} minutes.` };

  const code = typed.replace(/\D/g, "");
  const [live] = await db
    .select()
    .from(loginCodes)
    .where(and(eq(loginCodes.userId, userId), isNull(loginCodes.usedAt), gt(loginCodes.expiresAt, now)))
    .orderBy(desc(loginCodes.createdAt))
    .limit(1);

  if (!live || code.length !== 6 || !sameHex(hashCode(deps.secret, userId, code), live.codeHash)) {
    await db.insert(loginFailures).values({ email: failKey(userId), at: now });
    if (live) {
      await db
        .update(loginCodes)
        .set({
          wrongTries: sql`${loginCodes.wrongTries} + 1`,
          usedAt: sql`case when ${loginCodes.wrongTries} + 1 >= ${CODE_MAX_TRIES} then ${now.toISOString()}::timestamptz else null end`,
        })
        .where(and(eq(loginCodes.id, live.id), isNull(loginCodes.usedAt)));
    }
    return { ok: false, error: WRONG };
  }

  // Claim it: only one request can use a code, even two at the same moment.
  const used = await db
    .update(loginCodes)
    .set({ usedAt: now })
    .where(and(eq(loginCodes.id, live.id), isNull(loginCodes.usedAt)))
    .returning({ id: loginCodes.id });
  if (!used.length) return { ok: false, error: WRONG };

  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) return { ok: false, error: WRONG };
  await db.delete(loginFailures).where(eq(loginFailures.email, failKey(userId)));
  return { ok: true, user: u };
}

/** Makes a login, or updates its name and role. The phone changes only when one is given. */
export async function upsertUser(db: DB, input: { email: string; role: Role; name: string; phone: string | null }) {
  const email = input.email.trim().toLowerCase();
  const set: { role: Role; name: string; phone?: string } = { role: input.role, name: input.name };
  if (input.phone) set.phone = input.phone;
  await db
    .insert(users)
    .values({ email, role: input.role, name: input.name, phone: input.phone })
    .onConflictDoUpdate({ target: users.email, set });
}
