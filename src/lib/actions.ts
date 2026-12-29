"use server";

// Server actions: entity CRUD, onboarding, readiness, sync, scoring, pursuits.

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { searchGrants, normalizeGrant } from "@/lib/grantsgov";
import { searchSam, normalizeSamNotice, usDate, SamBudgetExceededError, samKeyFor } from "@/lib/samgov";
import { upsertBatch, rescoreOrg, runSavedSearchById } from "@/lib/sync-core";
import {
  summarizeOpportunity,
  extractWorkPackages,
  generateOutreach,
  normalizeSubResponse,
  type OutreachKind,
} from "@/lib/ai";

import { ORG_COOKIE, requireOrg } from "./active-org";

export async function switchOrg(orgId: string) {
  const jar = await cookies();
  jar.set(ORG_COOKIE, orgId, { path: "/" });
  revalidatePath("/", "layout");
}

export async function createOrg(formData: FormData) {
  const db = await getDb();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const [org] = await db.insert(schema.organizations).values({ name }).returning();
  const jar = await cookies();
  jar.set(ORG_COOKIE, org.id, { path: "/" });
  redirect("/onboarding");
}

// Progressive onboarding (PRD §7 v1.5): every field skippable; whatever is
// provided lands on the profile once and is reused everywhere.
export async function updateOrgProfile(orgId: string, formData: FormData) {
  await requireOrg(orgId);
  const db = await getDb();
  const str = (k: string) => {
    const v = formData.get(k);
    return v === null ? undefined : String(v).trim() || null;
  };
  const list = (k: string) => {
    const v = formData.get(k);
    if (v === null) return undefined;
    return String(v)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  };
  const updates: Record<string, unknown> = {};
  for (const k of ["name", "legalName", "entityType", "uei", "cageCode", "samStatus", "capabilities", "pastPerformance", "homeState", "samApiKey", "samApiTier"] as const) {
    const v = str(k);
    if (v !== undefined) updates[k] = v;
  }
  if (updates.name === null) delete updates.name; // name is required; ignore blanking
  if (updates.samStatus === null) updates.samStatus = "none";
  if (updates.samApiTier === null) updates.samApiTier = "personal";
  if (updates.homeState) updates.homeState = String(updates.homeState).toUpperCase().slice(0, 2);
  for (const [k, v] of [
    ["naicsCodes", list("naicsCodes")],
    ["pscCodes", list("pscCodes")],
    ["certifications", list("certifications")],
    ["serviceStates", list("serviceStates")?.map((s) => s.toUpperCase().slice(0, 2))],
    ["exclusionKeywords", list("exclusionKeywords")],
  ] as const) {
    if (v !== undefined) updates[k] = v;
  }
  if (Object.keys(updates).length) {
    await db.update(schema.organizations).set(updates).where(eq(schema.organizations.id, orgId));
    await rescoreOrg(orgId);
  }
  revalidatePath("/", "layout");
}

export async function setReadinessStatus(orgId: string, key: string, status: string) {
  await requireOrg(orgId);
  const db = await getDb();
  await db
    .insert(schema.readinessItems)
    .values({ orgId, key, status })
    .onConflictDoUpdate({
      target: [schema.readinessItems.orgId, schema.readinessItems.key],
      set: { status, updatedAt: new Date() },
    });
  revalidatePath("/readiness");
  revalidatePath("/");
}

export async function syncGrants(orgId: string, keyword: string) {
  await requireOrg(orgId);
  const db = await getDb();
  const { hits, hitCount } = await searchGrants({ keyword, rows: 50 });
  const changes = await upsertBatch(orgId,hits.map(hit => normalizeGrant(hit)));
  await rescoreOrg(orgId,changes.map(c => c.id));
  await db.insert(schema.alerts).values({
    orgId,
    kind: "sync",
    message: `Grants.gov: ${hits.length} of ${hitCount} matches synced for "${keyword}"`,
  });
  revalidatePath("/search");
  revalidatePath("/");
}

export async function syncSam(orgId: string, params: { title?: string; ncode?: string; state?: string; daysBack?: number }) {
  await requireOrg(orgId);
  const db = await getDb();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  const samKey = org ? samKeyFor(org) : null;
  if (!org || !samKey) throw new Error("No SAM.gov API key — add it in Settings or set SAM_API_KEY in .env.");
  const to = new Date();
  const from = new Date(Date.now() - (params.daysBack ?? 30) * 86_400_000);
  try {
    const { notices } = await searchSam(orgId, samKey, org.samApiTier, {
      postedFrom: usDate(from),
      postedTo: usDate(to),
      title: params.title,
      ncode: params.ncode,
      state: params.state,
      limit: 100,
    });
    const changes = await upsertBatch(orgId,notices.map(n => normalizeSamNotice(n)));
    await rescoreOrg(orgId,changes.map(c => c.id));
    await db.insert(schema.alerts).values({ orgId, kind: "sync", message: `SAM.gov: ${notices.length} notices synced` });
  } catch (e) {
    if (e instanceof SamBudgetExceededError) {
      await db.insert(schema.alerts).values({ orgId, kind: "sync", message: e.message });
    }
    throw e;
  }
  revalidatePath("/search");
  revalidatePath("/");
}

export async function rescoreAll(orgId: string) {
  await requireOrg(orgId);
  await rescoreOrg(orgId);
  revalidatePath("/search");
}

export async function generateSummary(oppId: string) {
  const db = await getDb();
  const [opp] = await db.select().from(schema.opportunities).where(and(eq(schema.opportunities.id, oppId), eq(schema.opportunities.orgId, await requireOrg())));
  if (!opp) return;
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, opp.orgId));
  if (!org) return;
  const summary = await summarizeOpportunity(opp, org);
  if (!summary.trim()) throw new Error("Empty AI summary");
  await db.update(schema.opportunities).set({ aiSummary: summary }).where(eq(schema.opportunities.id, oppId));
  revalidatePath(`/opportunities/${oppId}`);
}

// Settings forms return explicit feedback (used with useActionState) — saving
// silently with no confirmation or error is what made the old page unusable.
// (type-only export — a "use server" file may only export async functions as values)
export interface SettingsFormState {
  ok: boolean;
  message: string;
}

export async function saveAiSettings(
  _prev: SettingsFormState,
  formData: FormData
): Promise<SettingsFormState> {
  const { getSetting, retainedKey, resolveLlmConfig, complete, PROVIDER_PRESETS, normalizeOpenAiCompatibleBaseUrl, validateOpenRouterChatModel } = await import("@/lib/llm");
  const preset = String(formData.get("preset") ?? "anthropic");
  const provider = preset === "anthropic" ? "anthropic" : "openai-compatible";
  const model = String(formData.get("model") ?? "").trim() || PROVIDER_PRESETS[preset]?.exampleModel || "";
  const key = String(formData.get("apiKey") ?? "").trim();
  const baseUrl =
    provider === "openai-compatible"
      ? normalizeOpenAiCompatibleBaseUrl(String(formData.get("baseUrl") ?? "") || PROVIDER_PRESETS[preset]?.baseUrl || "")
      : "";

  // Validate before saving — a form that accepts garbage silently is worse than an error.
  if (provider === "openai-compatible" && !baseUrl) {
    return { ok: false, message: "Base URL is required for a custom OpenAI-compatible provider — nothing saved." };
  }
  if (!model) return { ok: false, message: "Model is required — nothing saved." };
  if (provider === "anthropic" && key === "" && !process.env.ANTHROPIC_API_KEY) {
    return { ok: false, message: "Anthropic needs an API key — nothing saved." };
  }

  if (baseUrl) {
    try {
      const url = new URL(baseUrl);
      if (url.username || url.password || url.search || url.hash ||
          !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname)))) throw new Error();
    } catch { return {ok:false,message:"Use an HTTPS endpoint or local HTTP server."}; }
  }
  const modelError = await validateOpenRouterChatModel(model, baseUrl);
  if (modelError) return {ok:false,message:modelError};
  const db = await getDb();
  const masked = key === "••••••••";
  const previous = await resolveLlmConfig();
  if (masked) {
    try { retainedKey(previous, provider, baseUrl); }
    catch (error) { return {ok:false,message:(error as Error).message}; }
  }
  // Never copy an environment credential into persistent settings.
  const stored = await getSetting("ai.apiKey");
  if (masked && stored !== null && stored !== previous?.apiKey && stored !== "")
    return {ok:false,message:"Settings changed. Reload before saving."};
  await db.transaction(async tx => {
    const entries = {"ai.preset":preset,"ai.provider":provider,"ai.baseUrl":baseUrl,"ai.model":model,"ai.apiKey":masked ? stored : key};
    for (const [name,value] of Object.entries(entries)) {
      if (value === null) {
        await tx.delete(schema.appSettings).where(eq(schema.appSettings.key,name));
      } else {
        await tx.insert(schema.appSettings).values({key:name,value}).onConflictDoUpdate({
          target:schema.appSettings.key,set:{value,updatedAt:new Date()}
        });
      }
    }
  });
  revalidatePath("/settings");
  revalidatePath("/", "layout");

  // Live test call so a wrong key/model/URL surfaces NOW, not on the first real feature use.
  try {
    const cfg = await resolveLlmConfig();
    if (!cfg) return { ok: false, message: "Saved, but no usable provider resolved — check the key." };
    await Promise.race([
      complete({
        system: "You are a connectivity check. Answer only with the requested final text.",
        prompt: "Reply with exactly: OK",
        maxTokens: 128,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("provider did not respond within 20s")), 20_000)
      ),
    ]);
    return { ok: true, message: `Saved ✓ — test call to ${cfg.model} succeeded.` };
  } catch (e) {
    return {
      ok: false,
      message: `Saved, but the test call FAILED: ${e instanceof Error ? e.message : String(e)} — fix the key/model/URL and save again.`,
    };
  }
}

export async function saveSamSettings(
  orgId: string,
  _prev: SettingsFormState,
  formData: FormData
): Promise<SettingsFormState> {
  await requireOrg(orgId);
  const db = await getDb();
  const key = String(formData.get("samApiKey") ?? "").trim();
  const tier = String(formData.get("samApiTier") ?? "personal");
  const updates: Record<string, unknown> = { samApiTier: tier };
  if (key !== "••••••••") updates.samApiKey = key || null; // masked = keep; blank = clear
  await db.update(schema.organizations).set(updates).where(eq(schema.organizations.id, orgId));
  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return {
    ok: true,
    message:
      key === "" ? "SAM.gov key cleared." : "Saved ✓ — key stored. (Not test-called: personal keys only get ~10 requests/day, so none are wasted here.)",
  };
}

export async function createPursuit(orgId: string, opportunityId: string, pursuitMode: string | null) {
  await requireOrg(orgId);
  const db = await getDb();
  // Idempotent per opportunity — a double-submit or stale page must not fork the
  // workspace (requirements are opportunity-scoped; two pursuits would fight over them).
  const [existing] = await db
    .select()
    .from(schema.pursuits)
    .where(and(eq(schema.pursuits.opportunityId, opportunityId),eq(schema.pursuits.orgId,orgId)));
  if (existing) redirect(`/workspace/${existing.id}`);
  // Derive the org from the opportunity — a stale form submitted after an entity
  // switch must not create a pursuit under the wrong entity.
  const [opp] = await db.select().from(schema.opportunities).where(and(eq(schema.opportunities.id, opportunityId), eq(schema.opportunities.orgId, await requireOrg())));
  if (!opp) return;
  await db.insert(schema.pursuits).values({ orgId: opp.orgId, opportunityId, pursuitMode, stage: "reviewing" });
  revalidatePath("/pursuits");
  redirect("/pursuits");
}

export async function updatePursuitStage(pursuitId: string, stage: string) {
  const db = await getDb();
  await db.update(schema.pursuits).set({ stage }).where(and(eq(schema.pursuits.id, pursuitId), eq(schema.pursuits.orgId, await requireOrg())));
  revalidatePath("/pursuits");
}

export async function saveSearch(orgId: string, formData: FormData) {
  await requireOrg(orgId);
  const db = await getDb();
  const name = String(formData.get("name") ?? "").trim();
  const source = String(formData.get("source") ?? "samgov");
  const keyword = String(formData.get("keyword") ?? "").trim();
  const ncode = String(formData.get("ncode") ?? "").trim();
  const state = String(formData.get("state") ?? "").trim();
  if (!name) return;
  await db.insert(schema.savedSearches).values({
    orgId,
    name,
    source,
    params: { keyword, ncode, state },
  });
  revalidatePath("/search");
}

// ——— Phase 2 Wave 2: automated subcontractor discovery (PRD §7, §14) ———

export async function saveDiscoverySettings(
  _prev: SettingsFormState,
  formData: FormData
): Promise<SettingsFormState> {
  const { setSetting } = await import("@/lib/llm");
  for (const [field, key] of [
    ["serperKey", "discovery.serperKey"],
    ["firecrawlKey", "discovery.firecrawlKey"],
  ] as const) {
    const v = String(formData.get(field) ?? "").trim();
    if (v !== "••••••••") await setSetting(key, v);
  }
  revalidatePath("/settings");
  const { resolveSearchProvider, resolveFetchProvider } = await import("@/lib/discovery");
  const [search, fetcher] = await Promise.all([resolveSearchProvider(), resolveFetchProvider()]);
  return {
    ok: true,
    message: search
      ? `Saved ✓ — search: ${search.name}${fetcher ? `, extraction: ${fetcher.name}` : " (no extraction key — prospects will be SERP-only)"}.`
      : "Saved ✓ — no search key set, so discovery stays disabled.",
  };
}

export async function runDiscovery(orgId: string, formData: FormData) {
  await requireOrg(orgId);
  const { resolveSearchProvider, resolveFetchProvider, looksLikeBusinessSite } = await import("@/lib/discovery");
  const db = await getDb();
  const keyword = String(formData.get("keyword") ?? "").trim();
  if (!keyword) return;
  const state = String(formData.get("state") ?? "").trim().toUpperCase().slice(0, 2);

  const search = await resolveSearchProvider();
  if (!search) throw new Error("No search provider configured — add a Serper.dev key in Settings.");
  const fetcher = await resolveFetchProvider();

  const query = `${keyword} small business${state ? ` ${state}` : ""} -site:sam.gov`;
  const results = (await search.search(query, 10)).filter((r) => looksLikeBusinessSite(r.url));

  // Skip domains already on the bench so re-runs don't duplicate prospects.
  const existing = await db.select().from(schema.subcontractors).where(eq(schema.subcontractors.orgId, orgId));
  const hostOf = (u: string | null) => {
    if (!u) return "";
    try {
      return new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  const knownHosts = new Set(existing.map((s) => hostOf(s.website ?? s.sourceUrl)));

  const candidates = [];
  for (const r of results.slice(0, 6)) {
    const host = hostOf(r.url);
    if (!host) continue;
    if (knownHosts.has(host)) continue;
    knownHosts.add(host);
    candidates.push({r,host});
  }
  const added = candidates.length;
  for (let i=0;i<added;i+=3) {
    await Promise.all(candidates.slice(i,i+3).map(async ({r,host}) => {
    const extracted = fetcher ? await fetcher.extract(r.url) : null;
    await db.insert(schema.subcontractors).values({
      orgId,
      name: extracted?.name || r.title.replace(/\s*[|–—-]\s*.{0,60}$/, "").trim() || host,
      email: extracted?.email ?? null,
      phone: extracted?.phone ?? null,
      website: `https://${host}`,
      capabilities: extracted?.services ?? r.snippet ?? null,
      capabilityTags: keyword.split(/[,;]/).map((s) => s.trim()).filter(Boolean),
      certifications: extracted?.certifications ?? [],
      state: extracted?.state ?? (state || null),
      status: "prospect",
      sourceUrl: r.url,
      retrievedAt: new Date(),
    });
    }));
  }
  await db.insert(schema.alerts).values({
    orgId,
    kind: "bench",
    message: `Discovery: ${added} prospects added for "${keyword}"${fetcher ? "" : " (SERP-only — add a Firecrawl key for contact extraction)"}`,
  });
  revalidatePath("/bench");
}

export async function deleteSubcontractor(subId: string) {
  const db = await getDb();
  await db.delete(schema.subcontractors).where(and(eq(schema.subcontractors.id, subId), eq(schema.subcontractors.orgId, await requireOrg())));
  revalidatePath("/bench");
}

// ——— Phase 2: work packages, bench, outreach (PRD §7) ———

export async function extractPackages(oppId: string) {
  const db = await getDb();
  const [opp] = await db.select().from(schema.opportunities).where(and(eq(schema.opportunities.id, oppId), eq(schema.opportunities.orgId, await requireOrg())));
  if (!opp) return;
  const extracted = await extractWorkPackages(opp);
  if (!extracted.length) throw new Error("No packages extracted. Existing packages retained.");
  await db.transaction(async tx => {
    // Re-extract replaces prior AI packages (manual ones stay) — otherwise retries duplicate cards.
    await tx
      .delete(schema.workPackages)
      .where(and(eq(schema.workPackages.opportunityId, oppId), eq(schema.workPackages.source, "ai")));
    for (const p of extracted) {
      await tx.insert(schema.workPackages).values({
        orgId: opp.orgId,
        opportunityId: opp.id,
        title: p.title,
        description: p.description,
        capabilityTags: p.capabilityTags ?? [],
        qualificationCriteria: p.qualificationCriteria,
      });
    }
  });
  revalidatePath(`/opportunities/${oppId}`);
}

export async function addWorkPackage(orgId: string, oppId: string, formData: FormData) {
  await requireOrg(orgId);
  const db = await getDb();
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  const [opp] = await db.select().from(schema.opportunities).where(and(eq(schema.opportunities.id,oppId),eq(schema.opportunities.orgId,orgId)));
  if (!opp) throw new Error("Opportunity unavailable");
  await db.insert(schema.workPackages).values({
    orgId,
    opportunityId: oppId,
    title,
    description: String(formData.get("description") ?? "").trim() || null,
    capabilityTags: String(formData.get("capabilityTags") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    source: "manual",
  });
  revalidatePath(`/opportunities/${oppId}`);
}

export async function deleteWorkPackage(pkgId: string, oppId: string) {
  const db = await getDb();
  await db.delete(schema.workPackages).where(and(eq(schema.workPackages.id,pkgId),eq(schema.workPackages.opportunityId,oppId),eq(schema.workPackages.orgId,await requireOrg())));
  revalidatePath(`/opportunities/${oppId}`);
}

export async function addSubcontractor(orgId: string, formData: FormData) {
  await requireOrg(orgId);
  const db = await getDb();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const str = (k: string) => String(formData.get(k) ?? "").trim() || null;
  const list = (k: string) =>
    String(formData.get(k) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  await db.insert(schema.subcontractors).values({
    orgId,
    name,
    contactName: str("contactName"),
    email: str("email"),
    phone: str("phone"),
    website: str("website"),
    capabilities: str("capabilities"),
    capabilityTags: list("capabilityTags"),
    naicsCodes: list("naicsCodes"),
    certifications: list("certifications"),
    state: str("state")?.toUpperCase().slice(0, 2) ?? null,
    notes: str("notes"),
  });
  revalidatePath("/bench");
}

// CSV import (PRD §7): header row required; recognized columns match the add form.
export async function importSubsCsv(orgId: string, formData: FormData) {
  await requireOrg(orgId);
  const db = await getDb();
  const csv = String(formData.get("csv") ?? "").trim();
  if (!csv) return;
  const [headerLine, ...lines] = csv.split(/\r?\n/).filter((l) => l.trim());
  // Minimal CSV: handles quoted fields with commas; no embedded newlines.
  const parseLine = (line: string): string[] =>
    (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? [])
      .map((c) => c.replace(/,$/, ""))
      .filter((_, i, arr) => i < arr.length - 1 || arr[i] !== "")
      .map((c) => (c.startsWith('"') ? c.slice(1, -1).replace(/""/g, '"') : c).trim());
  const headers = parseLine(headerLine).map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const col = (cells: string[], name: string) => cells[headers.indexOf(name)] ?? "";
  const listOf = (v: string) => v.split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
  const rows: (typeof schema.subcontractors.$inferInsert)[] = [];
  for (const line of lines) {
    const cells = parseLine(line);
    const name = col(cells, "name");
    if (!name) continue;
    rows.push({
      orgId,
      name,
      contactName: col(cells, "contactname") || col(cells, "contact") || null,
      email: col(cells, "email") || null,
      phone: col(cells, "phone") || null,
      website: col(cells, "website") || null,
      capabilities: col(cells, "capabilities") || null,
      capabilityTags: listOf(col(cells, "capabilitytags") || col(cells, "tags")),
      naicsCodes: listOf(col(cells, "naicscodes") || col(cells, "naics")),
      certifications: listOf(col(cells, "certifications")),
      state: col(cells, "state").toUpperCase().slice(0, 2) || null,
      notes: col(cells, "notes") || null,
    });
  }
  const imported = rows.length;
  await db.transaction(async tx => {
    for (let i=0;i<imported;i+=500) await tx.insert(schema.subcontractors).values(rows.slice(i,i+500));
  });
  await db.insert(schema.alerts).values({ orgId, kind: "bench", message: `CSV import: ${imported} subcontractors added` });
  revalidatePath("/bench");
}

export async function setSubStatus(subId: string, status: string) {
  const db = await getDb();
  await db.update(schema.subcontractors).set({ status }).where(and(eq(schema.subcontractors.id, subId), eq(schema.subcontractors.orgId, await requireOrg())));
  revalidatePath("/bench");
}

export async function createOutreach(
  orgId: string,
  subId: string,
  kind: OutreachKind,
  oppId: string | null,
  pkgId: string | null,
  dueDate: string | null
) {
  await requireOrg(orgId);
  const db = await getDb();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  const [sub] = await db
    .select()
    .from(schema.subcontractors)
    .where(and(eq(schema.subcontractors.id, subId), eq(schema.subcontractors.orgId, orgId)));
  if (!org || !sub) return;
  // Scope to this org — stale links after an entity switch must not leak another entity's context.
  const [opp] = oppId
    ? await db
        .select()
        .from(schema.opportunities)
        .where(and(eq(schema.opportunities.id, oppId), eq(schema.opportunities.orgId, orgId)))
    : [null];
  const [pkg] = pkgId
    ? await db
        .select()
        .from(schema.workPackages)
        .where(and(eq(schema.workPackages.id, pkgId), eq(schema.workPackages.orgId, orgId)))
    : [null];
  if (sub.status !== "active" || (oppId && !opp) || (pkgId && (!pkg || pkg.opportunityId !== oppId))) throw new Error("Invalid outreach selection");
  const content = await generateOutreach(kind, org, sub, opp ?? null, pkg ?? null);
  await db.insert(schema.outreachRequests).values({
    orgId,
    subcontractorId: subId,
    opportunityId: oppId,
    workPackageId: pkgId,
    kind,
    content,
    dueDate,
  });
  revalidatePath("/outreach");
}

export async function setOutreachStatus(requestId: string, status: string) {
  const db = await getDb();
  await db
    .update(schema.outreachRequests)
    .set({ status, ...(status === "sent" ? { sentAt: new Date() } : {}) })
    .where(and(eq(schema.outreachRequests.id, requestId), eq(schema.outreachRequests.orgId, await requireOrg())));
  revalidatePath("/outreach");
}

export async function intakeResponse(orgId: string, formData: FormData) {
  await requireOrg(orgId);
  const db = await getDb();
  const subId = String(formData.get("subcontractorId") ?? "");
  const rawInput = String(formData.get("rawInput") ?? "").trim();
  if (!subId || !rawInput) return;
  const [sub] = await db.select().from(schema.subcontractors).where(and(eq(schema.subcontractors.id, subId), eq(schema.subcontractors.orgId, await requireOrg())));
  if (!sub) return;
  const requestId = String(formData.get("outreachRequestId") ?? "") || null;
  if (requestId) {
    const t = schema.outreachRequests;
    const [request] = await db.select().from(t).where(and(eq(t.id,requestId),eq(t.orgId,orgId),eq(t.subcontractorId,subId)));
    if (!request) throw new Error("Outreach request does not belong to this subcontractor");
  }
  const { extracted, gaps } = await normalizeSubResponse(sub, rawInput);
  await db.transaction(async tx => {
    await tx.insert(schema.subResponses).values({
    orgId,
    subcontractorId: subId,
    outreachRequestId: requestId,
    channel: String(formData.get("channel") ?? "notes"),
    rawInput,
    extracted,
    gaps,
  });
    if (requestId) {
      const t = schema.outreachRequests;
      const updated = await tx.update(t).set({status:"responded"}).where(and(eq(t.id,requestId),eq(t.orgId,orgId),eq(t.subcontractorId,subId))).returning();
      if (!updated.length) throw new Error("Outreach request changed");
    }
  });
  revalidatePath("/outreach");
}

export async function runSavedSearch(searchId: string) {
  const t = schema.savedSearches;
  const [search] = await (await getDb()).select().from(t).where(and(eq(t.id,searchId),eq(t.orgId,await requireOrg())));
  if (!search) throw new Error("Search unavailable");
  await runSavedSearchById(searchId);
  revalidatePath("/search");
  revalidatePath("/");
}
