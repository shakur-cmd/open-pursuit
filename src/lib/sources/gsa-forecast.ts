// GSA Acquisition Gateway Forecast Tool: nationwide pre-solicitation forecast
// of upcoming federal contracting opportunities. The page is JS-rendered, but
// its data comes from a plain JSON API (found by intercepting the table's XHR,
// verified 2026-08): GET ag-dashboard.acquisitiongateway.gov/api/v3.0/resources/forecast
// — no auth. Params: `page` (0-indexed, 25 rows/page), `search` (keyword,
// filters server-side). Forecast records are plans, not live solicitations:
// noticeType "forecast", no posted date or response deadline.

import { decodeEntities } from "@/lib/text";
import type { NormalizedOpportunity } from "./types";

const API = "https://ag-dashboard.acquisitiongateway.gov/api/v3.0/resources/forecast";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (grant-assistant daily sync)";
const MAX_PAGES = 4; // 25/page — 100 newest rows per run, polite daily cadence

interface ForecastRender {
  nid: string;
  title: string;
  body?: string;
  field_result_id?: string; // funding department/agency
  field_funding_organization?: string;
  field_place_of_performance?: string; // HTML address block
  field_source_listing_id?: string; // e.g. "AG47913_1786034546" (suffix churns)
  field_contract_type?: string;
  field_estimated_award_fy?: string;
  field_estimated_contract_v_max?: string; // e.g. "$500K - $999K"
  field_naics_code?: string; // HTML taxonomy block
  field_acquisition_strategy?: string;
  field_period_of_performance?: string;
}

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

/** "$500K", "$1.5M", "$2B" → number of dollars. */
function parseMoney(s: string): number | null {
  const m = s.match(/\$\s*([\d.,]+)\s*([KMB])?/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (Number.isNaN(n)) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[m[2]?.toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(n * mult);
}

function normalizeForecast(r: ForecastRender): NormalizedOpportunity {
  // field_source_listing_id's timestamp suffix changes on edits — keep the
  // stable "AG<nid>" prefix so re-syncs dedupe correctly.
  const listingId = r.field_source_listing_id?.split("_")[0] || `AG${r.nid}`;
  const state = r.field_place_of_performance?.match(/administrative-area">([A-Z]{2})</)?.[1] ?? null;
  const naics = r.field_naics_code ? (stripTags(r.field_naics_code).match(/\b(\d{6})\b/)?.[1] ?? null) : null;
  const value = r.field_estimated_contract_v_max ?? "";
  const [floorPart, ceilPart] = value.split("-");
  const fyQtr = [r.field_estimated_award_fy && `Est. award FY ${stripTags(r.field_estimated_award_fy)}`, value && `Est. value ${value}`]
    .filter(Boolean)
    .join(" | ");
  return {
    source: "gsa_forecast",
    sourceId: listingId,
    title: decodeEntities(r.title),
    agency: [r.field_result_id, r.field_funding_organization].filter(Boolean).join(" — ") || null,
    noticeType: "forecast",
    postedDate: null,
    responseDeadline: null,
    naicsCode: naics,
    setAside: r.field_acquisition_strategy && r.field_acquisition_strategy !== "To Be Determined" ? r.field_acquisition_strategy : null,
    description: [stripTags(r.body ?? ""), fyQtr].filter(Boolean).join(" | ") || null,
    url: `https://acquisitiongateway.gov/forecast/${r.nid}`,
    placeOfPerformanceState: state,
    awardCeiling: ceilPart ? parseMoney(ceilPart) : parseMoney(value),
    awardFloor: floorPart && ceilPart ? parseMoney(floorPart) : null,
    raw: r,
  };
}

export async function searchGsaForecast(params: { keyword?: string; state?: string }): Promise<NormalizedOpportunity[]> {
  const kw = params.keyword?.trim();
  const all: NormalizedOpportunity[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ page: String(page) });
    if (kw) q.set("search", kw); // server-side keyword filter
    const res = await fetch(`${API}?${q}`, { headers: { "User-Agent": UA }, cache: "no-store" });
    if (!res.ok) throw new Error(`GSA Forecast ${res.status}`);
    const data = (await res.json()) as { listing?: { data?: { render: ForecastRender }[] } };
    const batch = (data.listing?.data ?? []).map((d) => normalizeForecast(d.render));
    if (!batch.length) break;
    all.push(...batch);
    if (batch.length < 25) break;
  }
  const st = params.state?.trim().toUpperCase();
  return st ? all.filter((o) => o.placeOfPerformanceState === st) : all;
}
