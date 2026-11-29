import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

let pool: Pool | undefined;

/**
 * One small pool per warm Vercel function instance.
 * Neon connection pooling is enabled in DATABASE_URL; Fluid compute reuses
 * the pool between invocations and closes it before the instance suspends.
 */
export function getDatabasePool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured");
  }

  if (!pool) {
    pool = new Pool({
      connectionString,
      max: 1,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 5_000,
      allowExitOnIdle: true,
    });
    attachDatabasePool(pool);
  }

  return pool;
}
