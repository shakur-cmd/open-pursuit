// Grants.gov search2 client — unauthenticated per API guide (verified 2026-07, PRD §2).
// POST https://api.grants.gov/v1/api/search2

import { decodeEntities } from "./text";

export interface GrantsSearchParams {
  keyword?: string;
  oppStatuses?: string; // forecasted|posted|closed|archived, pipe-separated
  aln?: string;
  agencies?: string;
  rows?: number;
  startRecordNum?: number;
}

export interface GrantHit {
  id: string;
  number: string;
  title: string;
  agencyCode: string;
  agency: string;
  openDate: string; // MM/dd/yyyy
  closeDate: string;
  oppStatus: string;
  alnist?: string[];
}

export async function searchGrants(params: GrantsSearchParams): Promise<{
  hits: GrantHit[];
  hitCount: number;
}> {
  const res = await fetch("https://api.grants.gov/v1/api/search2", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      keyword: params.keyword ?? "",
      oppStatuses: params.oppStatuses ?? "posted",
      aln: params.aln ?? "",
      agencies: params.agencies ?? "",
      rows: params.rows ?? 25,
      startRecordNum: params.startRecordNum ?? 0,
    }),
    // Polite: no documented rate limits, so don't hammer (PRD §2).
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`grants.gov search2 ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const data = json?.data ?? {};
  return {
    hits: (data.oppHits ?? []) as GrantHit[],
    hitCount: data.hitCount ?? 0,
  };
}

function parseUsDate(d?: string): string | null {
  if (!d) return null;
  const m = d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[1]}-${m[2]}`;
}

/** Normalize a grants.gov hit into the shared opportunity shape (PRD §12). */
export function normalizeGrant(hit: GrantHit) {
  return {
    source: "grantsgov" as const,
    sourceId: hit.id ?? hit.number,
    title: decodeEntities(hit.title),
    agency: hit.agency,
    noticeType: "grant",
    postedDate: parseUsDate(hit.openDate),
    responseDeadline: parseUsDate(hit.closeDate)
      ? new Date(`${parseUsDate(hit.closeDate)}T23:59:59Z`)
      : null,
    url: `https://www.grants.gov/search-results-detail/${hit.id}`,
    raw: hit as unknown,
  };
}
