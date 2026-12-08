/**
 * The login limits under real parallel load, on a real Postgres with a pool of 5 connections.
 * PGlite (the other tests) has one connection, so it can't show whether the per-login lock works.
 * Runs only when TEST_DATABASE_URL points at a Postgres server you can make databases on;
 * it makes its own throwaway database there and drops it after. Example:
 *   TEST_DATABASE_URL=postgres://postgres@localhost:5433/postgres npx vitest run tests/login-pg.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import * as schema from "../src/lib/schema";
import { checkCode, requestCode, CODE_MAX_TRIES, CODES_PER_WINDOW } from "../src/lib/users";
import type { DB } from "../src/lib/db";
import type { Sender } from "../src/lib/quo";

const ADMIN = process.env.TEST_DATABASE_URL;
const NAME = "show_up_login_lock_test";
const SECRET = "test-secret-that-is-at-least-32-characters-long";

describe.skipIf(!ADMIN)("login limits on real Postgres, under parallel load", () => {
  let admin: postgres.Sql;
  let client: postgres.Sql;
  let db: DB;

  beforeAll(async () => {
    admin = postgres(ADMIN!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`drop database if exists ${NAME} with (force)`);
    await admin.unsafe(`create database ${NAME}`);
    const url = new URL(ADMIN!);
    url.pathname = `/${NAME}`;
    const m = postgres(url.toString(), { max: 1, onnotice: () => {} });
    await migrate(drizzle(m), { migrationsFolder: "drizzle" });
    await m.end();
    client = postgres(url.toString(), { max: 5, prepare: false, onnotice: () => {} });
    db = drizzle(client, { schema }) as unknown as DB;
    await db.insert(schema.users).values({ email: "him@example.com", role: "client", name: "Him", phone: "+19165550100" });
  }, 60_000);

  afterAll(async () => {
    await client?.end();
    await admin?.unsafe(`drop database if exists ${NAME} with (force)`);
    await admin?.end();
  });

  it("a burst of requests sends only 3 texts, even with a slow sender", async () => {
    await db.delete(schema.loginCodes);
    let sent = 0;
    const slow: Sender = async () => {
      await new Promise((r) => setTimeout(r, 50));
      sent++;
      return { state: "sent", id: null };
    };
    const all = await Promise.all(
      Array.from({ length: 40 }, (_, i) => requestCode(db, { send: slow, secret: SECRET }, i % 2 ? "him@example.com" : "(916) 555-0100")),
    );
    expect(all.filter((r) => r.state === "sent")).toHaveLength(CODES_PER_WINDOW);
    expect(sent).toBe(CODES_PER_WINDOW);
  });

  it("a burst of guesses gets only 5 tries, wherever the right code falls in it", async () => {
    for (const at of [10, 20, 35]) {
      await db.delete(schema.loginCodes);
      let text = "";
      const r = await requestCode(db, { send: async (_to, c) => ((text = c), { state: "sent", id: null }), secret: SECRET }, "him@example.com");
      if (r.state !== "sent") throw new Error(r.state);
      const code = /(\d{6})/.exec(text)![1];
      const guesses = Array.from({ length: 40 }, (_, i) => String((Number(code) + 1 + i) % 1_000_000).padStart(6, "0"));
      guesses.splice(at, 0, code);
      const results = await Promise.all(guesses.map((g) => checkCode(db, { secret: SECRET }, r.nonce, g)));
      expect(results.some((x) => x.ok)).toBe(false);
      const [row] = await db.select().from(schema.loginCodes);
      expect(row.wrongTries).toBe(CODE_MAX_TRIES);
    }
  });
});
