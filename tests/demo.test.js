import { test, expect } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";

test("a failed demo rolls back and retries preserve the original pursuit", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "pursuit-demo-"));
  const seed = () => spawnSync("node", ["--import", import.meta.resolve("tsx"), resolve("scripts/seed.ts")], {
    cwd, env: { ...process.env, DATABASE_URL: "" }, encoding: "utf8",
  });
  try {
    cpSync("drizzle", join(cwd, "drizzle"), {recursive:true});
    writeFileSync(join(cwd, "drizzle/9001_block.sql"), "ALTER TABLE attachment_items ADD CONSTRAINT demo_block CHECK(false)");
    expect(seed().stderr).toContain("demo_block");
    writeFileSync(join(cwd, "drizzle/9002_allow.sql"), "ALTER TABLE attachment_items DROP CONSTRAINT demo_block");
    const retry = seed();
    expect(retry.status, retry.stderr).toBe(0);
    expect(seed().status).toBe(0);
    const db = new PGlite(join(cwd, ".pgdata"));
    try {
      expect((await db.query("SELECT id FROM pursuits")).rows).toHaveLength(1);
      const rows = await db.query(`SELECT r.status FROM pursuits p
        JOIN requirements r ON r.opportunity_id=p.opportunity_id
        JOIN proposal_sections s ON s.pursuit_id=p.id AND r.proposal_section_id=s.id
        WHERE s.content IS NOT NULL AND r.mandatory ORDER BY r.sort_order`);
      expect(rows.rows.map(row=>row.status)).toEqual(["addressed","in_progress"]);
      expect((await db.query("SELECT id FROM attachment_items WHERE required AND status='missing'")).rows).toHaveLength(1);
    } finally { await db.close(); }
  } finally { rmSync(cwd, {recursive:true,force:true}); }
}, 45000);
