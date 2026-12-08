/** Clears every login code on each deploy, which also lifts the code limits for anyone locked out. */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/lib/schema";
import { clearCodes } from "../src/lib/users";
import type { DB } from "../src/lib/db";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const client = postgres(url, { max: 1, prepare: false });
await clearCodes(drizzle(client, { schema }) as unknown as DB);
await client.end();
console.log("Login codes cleared.");
