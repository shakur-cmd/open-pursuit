// One-time data migration: PGlite (.pgdata) → real Postgres.
// Usage: TARGET_DATABASE_URL=postgres://localhost/grant_rfp bun x tsx scripts/migrate-to-postgres.ts
// Refuses to run if another process holds .pgdata, or if the target already has data.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const target = process.env.TARGET_DATABASE_URL;
if (!target) {
  console.error("Set TARGET_DATABASE_URL to the destination Postgres URL.");
  process.exit(1);
}
if (process.env.DATABASE_URL) {
  console.error("Unset DATABASE_URL so the source opens as PGlite.");
  process.exit(1);
}

function assertNoLiveLock() {
  const lockPath = join(process.cwd(), ".pgdata.lock.json");
  if (!existsSync(lockPath)) return;
  try {
    const { pid } = JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: number };
    if (pid && pid !== process.pid) {
      process.kill(pid, 0); // throws if dead
      console.error(`Process ${pid} has .pgdata open — stop it first.`);
      process.exit(1);
    }
  } catch {
    /* dead owner or garbled lock — stale, fine */
  }
}

async function main() {
  assertNoLiveLock();
  const { PGlite } = await import("@electric-sql/pglite");
  const { Pool } = await import("pg");
  const source = new PGlite(".pgdata");
  const pool = new Pool({ connectionString: target });

  // Apply the app's migrations to the target so schemas match exactly.
  const { readdirSync } = await import("node:fs");
  await pool.query(`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`);
  const applied = new Set((await pool.query(`SELECT name FROM _migrations`)).rows.map((r) => r.name));
  for (const f of readdirSync("drizzle").filter((n) => n.endsWith(".sql")).sort()) {
    if (applied.has(f)) continue;
    for (const stmt of readFileSync(join("drizzle", f), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await pool.query(stmt);
    }
    await pool.query(`INSERT INTO _migrations (name) VALUES ($1)`, [f]);
    console.log(`[target] applied ${f}`);
  }

  const { rows: tables } = await source.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_migrations'`
  );

  // Refuse to merge into a non-empty target.
  for (const { tablename } of tables) {
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM "${tablename}"`);
    if (rows[0].n > 0) {
      console.error(`Target table ${tablename} already has ${rows[0].n} rows — aborting. Drop/recreate the target DB to rerun.`);
      process.exit(1);
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET session_replication_role = replica`); // FK order doesn't matter
    let total = 0;
    for (const { tablename } of tables) {
      const { rows } = await source.query<Record<string, unknown>>(`SELECT * FROM "${tablename}"`);
      if (!rows.length) continue;
      const cols = Object.keys(rows[0]);
      const colSql = cols.map((c) => `"${c}"`).join(", ");
      for (const row of rows) {
        const vals = cols.map((c) => {
          const v = row[c];
          return v !== null && typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v;
        });
        await client.query(
          `INSERT INTO "${tablename}" (${colSql}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
          vals
        );
      }
      total += rows.length;
      console.log(`  ${tablename}: ${rows.length} rows`);
    }
    await client.query("COMMIT");
    console.log(`Done — ${total} rows copied.`);
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
  await source.close();
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
