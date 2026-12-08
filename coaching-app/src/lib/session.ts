import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { users, type User } from "./schema";

const COOKIE = "su_session";
const DAYS = 30;

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters.");
  return new TextEncoder().encode(s);
}

export async function startSession(userId: number) {
  const token = await new SignJWT({ uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${DAYS}d`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: DAYS * 86400,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

// Between "text me a code" and "here is the code": who the code was sent to, and which code. Signed, 15 minutes.
const PENDING = "su_pending";
const PENDING_MIN = 15;

export async function setPendingLogin(userId: number, nonce: string) {
  const token = await new SignJWT({ pend: userId, n: nonce })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${PENDING_MIN}m`)
    .sign(secret());
  (await cookies()).set(PENDING, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/login",
    maxAge: PENDING_MIN * 60,
  });
}

/** Who the code was sent to (0 when no login matched) and which code is this browser's. */
export async function pendingLogin(): Promise<{ uid: number; nonce: string } | null> {
  const token = (await cookies()).get(PENDING)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    const uid = Number(payload.pend);
    const nonce = typeof payload.n === "string" ? payload.n : "";
    return Number.isInteger(uid) && uid >= 0 && nonce ? { uid, nonce } : null;
  } catch {
    return null;
  }
}

export async function clearPendingLogin() {
  (await cookies()).delete({ name: PENDING, path: "/login" });
}

/** The key login codes are hashed with. */
export function codeSecret(): string {
  return new TextDecoder().decode(secret());
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    const uid = Number(payload.uid);
    if (!Number.isInteger(uid)) return null;
    const [u] = await getDb().select().from(users).where(eq(users.id, uid));
    return u ?? null;
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}
