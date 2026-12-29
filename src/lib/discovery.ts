// Automated subcontractor discovery (PRD §7, §14): agentic web search + crawl behind
// provider-adapter interfaces so vendors can be swapped per lane. Default stack:
// Serper.dev (real Google SERPs, organic results only — never its map-derived Places
// data) + Firecrawl (schema-driven extraction). Keys live in app_settings (Settings UI).
// Crawled-data hygiene: every prospect keeps its source URL and retrieval date.

import { getDb, schema } from "@/db";
import { eq } from "drizzle-orm";

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchProvider {
  name: string;
  search(query: string, count: number): Promise<SearchResult[]>;
}

export interface ExtractedProspect {
  name: string | null;
  services: string | null;
  email: string | null;
  phone: string | null;
  state: string | null;
  certifications: string[];
}

export interface FetchProvider {
  name: string;
  /** Extract structured business facts from a page. Null on fetch/extract failure (caller keeps SERP-only prospect). */
  extract(url: string): Promise<ExtractedProspect | null>;
}

async function getSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key));
  return row?.value ?? null;
}

// ——— Serper.dev ———

function serperProvider(apiKey: string): SearchProvider {
  return {
    name: "serper",
    async search(query, count) {
      const res = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: { "X-API-KEY": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ q: query, num: count }),
      });
      if (!res.ok) throw new Error(`Serper ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const json = await res.json();
      // Organic results only (PRD §14): Serper's Places data is map-derived and off-limits for storage.
      return ((json.organic ?? []) as { title?: string; link?: string; snippet?: string }[])
        .filter((r) => r.link && r.title)
        .map((r) => ({ title: r.title!, url: r.link!, snippet: r.snippet ?? "" }));
    },
  };
}

// ——— Firecrawl ———

const PROSPECT_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", description: "The business's name" },
    services: { type: "string", description: "What services the business offers, one sentence" },
    email: { type: "string", description: "Contact email if shown" },
    phone: { type: "string", description: "Contact phone if shown" },
    state: { type: "string", description: "Two-letter US state the business operates from, if shown" },
    certifications: {
      type: "array",
      items: { type: "string" },
      description: "Business certifications mentioned (8(a), HUBZone, WOSB, MBE, licensed, bonded...)",
    },
  },
} as const;

function firecrawlProvider(apiKey: string): FetchProvider {
  return {
    name: "firecrawl",
    async extract(url) {
      const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          url,
          formats: ["json"],
          onlyMainContent: true,
          jsonOptions: { schema: PROSPECT_SCHEMA },
        }),
        signal: AbortSignal.timeout(20000),
      }).catch(() => null);
      if (!res?.ok) return null; // page blocked/unreachable — keep the SERP-only prospect
      const json = await res.json().catch(() => null);
      const d = json?.data?.json;
      if (!d) return null;
      return {
        name: typeof d.name === "string" ? d.name : null,
        services: typeof d.services === "string" ? d.services : null,
        email: typeof d.email === "string" ? d.email : null,
        phone: typeof d.phone === "string" ? d.phone : null,
        state: typeof d.state === "string" ? d.state.toUpperCase().slice(0, 2) : null,
        certifications: Array.isArray(d.certifications) ? d.certifications.filter((c: unknown) => typeof c === "string") : [],
      };
    },
  };
}

// ——— Resolution (Settings-driven; alternates like Exa/Tavily/Jina slot in here later) ———

export async function resolveSearchProvider(): Promise<SearchProvider | null> {
  const key = await getSetting("discovery.serperKey");
  return key ? serperProvider(key) : null;
}

export async function resolveFetchProvider(): Promise<FetchProvider | null> {
  const key = await getSetting("discovery.firecrawlKey");
  return key ? firecrawlProvider(key) : null;
}

// Domains that are never a small business's own site — directories, socials, marketplaces.
const NON_BUSINESS_HOSTS =
  /(\.gov|yelp\.com|facebook\.com|linkedin\.com|instagram\.com|angi\.com|thumbtack\.com|houzz\.com|yellowpages\.com|bbb\.org|indeed\.com|glassdoor\.com|wikipedia\.org|reddit\.com|amazon\.com|homeadvisor\.com|manta\.com|mapquest\.com|nextdoor\.com)$/i;

export function looksLikeBusinessSite(url: string): boolean {
  try {
    return !NON_BUSINESS_HOSTS.test(new URL(url).hostname.replace(/^www\./, ""));
  } catch {
    return false;
  }
}
