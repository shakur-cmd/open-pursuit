// Shared sync engine: used by the in-app server actions AND the scheduled
// daily-sync script. Everything here is plain library code — no "use server",
// no revalidatePath — so it runs identically inside Next and under tsx/launchd.

import { and, eq, gte, inArray, like, lte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { SamBudgetExceededError } from "@/lib/samgov";
import { scoreOpportunity } from "@/lib/scoring";
import { SOURCES } from "@/lib/sources";
import type { NormalizedOpportunity } from "@/lib/sources";
import type { Opportunity, Organization, SavedSearch } from "@/db/schema";

export type { NormalizedOpportunity };

// A first-seen opportunity scoring at least this (or gated future_ready) is digest-worthy.
export const NEW_MATCH_MIN_SCORE = 60;
export const DEADLINE_WINDOW_DAYS = 7;

// Postgres jsonb does not preserve key order, so naive JSON.stringify comparison
// flags every stored payload as "changed". Compare with sorted keys instead.
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  return `{${Object.keys(v as Record<string, unknown>)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
    .join(",")}}`;
}

export async function upsertBatch(orgId: string, results: NormalizedOpportunity[]) {
  if (!results.length) return [];
  const db = await getDb();
  const source = results[0].source;
  const incoming = new Map(results.map(n => [n.sourceId, n]));
  const o = schema.opportunities;
  return db.transaction(async tx => {
    const rows = await tx.select({id:o.id, sourceId:o.sourceId, scoredAt:o.scoredAt, raw:o.raw, description:o.description})
      .from(o).where(and(eq(o.orgId,orgId),eq(o.source,source),inArray(o.sourceId,[...incoming.keys()])))
      .orderBy(o.id).for("update");
    const changes = [];
    for (const existing of rows) {
      const n = incoming.get(existing.sourceId)!;
      incoming.delete(existing.sourceId);
      if (source === "samgov" && !n.description && existing.description && !/^https?:\/\//i.test(existing.description)
        && stableStringify({ ...(n.raw as object), description: existing.description }) === stableStringify(existing.raw)) {
        n.description = existing.description;
        n.raw = { ...(n.raw as object), description: existing.description };
      }
      const amended = stableStringify(existing.raw) !== stableStringify(n.raw);
      if (amended) {
        await tx.insert(schema.opportunitySnapshots).values({ opportunityId: existing.id, raw: existing.raw ?? {} });
        await tx.update(o).set({ ...n, fetchedAt: new Date(), scoredAt: null, scoreBreakdown: null }).where(eq(o.id, existing.id));
        await tx.insert(schema.alerts).values({orgId, kind:"amendment", message:`Updated: ${n.title}`, opportunityId:existing.id});
      }
      changes.push({ id:existing.id, isNew:false, amended, needsScore:!existing.scoredAt });
    }
    if (incoming.size) {
      const fresh = await tx.insert(o).values([...incoming.values()].map(n => ({orgId,...n})))
        .onConflictDoNothing().returning();
      changes.push(...fresh.map(({id})=>({id,isNew:true,amended:false,needsScore:true})));
    }
    return changes;
  });
}

export async function upsertOpportunity(orgId: string, n: NormalizedOpportunity) {
  const [result] = await upsertBatch(orgId,[n]);
  if (result) return result;
  // Another sync inserted the same source ID between the read and insert.
  const [retry] = await upsertBatch(orgId,[n]);
  if (!retry) throw Error("Concurrent opportunity change. Retry sync.");
  return retry;
}

export async function rescoreOrg(orgId: string, ids?: string[]): Promise<void> {
  if (ids && !ids.length) return;
  const db = await getDb();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  if (!org) return;
  const opps = await db.select().from(schema.opportunities).where(and(eq(schema.opportunities.orgId, orgId), ids && inArray(schema.opportunities.id,ids)));
  for (const opp of opps) {
    const fit = scoreOpportunity(opp, org);
    await db
      .update(schema.opportunities)
      .set({
        fitScore: fit.score,
        futureFitScore: fit.futureScore,
        eligibilityGate: fit.gate,
        recommendation: fit.recommendation,
        scoreBreakdown: { factors: fit.factors, reasons: fit.reasons, improvements: fit.improvements, gateReasons: fit.gateReasons },
        scoredAt: new Date(),
      })
      .where(eq(schema.opportunities.id, opp.id));
  }
}

/** Run one saved search (any source), upsert results, rescore, stamp lastRunAt. */
export async function runSavedSearchById(searchId: string): Promise<{ fetched: number }> {
  const db = await getDb();
  const [s] = await db.select().from(schema.savedSearches).where(eq(schema.savedSearches.id, searchId));
  if (!s) return { fetched: 0 };
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, s.orgId));
  if (!org) return { fetched: 0 };
  const normalized = await runOneSearch(org, s);
  const rows = await upsertBatch(org.id, normalized);
  await rescoreOrg(org.id,rows.filter(r=>r.needsScore || r.amended).map(r=>r.id));
  await db.update(schema.savedSearches).set({ lastRunAt: new Date() }).where(eq(schema.savedSearches.id, s.id));
  await db.insert(schema.alerts).values({
    orgId: org.id,
    kind: "sync",
    message: `${SOURCES[s.source]?.label ?? s.source}: ${normalized.length} results synced for "${s.name}"`,
  });
  return { fetched: normalized.length };
}

export interface OrgSyncResult {
  org: Organization;
  searchesRun: number;
  searchesFailed: number;
  fetched: number;
  errors: string[];
  newMatches: Opportunity[]; // first-seen, scored ≥ NEW_MATCH_MIN_SCORE
  amended: Opportunity[];
  upcomingDeadlines: Opportunity[]; // deadline inside the window, newly alerted this run
}

type Listings = Map<string, Promise<NormalizedOpportunity[]>>;
async function runOneSearch(org: Organization, s: SavedSearch, cache?: Listings, reservedRequests = 0): Promise<NormalizedOpportunity[]> {
  const source = SOURCES[s.source];
  if (!source) throw new Error(`Unknown saved-search source "${s.source}"`);
  if (!cache || !["eva","subnet","vendornet","nyscr"].includes(s.source)) return source.search(org, s.params, reservedRequests);
  if (!cache.has(s.source)) cache.set(s.source, source.search(org, {}));
  const rows = await cache.get(s.source)!;
  const kw = s.params.keyword?.trim().toLowerCase();
  const agency = s.params.agency?.trim().toLowerCase();
  const state = s.params.state?.trim().toUpperCase();
  return rows.filter(o => {
    if (s.source === "eva" && agency && !o.agency?.toLowerCase().includes(agency)) return false;
    if (s.source === "subnet" && state && o.placeOfPerformanceState !== state) return false;
    return !kw || `${o.title} ${(s.source === "vendornet" ? o.agency : o.description) ?? ""}`.toLowerCase().includes(kw);
  });
}

/** Run every saved search for one org, rescore, and generate new_match + deadline alerts. */
export async function runOrgDailySync(org: Organization, trigger: "manual" | "daily" = "daily"): Promise<OrgSyncResult> {
  const db = await getDb();
  const startedAt = new Date();
  const result: OrgSyncResult = {
    org, searchesRun: 0, searchesFailed: 0, fetched: 0,
    errors: [], newMatches: [], amended: [], upcomingDeadlines: [],
  };
  const newIds: string[] = [];
  const amendedIds: string[] = [];
  const dirty = new Set<string>();

  const searches = await db.select().from(schema.savedSearches).where(eq(schema.savedSearches.orgId, org.id));
  if (!searches.length) result.errors.push("No saved searches configured — nothing to sync. Add some on the Search page.");

  // Free sources first, SAM.gov (budgeted) last so a blown budget never blocks the rest.
  const ordered = [...searches].sort((a, b) => Number(a.source === "samgov") - Number(b.source === "samgov"));
  const listings: Listings = new Map();
  let samBudgetHit = false;
  for (const [index,s] of ordered.entries()) {
    if (s.source === "samgov" && samBudgetHit) continue;
    try {
      const normalized = await runOneSearch(org, s, listings, ordered.length - index - 1);
      result.fetched += normalized.length;
      for (const { id, isNew, amended, needsScore } of await upsertBatch(org.id, normalized)) {
        if (needsScore || amended) dirty.add(id);
        if (isNew) newIds.push(id);
        if (amended) amendedIds.push(id);
      }
      await db.update(schema.savedSearches).set({ lastRunAt: new Date() }).where(eq(schema.savedSearches.id, s.id));
      result.searchesRun++;
    } catch (e) {
      if (e instanceof SamBudgetExceededError) samBudgetHit = true;
      result.searchesFailed++;
      result.errors.push(`"${s.name}" (${s.source}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  await rescoreOrg(org.id,[...dirty]);

  // new_match alerts: first-seen opportunities that score well (or would, once readiness gaps close).
  if (newIds.length) {
    const fresh = await db.select().from(schema.opportunities).where(inArray(schema.opportunities.id, newIds));
    for (const opp of fresh) {
      if (!opp.active || opp.eligibilityGate === "blocked" || opp.recommendation === "no_bid" || (opp.source === "samgov" && !opp.description)) continue;
      const qualifies =
        (opp.fitScore ?? 0) >= NEW_MATCH_MIN_SCORE ||
        (opp.eligibilityGate === "future_ready" && (opp.futureFitScore ?? 0) >= NEW_MATCH_MIN_SCORE);
      if (!qualifies) continue;
      result.newMatches.push(opp);
      await db.insert(schema.alerts).values({
        orgId: org.id,
        kind: "new_match",
        message: `New match (${opp.fitScore ?? opp.futureFitScore}/100): ${opp.title}`,
        opportunityId: opp.id,
      });
    }
    if (amendedIds.length) {
      result.amended = await db.select().from(schema.opportunities).where(inArray(schema.opportunities.id, amendedIds));
    }
  } else if (amendedIds.length) {
    result.amended = await db.select().from(schema.opportunities).where(inArray(schema.opportunities.id, amendedIds));
  }

  // Deadline alerts: active, relevant, closing within the window, not already alerted.
  const now = new Date();
  const windowEnd = new Date(now.getTime() + DEADLINE_WINDOW_DAYS * 86_400_000);
  const closing = await db
    .select()
    .from(schema.opportunities)
    .where(
      and(
        eq(schema.opportunities.orgId, org.id),
        eq(schema.opportunities.active, true),
        gte(schema.opportunities.responseDeadline, now),
        lte(schema.opportunities.responseDeadline, windowEnd)
      )
    );
  if (closing.length) {
    const pursued = new Set(
      (await db.select({ oppId: schema.pursuits.opportunityId }).from(schema.pursuits)
        .where(inArray(schema.pursuits.opportunityId, closing.map((o) => o.id)))).map((r) => r.oppId)
    );
    const alreadyAlerted = new Set(
      (await db.select({ oppId: schema.alerts.opportunityId, message: schema.alerts.message }).from(schema.alerts)
        .where(and(eq(schema.alerts.kind, "deadline"), inArray(schema.alerts.opportunityId, closing.map((o) => o.id)))))
        .map((r) => r.oppId + ":" + r.message.slice(-24))
    );
    for (const opp of closing) {
      const relevant = pursued.has(opp.id) || (opp.fitScore ?? 0) >= NEW_MATCH_MIN_SCORE;
      if (!relevant || alreadyAlerted.has(opp.id + ":" + opp.responseDeadline!.toISOString())) continue;
      const days = Math.ceil((opp.responseDeadline!.getTime() - now.getTime()) / 86_400_000);
      result.upcomingDeadlines.push(opp);
      await db.insert(schema.alerts).values({
        orgId: org.id,
        kind: "deadline",
        message: `Deadline in ${days} day${days === 1 ? "" : "s"}: ${opp.title} · ${opp.responseDeadline!.toISOString()}`,
        opportunityId: opp.id,
      });
    }
  }

  // SAM.gov renewal reminder: one alert per 30 days once the registration is inside 60 days of expiring.
  if (org.samExpiration) {
    const exp = new Date(org.samExpiration);
    const days = Math.ceil((exp.getTime() - now.getTime()) / 86_400_000);
    if (days <= 60) {
      const since = new Date(now.getTime() - 30 * 86_400_000);
      const recent = await db.select({ id: schema.alerts.id }).from(schema.alerts)
        .where(and(eq(schema.alerts.orgId, org.id), eq(schema.alerts.kind, "deadline"),
          like(schema.alerts.message, days >= 0 ? "SAM.gov registration renew%" : "SAM.gov registration EXPIRED%"), gte(schema.alerts.createdAt, since)));
      if (!recent.length) {
        await db.insert(schema.alerts).values({
          orgId: org.id,
          kind: "deadline",
          message: days >= 0
            ? `SAM.gov registration renews in ${days} days (${org.samExpiration}). Renew at sam.gov to stay eligible.`
            : `SAM.gov registration EXPIRED ${-days} days ago (${org.samExpiration}). Renew at sam.gov now.`,
        });
      }
    }
  }

  const status = result.errors.length === 0 ? "ok" : result.searchesRun > 0 ? "partial" : "error";
  await db.insert(schema.syncRuns).values({
    orgId: org.id,
    trigger,
    status,
    stats: {
      searchesRun: result.searchesRun,
      searchesFailed: result.searchesFailed,
      fetched: result.fetched,
      new: newIds.length,
      newMatches: result.newMatches.length,
      amended: amendedIds.length,
      deadlineAlerts: result.upcomingDeadlines.length,
    },
    error: result.errors.length ? result.errors.join("\n") : null,
    startedAt,
    finishedAt: new Date(),
  });
  return result;
}
