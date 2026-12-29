// NYS Contract Reporter: all NY state ads ≥$50k. Public search page, plain GET
// with query params, server-rendered .opp-list-item blocks (verified 2026-08).
// Detail pages/documents need a free account — we link out for those.

import { decodeEntities } from "@/lib/text";
import type { NormalizedOpportunity } from "./types";

const BASE = "https://www.nyscr.ny.gov/Ads/Search";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (grant-assistant daily sync)";
const MAX_PAGES = 3; // 25 items per page

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

function fieldAfter(block: string, label: string): string {
  const m = block.match(new RegExp(`>\\s*${label}\\s*:?\\s*</div>\\s*<div[^>]*>([\\s\\S]*?)</div>`, "i"));
  return m ? stripTags(m[1]) : "";
}

function parseUsDate(s: string): string | null {
  const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

export function parseNyscrPage(html: string): NormalizedOpportunity[] {
  const blocks = html.match(/<div class="opp-list-item[^"]*"[\s\S]*?(?=<div class="opp-list-item|<\/main|<footer)/g) ?? [];
  const out: NormalizedOpportunity[] = [];
  for (const b of blocks) {
    const adId = b.match(/data-ad-id="(\d+)"/)?.[1];
    if (!adId) continue;
    const title =
      b.match(/title="Full Title: ([^"]*)"/)?.[1] ??
      b.match(/text-lg-truncate"[^>]*>\s*([\s\S]*?)<\/div>/)?.[1] ??
      adId;
    const issue = parseUsDate(fieldAfter(b, "Issue date"));
    const due = parseUsDate(fieldAfter(b, "Due date"));
    const agency = fieldAfter(b, "Agency");
    out.push({
      source: "nyscr",
      sourceId: adId,
      title: decodeEntities(stripTags(title)),
      agency: agency ? `NY — ${agency}` : "New York State",
      noticeType: fieldAfter(b, "Ad type") || "solicitation",
      postedDate: issue,
      responseDeadline: due ? new Date(`${due}T23:59:59-04:00`) : null,
      placeOfPerformanceState: "NY",
      description: [fieldAfter(b, "Division"), fieldAfter(b, "Location"), fieldAfter(b, "Note")].filter(Boolean).join(" | ") || null,
      url: `https://www.nyscr.ny.gov/Ads/Detail?AdId=${adId}`,
      raw: { adId, agency, issue, due },
    });
  }
  return out;
}

export async function searchNyscr(params: { keyword?: string }): Promise<NormalizedOpportunity[]> {
  const all: NormalizedOpportunity[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    // Keyword param is applied client-side on the site, so we filter locally below.
    const q = new URLSearchParams({ DateFilter: "All", Sort: "-DateIssued", Top: "25", Skip: String(page * 25) });
    const res = await fetch(`${BASE}?${q}`, { headers: { "User-Agent": UA }, cache: "no-store" });
    if (!res.ok) throw new Error(`NYSCR ${res.status}`);
    const batch = parseNyscrPage(await res.text());
    if (!batch.length) break;
    all.push(...batch);
    if (batch.length < 25) break;
  }
  const kw = params.keyword?.trim().toLowerCase();
  return kw ? all.filter((o) => `${o.title} ${o.description ?? ""}`.toLowerCase().includes(kw)) : all;
}
