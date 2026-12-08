/**
 * Creates (or updates) the two logins. Run once after the first migrate, and again to reset a password.
 * Reads: CLIENT_EMAIL CLIENT_PASSWORD CLIENT_NAME CLIENT_PHONE COACH_EMAIL COACH_PASSWORD COACH_NAME COACH_PHONE
 * With no password for a person, only their name (and phone, if given) changes; their password stays.
 * With neither email nor password for a person, they are left alone.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/lib/schema";
import { updateUserDetails, upsertUser } from "../src/lib/users";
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
  const password = process.env[`${P}_PASSWORD`]?.trim() || "";
  if (!email && !password) {
    console.log(`${role}: left as it is.`);
    continue;
  }
  if (!password) {
    const found = await updateUserDetails(db, { email: need(`${P}_EMAIL`), name: need(`${P}_NAME`), role, phone });
    if (!found) {
      console.error(`No ${role} login with that email. Set ${P}_PASSWORD to make one.`);
      process.exit(1);
    }
    console.log(`${role}: ${email} (name${phone ? " and phone" : ""} updated, password kept)`);
    continue;
  }
  await upsertUser(db, {
    email: need(`${P}_EMAIL`),
    password,
    name: need(`${P}_NAME`),
    role,
    phone,
  });
  console.log(`${role}: ${email}`);
}
await getProfile(db);
await client.end();
console.log("Logins are ready.");
