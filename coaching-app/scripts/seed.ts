/**
 * Creates (or updates) the two logins. Run once after the first migrate, and again to reset a password.
 * Reads: CLIENT_EMAIL CLIENT_PASSWORD CLIENT_NAME CLIENT_PHONE COACH_EMAIL COACH_PASSWORD COACH_NAME COACH_PHONE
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
  await upsertUser(db, {
    email: need(`${P}_EMAIL`),
    password: need(`${P}_PASSWORD`),
    name: need(`${P}_NAME`),
    role,
    phone,
  });
  console.log(`${role}: ${process.env[`${P}_EMAIL`]}`);
}
await getProfile(db);
await client.end();
console.log("Logins are ready.");
