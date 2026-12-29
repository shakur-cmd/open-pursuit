// SBA SUBNet: subcontracting opportunities posted by primes. Public
// server-rendered Drupal table (verified 2026-08) — no API, so we parse the
// listing politely: a few pages once a day.
// https://legacy.sba.gov/federal-contracting/contracting-guide/prime-subcontracting/subcontracting-opportunities

import { decodeEntities } from "@/lib/text";
import type { NormalizedOpportunity } from "./types";

const LISTING = "https://legacy.sba.gov/federal-contracting/contracting-guide/prime-subcontracting/subcontracting-opportunities";
const MAX_PAGES = 5;

const STATE_CODES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO",
  connecticut: "CT", delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY",
  louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH",
  "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND",
  ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "puerto rico": "PR", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

function parseUsDate(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

function cell(row: string, marker: string): string {
  const m = row.match(new RegExp(`<td[^>]*${marker}[^>]*>([\\s\\S]*?)</td>`));
  return m ? m[1] : "";
}

export function parseSubnetPage(html: string): NormalizedOpportunity[] {
  const body = html.match(/<tbody[\s\S]*?<\/tbody>/)?.[0] ?? "";
  const rows = body.match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  const out: NormalizedOpportunity[] = [];
  for (const row of rows) {
    const link = row.match(/<a href="(\/opportunity\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const slug = link[1];
    const prime = row.match(/subnet_business_name">([\s\S]*?)<\/span>/)?.[1] ?? "";
    const desc = row.match(/<p>([\s\S]*?)<\/p>/)?.[1] ?? "";
    const closing = parseUsDate(stripTags(cell(row, "closing-timestamp")));
    const start = parseUsDate(stripTags(cell(row, "start-date")));
    const stateName = stripTags(cell(row, "place-performance")).toLowerCase();
    const naics = stripTags(cell(row, "subnet-naics")).match(/^(\d{4,6})/)?.[1] ?? null;
    out.push({
      source: "subnet",
      sourceId: slug.replace("/opportunity/", ""),
      title: stripTags(link[2]),
      agency: prime ? `Prime: ${stripTags(prime)}` : null,
      noticeType: "subcontract",
      postedDate: start,
      responseDeadline: closing ? new Date(`${closing}T23:59:59Z`) : null,
      naicsCode: naics,
      placeOfPerformanceState: STATE_CODES[stateName] ?? null,
      description: stripTags(desc) || null,
      url: `https://legacy.sba.gov${slug}`,
      raw: { slug, prime: stripTags(prime), closing, start, state: stateName, naics, description: stripTags(desc) },
    });
  }
  return out;
}

export async function searchSubnet(params: { keyword?: string; state?: string }): Promise<NormalizedOpportunity[]> {
  const all: NormalizedOpportunity[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(`${LISTING}?page=${page}`, {
      headers: { "User-Agent": "Mozilla/5.0 (grant-assistant; polite daily sync)" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`SUBNet ${res.status}`);
    const batch = parseSubnetPage(await res.text());
    if (!batch.length) break;
    all.push(...batch);
    if (batch.length < 10) break; // last page
  }
  const kw = params.keyword?.trim().toLowerCase();
  const st = params.state?.trim().toUpperCase();
  return all.filter((o) => {
    if (st && o.placeOfPerformanceState !== st) return false;
    if (kw && !`${o.title} ${o.description ?? ""}`.toLowerCase().includes(kw)) return false;
    return true;
  });
}
