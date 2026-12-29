import { renameSync, rmdirSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as schema from "./schema";

// Embedded PGlite by default (zero-install dev); real Postgres when DATABASE_URL is set.
// Singleton via globalThis so Next.js hot reload doesn't open the data dir twice.
//
// PGlite is strictly single-process. Two processes opening .pgdata concurrently
// corrupt it beyond repair, so this module
// enforces safety structurally instead of by convention:
//  1. Ownership lock: whoever opens .pgdata records its PID in .pgdata.lock.json.
//     A second process gets a clear refusal instead of a corrupted database.
//  2. Auto-migrate: pending drizzle/*.sql migrations apply on open, so running
//     `db:push` alongside the dev server is never necessary.
//  3. Rotating backups: before opening, .pgdata is snapshotted to .pgdata-backups/
//     (before upgrades or after 20h, keep 3) so corruption means restore, not data loss.

const DATA_DIR = ".pgdata";
const LOCK_FILE = ".pgdata.lock.json";
const BACKUP_DIR = ".pgdata-backups";
const BACKUP_MIN_AGE_MS = 20 * 60 * 60 * 1000;
const BACKUPS_TO_KEEP = 3;

type Db = ReturnType<typeof makeDb> extends Promise<infer T> ? T : never;

export function acquireOwnership() {
  const lock = join(process.cwd(), LOCK_FILE);
  // Serialize stale-lock recovery too. A contender cannot unlink a newer owner's lock.
  const guard = lock + ".acquiring";
  const record = JSON.stringify({ pid: process.pid, id: crypto.randomUUID() });
  mkdirSync(guard);
  try {
    if (existsSync(lock)) {
      const { pid } = JSON.parse(readFileSync(lock, "utf8"));
      if (!Number.isSafeInteger(pid) || pid <= 0) throw Error("Invalid PGlite owner");
      try {
        process.kill(pid, 0);
        throw Error(`Process ${pid} already owns .pgdata. Stop it first.`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
      rmSync(lock);
    }
    writeFileSync(lock, record, { flag: "wx", mode: 0o600 });
  } finally {
    rmdirSync(guard);
  }
  function release() {
    process.off("exit", release);
    if (existsSync(lock) && readFileSync(lock, "utf8") === record) rmSync(lock);
  }
  process.once("exit", release);
  return release;
}

function backupIfDue(force: boolean) {
  if (!existsSync(DATA_DIR)) return;
  mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const backups = readdirSync(BACKUP_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory() && /^\d{4}-\d\d-\d\dT\d\d_\d\d_\d\d(\.\d{3})?$/.test(e.name))
    .map(e => e.name).sort();
  const latest = backups.at(-1);
  if (!force && latest && Date.now() - Date.parse(latest.replaceAll("_", ":") + "Z") < BACKUP_MIN_AGE_MS) return;
  const stamp = new Date().toISOString().replaceAll(":", "_").slice(0, -1);
  const tmp = join(BACKUP_DIR, crypto.randomUUID());
  try {
    cpSync(DATA_DIR, tmp, { recursive: true });
    renameSync(tmp, join(BACKUP_DIR, stamp));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  for (const old of backups.slice(0, Math.max(0, backups.length + 1 - BACKUPS_TO_KEEP))) {
    rmSync(join(BACKUP_DIR, old), { recursive: true });
  }
}

function files() {
  return readdirSync("drizzle").filter(f => f.endsWith(".sql")).sort();
}

// The caller owns the transaction and keeps all statements on one connection.
export async function migrate(exec: (sql: string) => Promise<unknown>, query: (sql: string, params: string[]) => Promise<{ rows: { name: string }[] }>, migrations = files()) {
  await exec("CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())");
  const { rows } = await query("SELECT name FROM _migrations", []);
  const applied = new Set(rows.map(r => r.name));
  for (const f of migrations) {
    if (applied.has(f)) continue;
    for (const stmt of readFileSync(join("drizzle", f), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await exec(stmt);
    }
    await query("INSERT INTO _migrations (name) VALUES ($1)", [f]);
  }
}

export async function postgresTransaction<T>(client: import("pg").PoolClient, work: () => Promise<T>) {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(749620436)");
    await migrate(sql => client.query(sql), (sql, args) => client.query(sql, args));
    const result = await work();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function makeDb() {
  if (process.env.DATABASE_URL) {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    pool.on("error", error => console.error("Idle PostgreSQL connection lost", error.message));
    try {
      const client = await pool.connect();
      try { await postgresTransaction(client, async () => {}); }
      finally { client.release(); }
      return drizzle(pool, { schema });
    } catch (error) {
      await pool.end();
      throw error;
    }
  }
  const { drizzle } = await import("drizzle-orm/pglite");
  const { PGlite } = await import("@electric-sql/pglite");
  const release = acquireOwnership();
  let client;
  try {
    const migrations = files();
    // Store the last successful migration set with the data so restores carry it too.
    const marker = join(DATA_DIR, ".applied-files");
    const version = JSON.stringify(migrations);
    const changed = !existsSync(marker) || readFileSync(marker, "utf8") !== version;
    backupIfDue(changed);
    client = new PGlite(DATA_DIR);
    await client.transaction(tx => migrate(sql => tx.exec(sql), (sql, params) => tx.query(sql, params), migrations));
    if (changed) writeFileSync(marker, version);
    return drizzle(client, { schema });
  } catch (error) {
    try { await client?.close(); } finally { release(); }
    throw error;
  }
}

const g = globalThis as unknown as { __db?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!g.__db) g.__db = makeDb().catch(error => {
    delete g.__db;
    throw error;
  });
  return g.__db;
}

export { schema };
