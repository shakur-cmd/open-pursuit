import { desc, eq } from "drizzle-orm";
import { Card, SectionTitle } from "@/components/ui";
import { getWorkspace } from "@/lib/workspace";
import { refreshAwardIntelligence } from "@/lib/deal-actions";

export const dynamic = "force-dynamic";

export default async function IntelligencePage({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, opp, db } = await getWorkspace(pursuitId);
  const rows = await db.select().from((await import("@/db")).schema.awardComparables).where(eq((await import("@/db")).schema.awardComparables.opportunityId, opp.id)).orderBy(desc((await import("@/db")).schema.awardComparables.obligatedAmount));
  const values = rows.map((r) => r.obligatedAmount).filter((n) => n > 0).sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[mid] : values.length ? (values[mid - 1] + values[mid]) / 2 : 0;
  const recipients = new Set(rows.map((r) => r.recipientName).filter(Boolean)).size;
  return <div className="space-y-4">
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><SectionTitle>USAspending award intelligence</SectionTitle><p className="text-sm text-black/60">Comparable federal awards for NAICS {opp.naicsCode ?? "—"} / PSC {opp.pscCode ?? "—"}. Use them to investigate incumbents and price ranges—not as a bid-price ceiling.</p></div>
        <form action={refreshAwardIntelligence.bind(null, pursuit.id)}><button disabled={!opp.naicsCode && !opp.pscCode} className="rounded bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-40">Refresh comparables</button></form>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Metric label="Comparable awards" value={String(rows.length)} />
        <Metric label="Distinct recipients" value={String(recipients)} />
        <Metric label="Median obligated" value={median ? `$${median.toLocaleString()}` : "—"} />
      </div>
    </Card>
    {rows.length === 0 ? <Card><p className="text-sm text-black/60">No comparable awards saved yet. Refresh after the opportunity has a NAICS or PSC code.</p></Card> :
      <div className="overflow-x-auto rounded-lg border border-black/10 bg-white"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs uppercase text-black/50"><th className="p-2">Award / recipient</th><th className="p-2">Period</th><th className="p-2 text-right">Obligated</th><th className="p-2">Description</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id} className="border-b border-black/5 align-top"><td className="p-2"><a href={r.sourceUrl ?? "#"} target="_blank" rel="noreferrer" className="font-medium text-accent underline">{r.sourceAwardId}</a><div className="text-xs text-black/60">{r.recipientName ?? "unknown recipient"}</div></td><td className="p-2 text-xs">{r.startDate ?? "—"}<br />{r.endDate ?? "—"}</td><td className="p-2 text-right font-medium">${r.obligatedAmount.toLocaleString()}</td><td className="max-w-md p-2 text-xs text-black/70">{r.description ?? "—"}</td></tr>)}</tbody></table></div>}
    <Card><SectionTitle>Interpretation guardrails</SectionTitle><ul className="space-y-1 text-sm text-black/60"><li>• Confirm whether totals include options, modifications, or multiple line items.</li><li>• Compare scope, quantity, location, wage determinations, and period of performance.</li><li>• The interested-vendor list is self-selected interest—not a bidder count.</li><li>• The solicitation’s stated evaluation method controls; lowest price does not always win.</li></ul></Card>
  </div>;
}
function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded bg-black/[.03] p-3"><div className="text-xs uppercase text-black/45">{label}</div><div className="mt-1 text-xl font-semibold">{value}</div></div>; }
