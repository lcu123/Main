/**
 * Makes (or updates) the two logins. There are no passwords: each person logs in with a code
 * texted to their mobile, so each needs a phone number.
 * Reads: CLIENT_EMAIL CLIENT_NAME CLIENT_PHONE COACH_EMAIL COACH_NAME COACH_PHONE
 * A person with no email set is left alone. A phone left empty keeps the number on file,
 * but a new login must have one. Two logins can't share a number.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/lib/schema";
import { upsertUser } from "../src/lib/users";
import { getProfile, toE164 } from "../src/lib/profile";
import type { DB } from "../src/lib/db";

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) {
    console.error(`${name} is not set.`);
    process.exit(1);
  }
  return v;
}

const client = postgres(need("DATABASE_URL"), { max: 1, prepare: false });
const db = drizzle(client, { schema }) as unknown as DB;

for (const role of ["client", "coach"] as const) {
  const P = role.toUpperCase();
  const rawPhone = process.env[`${P}_PHONE`]?.trim() || "";
  const phone = rawPhone ? toE164(rawPhone) : null;
  if (rawPhone && !phone) {
    console.error(`${P}_PHONE must be a 10-digit US number.`);
    process.exit(1);
  }
  const email = process.env[`${P}_EMAIL`]?.trim() || "";
  if (!email) {
    console.log(`${role}: left as it is.`);
    continue;
  }
  try {
    const did = await upsertUser(db, { email, name: need(`${P}_NAME`), role, phone });
    console.log(`${role}: ${did} ${email}${phone ? "" : " (phone on file kept)"}`);
  } catch (e) {
    console.error(`${role}: ${(e as Error).message}`);
    process.exit(1);
  }
}
await getProfile(db);
await client.end();
console.log("Logins are ready.");
