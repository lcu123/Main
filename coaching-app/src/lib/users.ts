import { and, eq, gte, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import type { DB } from "./db";
import { loginFailures, users, type Role, type User } from "./schema";

const MAX_FAILS = 10;
const LOCK_MIN = 15;

let dummy: string | null = null;
function dummyHash() {
  dummy ??= bcrypt.hashSync("not-a-real-password", 12);
  return dummy;
}

export type LoginResult = { ok: true; user: User } | { ok: false; error: string };

export async function checkLogin(db: DB, emailRaw: string, password: string): Promise<LoginResult> {
  const email = emailRaw.trim().toLowerCase();
  const since = new Date(Date.now() - LOCK_MIN * 60_000);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(loginFailures)
    .where(and(eq(loginFailures.email, email), gte(loginFailures.at, since)));
  if (n >= MAX_FAILS) return { ok: false, error: `Too many wrong tries. Wait ${LOCK_MIN} minutes.` };

  const [u] = await db.select().from(users).where(eq(users.email, email));
  // Compare even when there's no such user, so timing doesn't reveal which emails exist.
  const hash = u?.passwordHash ?? dummyHash();
  const good = await bcrypt.compare(password, hash);
  if (!u || !good) {
    await db.insert(loginFailures).values({ email });
    return { ok: false, error: "Wrong email or password." };
  }
  await db.delete(loginFailures).where(eq(loginFailures.email, email));
  return { ok: true, user: u };
}

export async function upsertUser(
  db: DB,
  input: { email: string; password: string; role: Role; name: string; phone: string | null },
) {
  if (input.password.length < 10) throw new Error(`Password for ${input.email} must be at least 10 characters.`);
  const email = input.email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, 12);
  await db
    .insert(users)
    .values({ email, passwordHash, role: input.role, name: input.name, phone: input.phone })
    .onConflictDoUpdate({ target: users.email, set: { passwordHash, role: input.role, name: input.name, phone: input.phone } });
}

/** Changes an existing login's name (and phone, when given) and leaves its password alone. */
export async function updateUserDetails(
  db: DB,
  input: { email: string; role: Role; name: string; phone: string | null },
): Promise<boolean> {
  const email = input.email.trim().toLowerCase();
  const set: { name: string; phone?: string } = { name: input.name };
  if (input.phone) set.phone = input.phone;
  const changed = await db
    .update(users)
    .set(set)
    .where(and(eq(users.email, email), eq(users.role, input.role)))
    .returning({ id: users.id });
  return changed.length > 0;
}

export async function changePassword(db: DB, userId: number, current: string, next: string): Promise<string | null> {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u || !(await bcrypt.compare(current, u.passwordHash))) return "Your current password is wrong.";
  if (next.length < 10) return "Use at least 10 characters.";
  await db.update(users).set({ passwordHash: await bcrypt.hash(next, 12) }).where(eq(users.id, userId));
  return null;
}
