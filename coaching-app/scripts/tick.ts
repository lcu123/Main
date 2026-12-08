/**
 * One pass of the text scheduler, then exit. Railway's cron service runs this every 15 minutes
 * (the same work as GET /api/cron/tick, without going over the web).
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/lib/schema";
import { tick } from "../src/lib/checkins";
import { quoSend, textsLive } from "../src/lib/quo";
import { resendEmail } from "../src/lib/notify";
import type { DB } from "../src/lib/db";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const client = postgres(url, { max: 1, prepare: false });
try {
  const actions = await tick(drizzle(client, { schema }) as unknown as DB, { send: quoSend, email: resendEmail });
  console.log(new Date().toISOString(), textsLive() ? "live" : "test mode", JSON.stringify(actions));
} finally {
  await client.end();
}
