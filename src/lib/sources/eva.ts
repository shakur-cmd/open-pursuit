// Virginia eVA VBO (Virginia Business Opportunities): the public
// AllOpportunities.jsp is a React SPA behind AWS WAF — plain fetch to its Solr
// proxy (solrconnect.jsp) gets a 202 challenge, so we use Playwright: load the
// page (which acquires the WAF token), wait for the app's own solrconnect.jsp
// call, then re-issue that exact query from the page context with
// rows=100 + fq=status:"Open" (verified 2026-08). Docs are clean Solr JSON.

import { chromium } from "playwright";
import type { NormalizedOpportunity } from "./types";

const PAGE_URL = "https://mvendor.cgieva.com/Vendor/public/AllOpportunities.jsp";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

interface EvaDoc {
  id: string; // e.g. "IV125864"
  app?: string; // "IV" | "VBO" | "ADV" | "QQ"
  externalid?: string;
  internalid?: string;
  version?: string;
  doccd?: string;
  docdeptcd?: string;
  shortdesc?: string;
  longdesc?: string;
  agencyname?: string;
  doccddesc?: string; // "Invitation for Bids (IFB)"
  category?: string;
  status?: string;
  pubdate?: string; // ISO
  closedate?: string; // ISO
  workloc?: string;
  buyername?: string;
}

// Detail-URL builder mirrors getSoDetailUrl in the site's AllOpportunitiesapp.js.
function detailUrl(d: EvaDoc): string {
  const base = "https://mvendor.cgieva.com/Vendor/public";
  if (d.app === "IV" && d.internalid)
    return `${base}/IVDetails.jsp?PageTitle=SO%20Details&rfp_id_lot=${encodeURIComponent(d.internalid)}&rfp_id_round=${encodeURIComponent(d.version ?? "0")}`;
  if ((d.app === "VBO" || d.app === "ADV") && d.externalid) {
    const jsp = d.app === "VBO" ? "VBODetails.jsp" : "ADVSODetails.jsp";
    return `${base}/${jsp}?PageTitle=SO%20Details&DOC_CD=${encodeURIComponent(d.doccd ?? "")}&DEPT_CD=${encodeURIComponent(d.docdeptcd ?? "")}&BID_INTRNL_NO=${encodeURIComponent(d.internalid ?? "")}&BID_NO=${encodeURIComponent(d.externalid)}&BID_VERS_NO=${encodeURIComponent(d.version ?? "1")}`;
  }
  return PAGE_URL;
}

export function normalizeEvaDoc(d: EvaDoc): NormalizedOpportunity {
  return {
    source: "eva",
    sourceId: d.id,
    title: d.shortdesc || d.id,
    agency: d.agencyname ? `VA — ${d.agencyname}` : "Commonwealth of Virginia",
    noticeType: d.doccddesc || d.doccd || null,
    postedDate: d.pubdate?.slice(0, 10) ?? null,
    responseDeadline: d.closedate ? new Date(d.closedate) : null,
    placeOfPerformanceState: "VA",
    description: [d.longdesc, d.category, d.workloc && `Location: ${d.workloc}`].filter(Boolean).join(" | ") || null,
    url: detailUrl(d),
    active: d.status ? d.status === "Open" : true,
    raw: d,
  };
}

export async function searchEva(params: { keyword?: string; state?: string; agency?: string }): Promise<NormalizedOpportunity[]> {
  const browser = await chromium.launch({ headless: true });
  let docs: EvaDoc[];
  try {
    const ctx = await browser.newContext({ userAgent: UA });
    const page = await ctx.newPage();
    const solrResponse = page.waitForResponse((r) => r.url().includes("solrconnect.jsp"), { timeout: 60_000 });
    await page.goto(PAGE_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
    const first = await solrResponse; // app's own query — WAF token is now set
    // Reuse the app's full query string (the JSP needs its facet params),
    // bumped to 100 rows and restricted to open solicitations.
    const url = first.url().replace(/rows=\d+/, "rows=100") + `&fq=${encodeURIComponent('status:"Open"')}`;
    const body = await page.evaluate(async (u: string) => (await fetch(u)).text(), url);
    const json = JSON.parse(body) as { response?: { docs?: EvaDoc[] } };
    docs = json.response?.docs ?? [];
  } finally {
    await browser.close();
  }
  let all = docs.map(normalizeEvaDoc);
  // Buyer-entity filter, e.g. "Community College" to watch VCCS SSC + System Office postings.
  const ag = params.agency?.trim().toLowerCase();
  if (ag) all = all.filter((o) => (o.agency ?? "").toLowerCase().includes(ag));
  const kw = params.keyword?.trim().toLowerCase();
  return kw ? all.filter((o) => `${o.title} ${o.description ?? ""}`.toLowerCase().includes(kw)) : all;
}
