import Link from "next/link";
import type { Opportunity } from "@/db/schema";
import { RECOMMENDATION_LABELS } from "@/lib/scoring";

export function Card({ children, className = "", id }: { children: React.ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`rounded-lg border border-black/10 bg-white p-4 ${className}`}>
      {children}
    </div>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-black/50">{children}</h2>;
}

const REC_STYLES: Record<string, string> = {
  prime: "bg-accent-soft text-accent",
  prime_with_subs: "bg-accent-soft text-accent",
  partner: "bg-blue-50 text-blue-800",
  watch: "bg-warn-soft text-warn",
  no_bid: "bg-red-50 text-danger",
};

export function RecBadge({ rec }: { rec: string | null }) {
  if (!rec) return null;
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${REC_STYLES[rec] ?? "bg-black/5"}`}>
      {RECOMMENDATION_LABELS[rec] ?? rec}
    </span>
  );
}

export function ScorePill({ score, future }: { score: number | null; future?: number | null }) {
  if (score == null) return <span className="text-xs text-black/40">unscored</span>;
  return (
    <span className="inline-flex items-baseline gap-1 rounded bg-black/5 px-2 py-0.5 text-xs">
      <span className="font-semibold">{score}</span>
      <span className="text-black/40">/100</span>
      {future != null && future !== score && <span className="text-black/40">→ {future} ready</span>}
    </span>
  );
}

export function daysLeft(deadline: Date | null): string {
  if (!deadline) return "no deadline";
  const d = Math.floor((deadline.getTime() - Date.now()) / 86_400_000);
  if (d < 0) return "closed";
  if (d === 0) return "due today";
  return `${d}d left`;
}

export function MatchCard({ opp }: { opp: Opportunity }) {
  const breakdown = opp.scoreBreakdown as { reasons?: string[] } | null;
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <Link href={`/opportunities/${opp.id}`} className="font-medium hover:underline">
          {opp.title}
        </Link>
        <RecBadge rec={opp.recommendation} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-black/60">
        <span className="rounded bg-black/5 px-1.5 py-0.5">{opp.source === "samgov" ? "SAM.gov" : opp.source === "grantsgov" ? "Grants.gov" : "Manual"}</span>
        {opp.agency && <span>{opp.agency.split(".").pop()}</span>}
        {opp.setAside && <span>{opp.setAside}</span>}
        {opp.naicsCode && <span>NAICS {opp.naicsCode}</span>}
        <span className={opp.responseDeadline && opp.responseDeadline.getTime() - Date.now() < 7 * 86_400_000 ? "font-medium text-danger" : ""}>
          {daysLeft(opp.responseDeadline)}
        </span>
        {opp.awardCeiling != null && <span>~${opp.awardCeiling.toLocaleString()}</span>}
        <ScorePill score={opp.fitScore} future={opp.futureFitScore} />
      </div>
      {breakdown?.reasons && breakdown.reasons.length > 0 && (
        <ul className="text-xs text-black/60">
          {breakdown.reasons.slice(0, 3).map((r, i) => (
            <li key={i}>• {r}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
