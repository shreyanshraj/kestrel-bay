import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema> & { $client: Pool };

/** Any Postgres driver with our schema: Neon in the app, PGlite in tests. */
export type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema>;

const globalForDb = globalThis as unknown as { __kbPool?: Pool };

export function makeDb(url = process.env.DATABASE_URL): DB {
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new Pool({ connectionString: url, max: 5 });
  return drizzle(pool, { schema });
}

/** Shared app-wide connection (reused across hot reloads in dev). */
export function getDb(): AnyDb {
  if (!globalForDb.__kbPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalForDb.__kbPool = new Pool({ connectionString: url, max: 5 });
  }
  return drizzle(globalForDb.__kbPool, { schema });
}
