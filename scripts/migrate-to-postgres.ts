// One-time data migration. Stop the server, then run with TARGET_DATABASE_URL set.
import { existsSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { acquireOwnership, postgresTransaction } from "../src/db";
import { copy } from "../src/db/copy";

async function main() {
  const target = process.env.TARGET_DATABASE_URL;
  if (!target || process.env.DATABASE_URL) throw Error("Set TARGET_DATABASE_URL and unset DATABASE_URL.");
  if (!existsSync(".pgdata/PG_VERSION")) throw Error("Missing source database");
  const pool = new Pool({ connectionString: target });
  const release = acquireOwnership();
  let source;
  try {
    const db = source = new PGlite(".pgdata");
    const client = await pool.connect();
    try {
      const total = await postgresTransaction(client, () => copy(db, client));
      console.log(`Done — ${total} rows copied.`);
    } finally { client.release(); }
  } finally {
    try { await Promise.all([source?.close(), pool.end()]); }
    finally { release(); }
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
