// Registry of opportunity sources. sync-core dispatches saved searches here;
// adding a portal means writing an adapter and appending one entry.

import { searchGrants, normalizeGrant } from "@/lib/grantsgov";
import { searchSam, normalizeSamNotice, usDate, samKeyFor } from "@/lib/samgov";
import { searchSubnet } from "./subnet";
import { searchPaEmarketplace } from "./pa-emarketplace";
import { searchNyscr } from "./nyscr";
import { searchGsaForecast } from "./gsa-forecast";
import { searchEva } from "./eva";
import { searchVendornet } from "./vendornet";
import { searchEmma } from "./emma";
import type { OpportunitySource } from "./types";

export type { NormalizedOpportunity, OpportunitySource } from "./types";

export const SOURCES: Record<string, OpportunitySource> = {
  grantsgov: {
    id: "grantsgov",
    label: "Grants.gov (federal grants)",
    async search(_org, params) {
      const { hits } = await searchGrants({ keyword: params.keyword ?? "", rows: 50 });
      return hits.map(normalizeGrant);
    },
  },
  samgov: {
    id: "samgov",
    label: "SAM.gov (federal contracts)",
    requiresSamKey: true,
    async search(org, params) {
      const key = samKeyFor(org);
      if (!key) throw new Error("No SAM.gov API key — add it in Settings or set SAM_API_KEY in .env");
      const { notices } = await searchSam(org.id, key, org.samApiTier, {
        postedFrom: usDate(new Date(Date.now() - 30 * 86_400_000)),
        postedTo: usDate(new Date()),
        title: params.keyword,
        ncode: params.ncode,
        state: params.state,
        limit: 100,
      });
      return notices.map(normalizeSamNotice);
    },
  },
  subnet: {
    id: "subnet",
    label: "SBA SUBNet (subcontracting)",
    async search(_org, params) {
      return searchSubnet({ keyword: params.keyword, state: params.state });
    },
  },
  nyscr: {
    id: "nyscr",
    label: "NYS Contract Reporter (New York)",
    async search(_org, params) {
      return searchNyscr({ keyword: params.keyword });
    },
  },
  pa_emarketplace: {
    id: "pa_emarketplace",
    label: "PA eMarketplace (Pennsylvania)",
    async search(_org, params) {
      return searchPaEmarketplace({ keyword: params.keyword });
    },
  },
  gsa_forecast: {
    id: "gsa_forecast",
    label: "GSA Forecast (federal, pre-solicitation)",
    async search(_org, params) {
      return searchGsaForecast({ keyword: params.keyword, state: params.state });
    },
  },
  eva: {
    id: "eva",
    label: "Virginia eVA",
    async search(_org, params) {
      return searchEva({ keyword: params.keyword, agency: params.agency });
    },
  },
  vendornet: {
    id: "vendornet",
    label: "Wisconsin VendorNet",
    async search(_org, params) {
      return searchVendornet({ keyword: params.keyword });
    },
  },
  emma: {
    id: "emma",
    label: "Maryland eMMA",
    async search(_org, params) {
      return searchEmma({ keyword: params.keyword });
    },
  },
};
