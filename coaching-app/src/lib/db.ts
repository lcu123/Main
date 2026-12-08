import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

/** Any Postgres drizzle database with our schema: postgres-js in the app, PGlite in tests. */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

const g = globalThis as unknown as { __coachDb?: DB };

export function getDb(): DB {
  if (!g.__coachDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set.");
    // Supabase's pooler (port 6543) does not support prepared statements.
    const client = postgres(url, { prepare: false, max: 5 });
    g.__coachDb = drizzle(client, { schema }) as unknown as DB;
  }
  return g.__coachDb;
}
