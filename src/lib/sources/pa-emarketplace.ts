// Pennsylvania eMarketplace: public ASP.NET search (verified 2026-08, no login).
// Flow: GET Search.aspx for session cookies + VIEWSTATE, POST the search form,
// parse the grdResults grid. Columns (in order): Solicitation #, Bid Type,
// Title, Description, Agency, County, Amended, Start, End, Bid Opening, Status, Contact.

import { decodeEntities } from "@/lib/text";
import type { NormalizedOpportunity } from "./types";

const URL = "https://www.emarketplace.state.pa.us/Search.aspx";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (grant-assistant daily sync)";

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

function hidden(html: string, name: string): string {
  return html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`))?.[1] ?? "";
}

function parseDateTime(s: string): Date | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM))?/i);
  if (!m) return null;
  let h = m[4] ? Number(m[4]) : 23;
  if (m[7]?.toUpperCase() === "PM" && h < 12) h += 12;
  if (m[7]?.toUpperCase() === "AM" && h === 12) h = 0;
  // PA local time; stored best-effort as ET
  return new Date(`${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}T${String(h).padStart(2, "0")}:${m[5] ?? "59"}:${m[6] ?? "59"}-04:00`);
}

function toIsoDate(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

export function parsePaResults(html: string): NormalizedOpportunity[] {
  const grid = html.match(/id="ctl00_MainBody_grdResults"[\s\S]*?<\/table>/)?.[0] ?? "";
  const rows = grid.match(/<tr class="Grid(?:Item|AltItem)">[\s\S]*?<\/tr>/g) ?? [];
  const out: NormalizedOpportunity[] = [];
  for (const row of rows) {
    const tds = row.match(/<td[\s\S]*?<\/td>/g) ?? [];
    if (tds.length < 9) continue;
    const cellText = tds.map(stripTags);
    const c = (i: number) => cellText[i] ?? "";
    const sid = c(0);
    if (!sid) continue;
    // Full (untruncated) title lives in the span's title attribute.
    const fullTitle = row.match(/lblTitle"[^>]*title="([^"]*)"/)?.[1] ?? "";
    const desc = c(3) || null;
    out.push({
      source: "pa_emarketplace",
      sourceId: sid,
      title: fullTitle ? decodeEntities(fullTitle) : c(2) || sid,
      agency: c(4) ? `PA — ${c(4)}` : "Commonwealth of Pennsylvania",
      noticeType: c(1) || null,
      postedDate: toIsoDate(c(7)),
      responseDeadline: parseDateTime(c(8)),
      placeOfPerformanceState: "PA",
      description: desc,
      url: `https://www.emarketplace.state.pa.us/Solicitations.aspx?SID=${encodeURIComponent(sid)}`,
      raw: { sid, type: c(1), agency: c(4), county: c(5), start: c(7), end: c(8), status: c(10) },
    });
  }
  return out;
}

export async function searchPaEmarketplace(params: { keyword?: string }): Promise<NormalizedOpportunity[]> {
  const first = await fetch(URL, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (!first.ok) throw new Error(`PA eMarketplace ${first.status}`);
  const cookies = (first.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const html = await first.text();

  const form = new URLSearchParams({
    __VIEWSTATE: hidden(html, "__VIEWSTATE"),
    __VIEWSTATEGENERATOR: hidden(html, "__VIEWSTATEGENERATOR"),
    __VIEWSTATEENCRYPTED: hidden(html, "__VIEWSTATEENCRYPTED"),
    __EVENTVALIDATION: hidden(html, "__EVENTVALIDATION"),
    "ctl00$MainBody$txtBidNo": "",
    "ctl00$MainBody$ddlAgency": "0",
    // Title filter is capped at 25 chars server-side.
    "ctl00$MainBody$txtBidTitle": (params.keyword ?? "").slice(0, 25),
    "ctl00$MainBody$ddlCounty": "0",
    "ctl00$MainBody$ddlTypes": "",
    "ctl00$MainBody$rdolAdTypes": "11", // All
    "ctl00$MainBody$txtbOpenDate": "",
    "ctl00$MainBody$txtDatePre": "",
    "ctl00$MainBody$rdoArch": "0", // current, not archived
    "ctl00$MainBody$ddlRows": "50",
    "ctl00$MainBody$btnSearch": "Search",
    "ctl00$MainBody$hdnFromPage": "",
  });
  const res = await fetch(URL, {
    method: "POST",
    headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies },
    body: form.toString(),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`PA eMarketplace search ${res.status}`);
  return parsePaResults(await res.text());
}
