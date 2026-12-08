import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/lib/schema";
import type { DB } from "../src/lib/db";
import type { Sender } from "../src/lib/quo";
import type { Emailer } from "../src/lib/notify";
import { users } from "../src/lib/schema";
import type { Actor } from "../src/lib/tasks";

export const CLIENT_PHONE = "+19165550100";
export const COACH_PHONE = "+12135550101";
export const STRANGER = "+14155550199";

export async function freshDb(): Promise<DB> {
  const pg = new PGlite();
  const db = drizzle(pg, { schema }) as unknown as DB;
  await migrate(drizzle(pg), { migrationsFolder: "drizzle" });
  await db.insert(users).values([
    { id: 1, email: "him@example.com", passwordHash: "x", role: "client", name: "Client", phone: CLIENT_PHONE },
    { id: 2, email: "her@example.com", passwordHash: "x", role: "coach", name: "Coach", phone: COACH_PHONE },
  ]);
  return db;
}

export const client: Actor = { id: 1, role: "client" };
export const coach: Actor = { id: 2, role: "coach" };

export function fakeQuo() {
  const sent: { to: string; content: string }[] = [];
  const send: Sender = async (to, content) => {
    sent.push({ to, content });
    return { state: "sent", id: `AC${sent.length}` };
  };
  return { sent, send };
}

export function fakeEmail() {
  const mails: { to: string; subject: string; text: string }[] = [];
  const email: Emailer = async (to, subject, text) => {
    mails.push({ to, subject, text });
    return { ok: true };
  };
  return { mails, email };
}
