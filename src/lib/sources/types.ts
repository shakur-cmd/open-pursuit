// Opportunity-source abstraction: every portal adapter returns the same
// normalized shape (PRD §12) and plugs into the registry in sources/index.ts.
// Adding a portal = one adapter file + one registry entry; sync-core,
// saved searches, and upsert need no changes.

import type { Organization } from "@/db/schema";

export interface NormalizedOpportunity {
  source: string;
  sourceId: string;
  title: string;
  agency?: string | null;
  noticeType?: string | null;
  postedDate?: string | null; // yyyy-mm-dd
  responseDeadline?: Date | null;
  naicsCode?: string | null;
  pscCode?: string | null;
  setAside?: string | null;
  description?: string | null;
  url?: string | null;
  placeOfPerformanceState?: string | null; // two-letter
  awardCeiling?: number | null;
  awardFloor?: number | null;
  active?: boolean;
  raw?: unknown;
}

export interface OpportunitySource {
  id: string; // matches opportunities.source / saved_searches.source
  label: string;
  /** Needs samKeyFor(org), from org.samApiKey or SAM_API_KEY (budget-limited SAM.gov calls). */
  requiresSamKey?: boolean;
  /** Run one saved search's params against the portal. */
  search(org: Organization, params: Record<string, string>, reservedRequests?: number): Promise<NormalizedOpportunity[]>;
}
