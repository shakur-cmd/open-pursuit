// USAspending capture intelligence. Public endpoints require no API key. Results are
// evidence, not a recommended bid price: totals may include options/modifications.

const BASE = "https://api.usaspending.gov/api/v2";

export interface SpendingComparable {
  awardId: string;
  recipientName: string | null;
  agency: string | null;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  obligatedAmount: number;
  potentialAmount: number | null;
  naicsCode: string | null;
  pscCode: string | null;
  sourceUrl: string;
  raw: unknown;
}

function dateYearsAgo(years: number) {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

export async function searchComparableAwards(input: {
  naicsCode?: string | null;
  pscCode?: string | null;
  agency?: string | null;
  limit?: number;
}): Promise<SpendingComparable[]> {
  if (!input.naicsCode && !input.pscCode) return [];
  const filters: Record<string, unknown> = {
    time_period: [{ start_date: dateYearsAgo(5), end_date: new Date().toISOString().slice(0, 10) }],
    award_type_codes: ["A", "B", "C", "D"],
  };
  if (input.naicsCode) filters.naics_codes = [input.naicsCode];
  if (input.pscCode) filters.psc_codes = [input.pscCode];
  // Agency names from SAM often contain a hierarchy; only use the leaf when it is useful.
  const agency = input.agency?.split(".").pop()?.trim();
  if (agency && agency.length > 3 && agency.length < 100) filters.agencies = [{ type: "awarding", tier: "toptier", name: agency }];

  const fields = [
    "Award ID", "Recipient Name", "Award Amount", "Total Outlays", "Description",
    "Start Date", "End Date", "Awarding Agency", "NAICS Code", "PSC Code",
  ];
  const request = { filters, fields, page: 1, limit: Math.min(input.limit ?? 20, 50), subawards: false };
  let res = await fetch(`${BASE}/search/spending_by_award/`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request), cache: "no-store",
  });
  // Agency naming differs between SAM and USAspending. Retry without it rather than
  // turning a harmless vocabulary mismatch into an empty intelligence panel.
  if (!res.ok && filters.agencies) {
    delete filters.agencies;
    res = await fetch(`${BASE}/search/spending_by_award/`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...request, filters }), cache: "no-store",
    });
  }
  if (!res.ok) throw new Error(`USAspending ${res.status}: ${(await res.text()).slice(0, 500)}`);
  const json = await res.json() as { results?: Array<Record<string, unknown>> };
  return (json.results ?? []).map((r) => {
    const awardId = String(r["Award ID"] ?? r.generated_unique_award_id ?? "");
    return {
      awardId,
      recipientName: r["Recipient Name"] ? String(r["Recipient Name"]) : null,
      agency: r["Awarding Agency"] ? String(r["Awarding Agency"]) : null,
      description: r.Description ? String(r.Description) : null,
      startDate: r["Start Date"] ? String(r["Start Date"]).slice(0, 10) : null,
      endDate: r["End Date"] ? String(r["End Date"]).slice(0, 10) : null,
      obligatedAmount: Math.round(Number(r["Award Amount"] ?? 0)) || 0,
      potentialAmount: r["Total Outlays"] == null ? null : Math.round(Number(r["Total Outlays"])) || null,
      naicsCode: r["NAICS Code"] ? String(r["NAICS Code"]) : input.naicsCode ?? null,
      pscCode: r["PSC Code"] ? String(r["PSC Code"]) : input.pscCode ?? null,
      sourceUrl: `https://www.usaspending.gov/award/${encodeURIComponent(awardId)}`,
      raw: r,
    };
  }).filter((r) => r.awardId);
}
