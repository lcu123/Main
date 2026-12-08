import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import type { DB } from "./db";
import { loginCodes, users, type Role, type User } from "./schema";
import { toE164 } from "./profile";
import type { Sender } from "./quo";

/** A code works for this long after it is texted. */
export const CODE_MINUTES = 10;
/** Wrong guesses before a code stops working. */
export const CODE_MAX_TRIES = 5;
/** At most this many codes per login in WINDOW_MIN minutes, so nobody can flood a phone. */
export const CODES_PER_WINDOW = 3;
export const WINDOW_MIN = 15;
/**
 * At most this many codes per login a day. With CODE_MAX_TRIES this caps guessing at 50 a day
 * (odds of 1 in 20,000 a day against a 6-digit code). A redeploy clears all codes.
 */
export const CODES_PER_DAY = 10;

export type CodeRequest =
  | { state: "sent"; userId: number; nonce: string }
  | { state: "maybe_sent"; userId: number; nonce: string }
  | { state: "test_mode"; userId: number; nonce: string; code: string }
  | { state: "not_found" }
  | { state: "no_phone" }
  | { state: "too_many"; wait: "window" | "day" }
  | { state: "send_failed"; error: string; setup: boolean };

export type CodeCheck = { ok: true; user: User } | { ok: false; error: string };

/** Keyed hash of a code; the code itself is never stored. */
function hashCode(secret: string, userId: number, nonce: string, code: string): string {
  return createHmac("sha256", secret).update(`${userId}:${nonce}:${code}`).digest("hex");
}

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** A code's tag: 32 hex characters, kept in the asking browser's pending cookie. */
export function newNonce(): string {
  return randomBytes(16).toString("hex");
}
const NONCE = /^[0-9a-f]{32}$/;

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

/**
 * Runs `fn` in a transaction that holds this login's lock, so two requests for the same login
 * take turns. Without it, a burst of requests could all pass a limit before any of them is counted.
 */
async function forLogin<T>(db: DB, userId: number, fn: (tx: DB) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7413, ${userId})`);
    return fn(tx as unknown as DB);
  });
}

async function countSince(db: DB, userId: number, since: Date): Promise<number> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(loginCodes)
    .where(and(eq(loginCodes.userId, userId), gte(loginCodes.createdAt, since)));
  return n;
}

/**
 * Texts a fresh 6-digit code to the login's own mobile. The code works only from the browser that
 * asked for it (the nonce in its pending cookie), so someone else asking for a code never cancels yours.
 * In test mode (TEXTS_MODE not "live") nothing is sent and the code comes back for the log.
 */
export async function requestCode(db: DB, deps: { send: Sender; secret: string; now?: Date }, raw: string): Promise<CodeRequest> {
  const now = deps.now ?? new Date();
  const u = await findLogin(db, raw);
  if (!u) return { state: "not_found" };
  if (!u.phone) return { state: "no_phone" };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const nonce = newNonce();
  const row = await forLogin(db, u.id, async (tx) => {
    if ((await countSince(tx, u.id, new Date(now.getTime() - WINDOW_MIN * 60_000))) >= CODES_PER_WINDOW) return "window" as const;
    if ((await countSince(tx, u.id, new Date(now.getTime() - 24 * 3600_000))) >= CODES_PER_DAY) return "day" as const;
    const [r] = await tx
      .insert(loginCodes)
      .values({ userId: u.id, codeHash: hashCode(deps.secret, u.id, nonce, code), nonce, createdAt: now, expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000) })
      .returning({ id: loginCodes.id });
    return r;
  });
  if (typeof row === "string") return { state: "too_many", wait: row };

  const r = await deps.send(u.phone, `Show Up login code: ${code}. It works for ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this text.`);
  if (r.state === "failed") {
    // Quo timed out, or failed in a way that may have sent it: the code stays good (and counts).
    if (r.maybeSent) return { state: "maybe_sent", userId: u.id, nonce };
    // It surely didn't go: remove the code so it doesn't count against the limits.
    await db.delete(loginCodes).where(eq(loginCodes.id, row.id));
    return { state: "send_failed", error: r.error, setup: !!r.setup };
  }
  return r.state === "dry_run" ? { state: "test_mode", userId: u.id, nonce, code } : { state: "sent", userId: u.id, nonce };
}

const WRONG = "That code is wrong or has run out. Check the text, or tap Start again for a new code.";

/**
 * Checks a typed code against the code this browser asked for (found by its tag, so the browser's
 * cookie never says whose login it is). A code works once, and dies after 5 wrong tries.
 */
export async function checkCode(db: DB, deps: { secret: string; now?: Date }, nonce: string, typed: string): Promise<CodeCheck> {
  const now = deps.now ?? new Date();
  if (!NONCE.test(nonce)) return { ok: false, error: WRONG };
  const code = typed.replace(/\D/g, "");
  const [owner] = await db.select({ userId: loginCodes.userId }).from(loginCodes).where(eq(loginCodes.nonce, nonce)).limit(1);
  if (!owner) return { ok: false, error: WRONG };
  const userId = owner.userId;

  const ok = await forLogin(db, userId, async (tx) => {
    const [live] = await tx
      .select()
      .from(loginCodes)
      .where(and(eq(loginCodes.userId, userId), eq(loginCodes.nonce, nonce), isNull(loginCodes.usedAt), gt(loginCodes.expiresAt, now)))
      .orderBy(desc(loginCodes.createdAt))
      .limit(1);
    if (!live) return false;
    if (code.length === 6 && sameHex(hashCode(deps.secret, userId, nonce, code), live.codeHash)) {
      // Logged in: this code and any other open code for this login stop working.
      await tx.update(loginCodes).set({ usedAt: now }).where(and(eq(loginCodes.userId, userId), isNull(loginCodes.usedAt)));
      return true;
    }
    const tries = live.wrongTries + 1;
    await tx
      .update(loginCodes)
      .set({ wrongTries: tries, ...(tries >= CODE_MAX_TRIES ? { usedAt: now } : {}) })
      .where(eq(loginCodes.id, live.id));
    return false;
  });
  if (!ok) return { ok: false, error: WRONG };

  const [u] = await db.select().from(users).where(eq(users.id, userId));
  return u ? { ok: true, user: u } : { ok: false, error: WRONG };
}

/** Clears every login code, which also resets the limits. Runs on each deploy. */
export async function clearCodes(db: DB) {
  await db.delete(loginCodes);
}

/** Changes the login phone of the client's or the coach's login (there is one of each). */
export async function setPhone(db: DB, role: Role, phone: string): Promise<string> {
  const [other] = await db.select({ role: users.role }).from(users).where(eq(users.phone, phone));
  if (other && other.role !== role) throw new Error(`That phone number already belongs to the ${other.role}'s login. Each login needs its own.`);
  const done = await db.update(users).set({ phone }).where(eq(users.role, role)).returning({ email: users.email });
  if (!done.length) throw new Error(`There is no ${role} login yet. Set ${role.toUpperCase()}_EMAIL and ${role.toUpperCase()}_NAME too.`);
  return done[0].email;
}

/**
 * Makes a login, or updates its name and phone. A name or phone left empty keeps the one on file,
 * but a new login needs both. An existing login's role never changes.
 */
export async function upsertUser(db: DB, input: { email: string; role: Role; name: string | null; phone: string | null }): Promise<"made" | "updated"> {
  const email = input.email.trim().toLowerCase();
  const [had] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.email, email));
  if (had && had.role !== input.role) throw new Error(`${email} is the ${had.role}'s login, not the ${input.role}'s. Check the email.`);
  if (!had && !input.phone) throw new Error(`${email} is new, so it needs a phone number to log in with.`);
  if (!had && !input.name) throw new Error(`${email} is new, so it needs a name.`);
  if (input.phone) {
    const [other] = await db.select({ email: users.email }).from(users).where(eq(users.phone, input.phone));
    if (other && other.email !== email) throw new Error(`That phone number already belongs to ${other.email}. Each login needs its own.`);
  }
  if (had) {
    const set: { name?: string; phone?: string } = {};
    if (input.name) set.name = input.name;
    if (input.phone) set.phone = input.phone;
    if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, had.id));
    return "updated";
  }
  await db.insert(users).values({ email, role: input.role, name: input.name!, phone: input.phone });
  return "made";
}
