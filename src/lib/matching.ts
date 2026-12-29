// Work-package ↔ bench matching (PRD §7): transparent keyword/NAICS/geography heuristic,
// same philosophy as the fit model in scoring.ts — explainable points, no black box.

import type { Opportunity, Subcontractor, WorkPackage } from "@/db/schema";

export interface SubMatch {
  sub: Subcontractor;
  score: number; // 0-100
  reasons: string[];
}

function normalize(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);
}

/** Rank bench subs for one work package. Returns only plausible matches (score > 0), best first. */
export function matchSubs(pkg: WorkPackage, opp: Opportunity | null, bench: Subcontractor[]): SubMatch[] {
  const pkgWords = new Set([
    ...pkg.capabilityTags.flatMap(normalize),
    ...normalize(pkg.title),
  ]);

  return bench
    .filter((sub) => sub.status === "active") // prospects must be reviewed onto the bench first
    .map((sub) => {
      const reasons: string[] = [];
      let score = 0;

      const subWords = new Set([
        ...sub.capabilityTags.flatMap(normalize),
        ...normalize(sub.capabilities ?? ""),
      ]);
      const overlap = [...pkgWords].filter((w) => subWords.has(w));
      if (overlap.length) {
        score += Math.min(60, overlap.length * 20);
        reasons.push(`capability overlap: ${overlap.slice(0, 4).join(", ")}`);
      }

      if (opp?.naicsCode && sub.naicsCodes.some((n) => opp.naicsCode!.startsWith(n.slice(0, 4)))) {
        score += 20;
        reasons.push(`NAICS aligned (${opp.naicsCode})`);
      }

      if (opp?.placeOfPerformanceState && sub.state === opp.placeOfPerformanceState) {
        score += 20;
        reasons.push(`in place of performance (${sub.state})`);
      } else if (!opp?.placeOfPerformanceState && sub.state) {
        score += 5; // no stated location constraint — mild credit for any known geography
      }

      if (sub.certifications.length) {
        score += 5;
        reasons.push(`certifications: ${sub.certifications.slice(0, 3).join(", ")}`);
      }

      return { sub, score: Math.min(100, score), reasons };
    })
    .filter((m) => m.reasons.length > 0)
    .sort((a, b) => b.score - a.score);
}
