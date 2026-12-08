/**
 * Makes or updates the two logins. There are no passwords: each person logs in with a code
 * texted to their mobile. Reads: CLIENT_EMAIL CLIENT_NAME CLIENT_PHONE COACH_EMAIL COACH_NAME COACH_PHONE
 * - EMAIL set: make that login, or update its name and phone (empty ones keep what is on file).
 *   A new login needs a name and a phone. An existing email is never moved to the other role.
 * - Only PHONE set: change the phone of that person's existing login.
 * - Neither: leave that person alone.
 * Two logins can never share a phone number.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/lib/schema";
import { setPhone, upsertUser } from "../src/lib/users";
import { getProfile, toE164 } from "../src/lib/profile";
import type { DB } from "../src/lib/db";

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set.");
const client = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
const db = drizzle(client, { schema }) as unknown as DB;

for (const role of ["client", "coach"] as const) {
  const P = role.toUpperCase();
  const rawPhone = process.env[`${P}_PHONE`]?.trim() || "";
  const phone = rawPhone ? toE164(rawPhone) : null;
  if (rawPhone && !phone) fail(`${P}_PHONE must be a 10-digit US number.`);
  const email = process.env[`${P}_EMAIL`]?.trim() || "";
  const name = process.env[`${P}_NAME`]?.trim() || null;
  try {
    if (email) {
      const did = await upsertUser(db, { email, name, role, phone });
      console.log(`${role}: ${did} ${email}${phone ? "" : " (phone on file kept)"}`);
    } else if (phone) {
      console.log(`${role}: phone changed for ${await setPhone(db, role, phone)}`);
    } else {
      console.log(`${role}: left as it is.`);
    }
  } catch (e) {
    fail(`${role}: ${(e as Error).message}`);
  }
}
await getProfile(db);
await client.end();
console.log("Logins are ready.");
