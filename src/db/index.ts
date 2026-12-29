import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
//     (at most once per 20h, keep 3) so corruption means restore, not data loss.

const DATA_DIR = ".pgdata";
const LOCK_FILE = ".pgdata.lock.json";
const BACKUP_DIR = ".pgdata-backups";
const BACKUP_MIN_AGE_MS = 20 * 60 * 60 * 1000;
const BACKUPS_TO_KEEP = 3;

type Db = ReturnType<typeof makeDb> extends Promise<infer T> ? T : never;

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireOwnership(): void {
  const lockPath = join(process.cwd(), LOCK_FILE);
  if (existsSync(lockPath)) {
    try {
      const lock = JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: number; cmd?: string };
      if (lock.pid && lock.pid !== process.pid && pidAlive(lock.pid)) {
        throw new Error(
          `Another process already has ${DATA_DIR} open: pid ${lock.pid} (${lock.cmd ?? "unknown"}). ` +
            "PGlite is single-process — stop that process first (usually the dev server), then retry. " +
            "Refusing to open the database twice; a concurrent open corrupts it."
        );
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes("single-process")) throw e;
      // Unreadable/garbled lock file from a crash — treat as stale.
    }
  }
  writeFileSync(lockPath, JSON.stringify({ pid: process.pid, cmd: process.argv.slice(1).join(" "), startedAt: new Date().toISOString() }));
  // Best-effort release; a SIGKILL leaves the file behind, and the liveness
  // check above treats a dead owner's lock as stale.
  process.on("exit", () => {
    try {
      const lock = JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: number };
      if (lock.pid === process.pid) rmSync(lockPath, { force: true });
    } catch {
      /* already gone */
    }
  });
}

function backupIfDue(): void {
  const dataPath = join(process.cwd(), DATA_DIR);
  if (!existsSync(dataPath)) return;
  const backupRoot = join(process.cwd(), BACKUP_DIR);
  mkdirSync(backupRoot, { recursive: true });
  const backups = readdirSync(backupRoot).sort(); // names are ISO-ish timestamps → lexicographic = chronological
  const newest = backups[backups.length - 1];
  if (newest) {
    const age = Date.now() - new Date(newest.replace(/_/g, ":")).getTime();
    if (Number.isFinite(age) && age < BACKUP_MIN_AGE_MS) return;
  }
  const stamp = new Date().toISOString().replace(/:/g, "_").slice(0, 19);
  cpSync(dataPath, join(backupRoot, stamp), { recursive: true });
  for (const old of backups.slice(0, Math.max(0, backups.length + 1 - BACKUPS_TO_KEEP))) {
    rmSync(join(backupRoot, old), { recursive: true, force: true });
  }
}

/** Apply pending drizzle/*.sql migrations, tracked in _migrations (same contract as scripts/db-push.ts). */
async function migrate(exec: (sql: string) => Promise<unknown>, query: (sql: string, params: unknown[]) => Promise<{ rows: Array<{ name: string }> }>) {
  await exec(`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`);
  const { rows } = await query(`SELECT name FROM _migrations`, []);
  const applied = new Set(rows.map((r) => r.name));
  const dir = join(process.cwd(), "drizzle");
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    if (applied.has(f)) continue;
    for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await exec(stmt);
    }
    await query(`INSERT INTO _migrations (name) VALUES ($1)`, [f]);
    console.log(`[db] applied migration ${f}`);
  }
}

async function makeDb() {
  if (process.env.DATABASE_URL) {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await migrate(
      (sql) => pool.query(sql),
      (sql, params) => pool.query(sql, params as never)
    );
    return drizzle(pool, { schema });
  }
  acquireOwnership();
  backupIfDue();
  const { drizzle } = await import("drizzle-orm/pglite");
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(DATA_DIR);
  await migrate(
    (sql) => client.exec(sql),
    async (sql, params) => (await client.query(sql, params as never)) as { rows: Array<{ name: string }> }
  );
  return drizzle(client, { schema });
}

const g = globalThis as unknown as { __db?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!g.__db) g.__db = makeDb();
  return g.__db;
}

export { schema };
