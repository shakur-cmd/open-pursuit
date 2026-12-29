// Scheduled daily sync: runs every saved search for every organization,
// generates new_match/deadline/amendment alerts, records a sync_runs row,
// and emails a digest via Resend. Scheduled by launchd (see scripts/launchd/).
// Manual run: bun run sync:daily
import { existsSync } from "node:fs";

// bun auto-loads .env; under node/tsx do it explicitly.
if (existsSync(".env") && typeof process.loadEnvFile === "function" && !process.versions.bun) process.loadEnvFile(".env");

async function main() {
  const { getDb, schema } = await import("../src/db");
  const { runOrgDailySync } = await import("../src/lib/sync-core");
  const { buildDigestHtml, sendEmail } = await import("../src/lib/notify");

  if (!process.env.DATABASE_URL) {
    console.warn("[daily-sync] DATABASE_URL not set — using PGlite; this will fail if the dev server is running.");
  }
  const db = await getDb();
  const orgs = await db.select().from(schema.organizations);
  if (!orgs.length) {
    console.log("[daily-sync] no organizations — nothing to do");
    return;
  }

  const results = [];
  for (const org of orgs) {
    console.log(`[daily-sync] ${org.name}...`);
    const r = await runOrgDailySync(org, "daily");
    console.log(
      `  searches=${r.searchesRun} failed=${r.searchesFailed} fetched=${r.fetched} newMatches=${r.newMatches.length} deadlines=${r.upcomingDeadlines.length}`
    );
    for (const e of r.errors) console.warn(`  ⚠ ${e}`);
    results.push(r);
  }

  if (process.env.SKIP_DIGEST === "1") {
    console.log("[daily-sync] digest deferred to the intelligence pass (SKIP_DIGEST=1)");
    return;
  }
  const digest = buildDigestHtml(results);
  if (digest.notable || process.env.DIGEST_ALWAYS === "1") {
    const { sent, detail } = await sendEmail(digest.subject, digest.html);
    console.log(sent ? `[daily-sync] digest ${detail}` : `[daily-sync] digest NOT sent: ${detail}`);
  } else {
    console.log("[daily-sync] nothing notable — no digest sent");
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("[daily-sync] fatal:", e);
    process.exit(1);
  });
