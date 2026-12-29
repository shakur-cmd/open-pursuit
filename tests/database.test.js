import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

function fixture(run) {
  const cwd = mkdtempSync(join(tmpdir(), "pursuit-db-"));
  const push = () => spawnSync("node", ["--import", import.meta.resolve("tsx"), resolve("scripts/db-push.ts")], {
    cwd, env: { ...process.env, DATABASE_URL: "" }, encoding: "utf8",
  });
  try { mkdirSync(join(cwd, "drizzle")); run(cwd, push); }
  finally { rmSync(cwd, { recursive: true, force: true }); }
}

test("an unreadable owner record is never taken over", () => fixture((cwd, push) => {
  const lock = join(cwd, ".pgdata.lock.json");
  writeFileSync(lock, "{");
  expect(push().status).toBe(1);
  expect(readFileSync(lock, "utf8")).toBe("{");
}));

test("failed schema changes roll back and can be retried", () => fixture((cwd, push) => {
  const file = join(cwd, "drizzle/001.sql");
  const create = "CREATE TABLE example(id int);";
  writeFileSync(file, create + "--> statement-breakpoint SELECT * FROM missing;");
  expect(push().stderr).toContain("missing");
  writeFileSync(file, create);
  const retry = push();
  expect(retry.stderr).toBe("");
  expect(retry.status).toBe(0);
  writeFileSync(join(cwd, "drizzle/002.sql"), "ALTER TABLE example ADD COLUMN name text;");
  expect(push().status).toBe(0);
  expect(readdirSync(join(cwd, ".pgdata-backups"))).toHaveLength(2);
}), 30000);

test("a competing acquisition cannot enter during stale-owner recovery", () => fixture((cwd, push) => {
  mkdirSync(join(cwd, ".pgdata.lock.json.acquiring"));
  expect(push().status).toBe(1);
  expect(readdirSync(cwd)).not.toContain(".pgdata");
}));
