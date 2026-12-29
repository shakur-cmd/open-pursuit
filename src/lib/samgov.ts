// SAM.gov Get Opportunities Public API client (PRD §2, §14).
// Personal API key ≈ 10 requests/day, so every call passes through a persisted
// daily budget check (api_usage table) and pulls the widest useful window per request.

import { getDb, schema } from "@/db";
import { and, eq, sql } from "drizzle-orm";
import { decodeEntities } from "./text";

const BASE = "https://api.sam.gov/opportunities/v2/search";
export const DAILY_BUDGET: Record<string, number> = { personal: 10, system: 1000 };

export class SamBudgetExceededError extends Error {
  constructor(used: number, budget: number) {
    super(
      `SAM.gov daily request budget reached (${used}/${budget}). ` +
        `Personal keys allow ~10 requests/day; apply for a system account to raise this (readiness checklist).`
    );
  }
}

async function consumeBudget(orgId: string, tier: string, reserved = 0): Promise<void> {
  const db = await getDb();
  const today = new Date().toISOString().slice(0, 10);
  const budget = (DAILY_BUDGET[tier] ?? 10) - reserved;
  if (budget <= 0) throw new SamBudgetExceededError(0, 0);
  const [row] = await db
    .insert(schema.apiUsage)
    .values({ orgId, api: "samgov", day: today, count: 1 })
    .onConflictDoUpdate({
      target: [schema.apiUsage.orgId, schema.apiUsage.api, schema.apiUsage.day],
      set: { count: sql`${schema.apiUsage.count} + 1` },
      setWhere: sql`${schema.apiUsage.count} < ${budget}`,
    })
    .returning();
  if (!row) throw new SamBudgetExceededError(budget, budget);
}

export async function samBudgetStatus(orgId: string, tier: string) {
  const db = await getDb();
  const today = new Date().toISOString().slice(0, 10);
  const [row] = await db
    .select()
    .from(schema.apiUsage)
    .where(
      and(
        eq(schema.apiUsage.orgId, orgId),
        eq(schema.apiUsage.api, "samgov"),
        eq(schema.apiUsage.day, today)
      )
    );
  return { used: row?.count ?? 0, budget: DAILY_BUDGET[tier] ?? 10 };
}

/** Org-level key first (Settings), then .env fallback. Empty strings count as missing. */
export function samKeyFor(org: { samApiKey: string | null }): string | null {
  return org.samApiKey || process.env.SAM_API_KEY || null;
}

export interface SamSearchParams {
  reservedRequests?: number;
  postedFrom: string; // MM/dd/yyyy — required by the API; max range 1 year
  postedTo: string;
  title?: string;
  ncode?: string; // NAICS
  ccode?: string; // PSC/classification
  typeOfSetAside?: string;
  state?: string; // place of performance
  ptype?: string; // notice type code(s)
  limit?: number;
  offset?: number;
}

export interface SamNotice {
  noticeId: string;
  title: string;
  solicitationNumber?: string;
  fullParentPathName?: string;
  postedDate?: string; // yyyy-mm-dd
  type?: string;
  typeOfSetAside?: string | null;
  typeOfSetAsideDescription?: string | null;
  responseDeadLine?: string | null;
  naicsCode?: string;
  classificationCode?: string;
  active?: string;
  award?: { amount?: string } | null;
  placeOfPerformance?: { state?: { code?: string } } | null;
  description?: string;
  uiLink?: string;
}

export async function searchSam(
  orgId: string,
  apiKey: string,
  tier: string,
  params: SamSearchParams
): Promise<{ notices: SamNotice[]; totalRecords: number }> {
  await consumeBudget(orgId, tier);
  const q = new URLSearchParams({
    api_key: apiKey,
    postedFrom: params.postedFrom,
    postedTo: params.postedTo,
    limit: String(params.limit ?? 100), // pull wide — every request is precious on a personal key
    offset: String(params.offset ?? 0),
  });
  if (params.title) q.set("title", params.title);
  if (params.ncode) q.set("ncode", params.ncode);
  if (params.ccode) q.set("ccode", params.ccode);
  if (params.typeOfSetAside) q.set("typeOfSetAside", params.typeOfSetAside);
  if (params.state) q.set("state", params.state);
  if (params.ptype) q.set("ptype", params.ptype);

  const res = await fetch(`${BASE}?${q}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`SAM.gov ${res.status}`);
  const json = await res.json();
  const notices = (json.opportunitiesData ?? []) as SamNotice[];
  for (const notice of notices) {
    if (!notice.description || !/^https?:\/\//i.test(notice.description)) continue;
    const link = URL.parse(notice.description);
    if (link?.origin !== "https://api.sam.gov" || !link.pathname.endsWith("/noticedesc") ||
        link.searchParams.get("noticeid") !== notice.noticeId || link.username || link.password) continue;
    try {
      await consumeBudget(orgId, tier, params.reservedRequests);
    } catch (error) {
      if (error instanceof SamBudgetExceededError) break;
      throw error;
    }
    link.searchParams.set("api_key", apiKey);
    const detail = await fetch(link, { redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store" })
      .catch(() => null);
    if (!detail?.ok) continue;
    const data = await detail.json().catch(() => null);
    if (typeof data?.description === "string") notice.description = data.description;
  }
  return {
    notices,
    totalRecords: json.totalRecords ?? 0,
  };
}

export function usDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}/${dd}/${d.getFullYear()}`;
}

/** Normalize a SAM notice into the shared opportunity shape (PRD §12). */
export function normalizeSamNotice(n: SamNotice) {
  const awardAmount = n.award?.amount ? Math.round(Number(n.award.amount)) || null : null;
  return {
    source: "samgov" as const,
    sourceId: n.noticeId,
    title: decodeEntities(n.title),
    agency: n.fullParentPathName ?? null,
    noticeType: n.type ?? null,
    postedDate: n.postedDate?.slice(0, 10) ?? null,
    responseDeadline: n.responseDeadLine ? new Date(n.responseDeadLine) : null,
    naicsCode: n.naicsCode ?? null,
    pscCode: n.classificationCode ?? null,
    setAside: n.typeOfSetAsideDescription ?? n.typeOfSetAside ?? null,
    placeOfPerformanceState: n.placeOfPerformance?.state?.code ?? null,
    awardCeiling: awardAmount,
    url: n.uiLink ?? `https://sam.gov/opp/${n.noticeId}/view`,
    description: /^https?:\/\//i.test(n.description ?? "") ? null : n.description ?? null,
    active: n.active !== "No",
    raw: n as unknown,
  };
}
