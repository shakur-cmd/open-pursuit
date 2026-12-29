// Wisconsin VendorNet: Telerik ASP.NET bid list at vendornet.wi.gov/Bids.aspx.
// The grid is empty on first GET — the page's pageLoad() fires a RadAjaxManager
// ajaxRequest("InitialPageLoad") partial postback that returns the grid HTML.
// We replicate that with plain fetch (verified 2026-08): GET for cookies +
// VIEWSTATE, then an __ASYNCPOST with __EVENTTARGET=ctl00$RadAjaxManager1.
// First page only (25 newest by available date) — polite daily cadence;
// deeper paging would need chained Telerik postbacks.

import { decodeEntities } from "@/lib/text";
import type { NormalizedOpportunity } from "./types";

const URL = "https://vendornet.wi.gov/Bids.aspx";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (grant-assistant daily sync)";

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

function hidden(html: string, name: string): string {
  return html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`))?.[1] ?? "";
}

function parseDateTime(s: string): Date | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM))?/i);
  if (!m) return null;
  let h = m[4] ? Number(m[4]) : 23;
  if (m[7]?.toUpperCase() === "PM" && h < 12) h += 12;
  if (m[7]?.toUpperCase() === "AM" && h === 12) h = 0;
  // Wisconsin local time, stored best-effort as CT
  return new Date(`${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}T${String(h).padStart(2, "0")}:${m[5] ?? "59"}:${m[6] ?? "59"}-05:00`);
}

function toIsoDate(s: string): string | null {
  const m = s.trim().match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

// Columns: Solicitation Reference # (link → Bid.aspx?Id=<guid>), Title, Agency,
// Available Date, Due Date, Available in eSupplier.
export function parseVendornetGrid(html: string): NormalizedOpportunity[] {
  const rows = html.match(/<tr class="rg(?:Row|AltRow)"[\s\S]*?<\/tr>/g) ?? [];
  const out: NormalizedOpportunity[] = [];
  for (const row of rows) {
    const link = row.match(/<a[^>]*href="(Bid\.aspx\?Id=([^"&]+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const tds = (row.match(/<td[\s\S]*?<\/td>/g) ?? []).map(stripTags);
    const refNo = stripTags(link[3]);
    // Some rows carry an all-zero GUID and identify the bid via ?name=<n> —
    // fall back to the ref # so sourceIds stay unique.
    const guid = /^0+(-0+)*$/.test(link[2]) ? null : link[2];
    out.push({
      source: "vendornet",
      sourceId: guid ?? `ref-${refNo}`,
      title: tds[1] || refNo,
      agency: tds[2] ? `WI — ${tds[2]}` : "State of Wisconsin",
      noticeType: "solicitation",
      postedDate: toIsoDate(tds[3] ?? ""),
      responseDeadline: parseDateTime(tds[4] ?? ""),
      placeOfPerformanceState: "WI",
      url: `https://vendornet.wi.gov/${decodeEntities(link[1])}`,
      raw: { refNo, id: link[2], title: tds[1], agency: tds[2], available: tds[3], due: tds[4] },
    });
  }
  return out;
}

export async function searchVendornet(params: { keyword?: string; state?: string }): Promise<NormalizedOpportunity[]> {
  const first = await fetch(URL, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (!first.ok) throw new Error(`VendorNet ${first.status}`);
  const cookies = (first.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const html = await first.text();

  const form = new URLSearchParams({
    "ctl00$ScriptManager1": "ctl00$RadAjaxManager1SU|ctl00$RadAjaxManager1",
    __EVENTTARGET: "ctl00$RadAjaxManager1",
    __EVENTARGUMENT: "InitialPageLoad",
    __VIEWSTATE: hidden(html, "__VIEWSTATE"),
    __VIEWSTATEGENERATOR: hidden(html, "__VIEWSTATEGENERATOR"),
    __ASYNCPOST: "true",
  });
  const res = await fetch(URL, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-MicrosoftAjax": "Delta=true",
      "X-Requested-With": "XMLHttpRequest",
      Cookie: cookies,
    },
    body: form.toString(),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`VendorNet InitialPageLoad ${res.status}`);
  const all = parseVendornetGrid(await res.text());
  const kw = params.keyword?.trim().toLowerCase();
  return kw ? all.filter((o) => `${o.title} ${o.agency ?? ""}`.toLowerCase().includes(kw)) : all;
}
