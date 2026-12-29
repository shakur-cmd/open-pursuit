import { expect, test } from "bun:test";
import { searchComparableAwards } from "../src/lib/usaspending";

test("empty top-tier search broadens once and links to the generated ID without mistaking outlays for value", async () => {
  const original = globalThis.fetch;
  const filters = [];
  globalThis.fetch = async (_, options) => {
    filters.push(JSON.parse(options.body).filters);
    return Response.json({ results: filters.length === 1 ? [] : [{
      "Award ID": "PIID", generated_internal_id: "CONT_AWD_123", "Total Outlays": 23,
    }] });
  };
  try {
    const results = await searchComparableAwards({ agency: "Department.Office", naicsCode: "123456" });
    expect(filters[0].agencies[0].name).toBe("Department");
    expect(filters).toHaveLength(2);
    expect(filters[1].agencies).toBeUndefined();
    expect(results[0].sourceUrl).toBe("https://www.usaspending.gov/award/CONT_AWD_123");
    expect(results[0].potentialAmount).toBeNull();
  } finally { globalThis.fetch = original; }
});
