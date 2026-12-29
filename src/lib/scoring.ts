// Fit scoring per PRD §8 (weights sum to 100) and five-path recommendation per §9.
// Transparent, rule-based v1: every factor returns points, max, and a human reason.
// Two scores (PRD §8): current readiness and future readiness (blockers assumed fixed).

import type { Opportunity, Organization } from "@/db/schema";

export interface ScoreFactor {
  key: string;
  label: string;
  points: number;
  max: number;
  reason: string;
}

export interface FitResult {
  gate: "pass" | "blocked" | "future_ready";
  gateReasons: string[];
  score: number;
  futureScore: number;
  factors: ScoreFactor[];
  recommendation: "prime" | "prime_with_subs" | "partner" | "watch" | "no_bid";
  reasons: string[]; // top reasons shown on match cards
  improvements: string[]; // "what would improve the score"
}

const CLEARANCE_RX = /\b(security clearance|top secret|classified|secret clearance|ts\/sci)\b/i;
const FIRST_WIN_MIN = 10_000; // §20 decision 6: $10k–$100k first-win window
const FIRST_WIN_MAX = 100_000;

function factor(key: string, label: string, max: number, points: number, reason: string): ScoreFactor {
  return { key, label, max, points: Math.max(0, Math.min(max, Math.round(points))), reason };
}

export function scoreOpportunity(opp: Opportunity, org: Organization): FitResult {
  const gateReasons: string[] = [];
  const improvements: string[] = [];
  const text = `${opp.title} ${opp.description ?? ""}`;

  // ---- Eligibility/readiness gate (before scoring, PRD §8) ----
  let gate: FitResult["gate"] = "pass";
  if (org.avoidClearanceWork && CLEARANCE_RX.test(text)) {
    gate = "blocked";
    gateReasons.push("Appears to require a security clearance — the one hard exclusion (§20 decision 8).");
  }
  for (const kw of org.exclusionKeywords) {
    if (kw && text.toLowerCase().includes(kw.toLowerCase())) {
      gate = "blocked";
      gateReasons.push(`Matches exclusion keyword "${kw}".`);
    }
  }
  const samBlocked = org.samStatus !== "active";
  if (gate !== "blocked" && samBlocked && opp.source === "samgov") {
    gate = "future_ready";
    gateReasons.push("SAM.gov registration not active yet — biddable once registration completes.");
    improvements.push("Complete SAM.gov entity registration (readiness checklist).");
  }

  // ---- Factors (max points from PRD §8, total 100) ----
  const f: ScoreFactor[] = [];

  // Prime fit: 10 — capability keywords vs opportunity text
  const capWords = (org.capabilities ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);
  const hits = new Set(capWords.filter((w) => text.toLowerCase().includes(w)));
  const primePts = capWords.length === 0 ? 5 : Math.min(10, 2 + hits.size * 2);
  f.push(
    factor(
      "prime",
      "Prime fit",
      10,
      primePts,
      capWords.length === 0
        ? "No capabilities on profile yet — provisional score."
        : hits.size > 0
          ? `Capability overlap: ${[...hits].slice(0, 4).join(", ")}.`
          : "No capability keyword overlap found."
    )
  );
  if (capWords.length === 0) improvements.push("Add capabilities to the organization profile.");

  // NAICS/PSC/category fit: 5
  const naicsMatch = !!opp.naicsCode && org.naicsCodes.some((c) => opp.naicsCode!.startsWith(c.slice(0, 4)));
  const pscMatch = !!opp.pscCode && org.pscCodes.some((c) => opp.pscCode!.startsWith(c.slice(0, 2)));
  f.push(
    factor(
      "category",
      "NAICS/PSC fit",
      5,
      naicsMatch || pscMatch ? 5 : org.naicsCodes.length === 0 ? 2 : 0,
      naicsMatch
        ? `NAICS ${opp.naicsCode} aligns with profile.`
        : pscMatch
          ? `PSC ${opp.pscCode} aligns with profile.`
          : org.naicsCodes.length === 0
            ? "No NAICS codes on profile yet — provisional."
            : "Outside profiled NAICS/PSC lanes."
    )
  );
  if (org.naicsCodes.length === 0) improvements.push("Select initial NAICS codes (readiness checklist).");

  // Subcontractor-fillable scope: 15 — heuristic: decomposable service words.
  // Generic service words alone over-score non-fits, so
  // full points require some capability overlap; zero overlap caps the factor.
  const decomposable = /\b(services?|maintenance|support|installation|repair|inspection|training|staffing|logistics|landscap|janitorial|construction|renovation|removal|delivery|management)\b/i.test(text);
  const capRelevant = capWords.length === 0 || hits.size > 0;
  f.push(
    factor(
      "subscope",
      "Sub-fillable scope",
      15,
      decomposable ? (capRelevant ? 12 : 5) : 6,
      decomposable
        ? capRelevant
          ? "Scope reads as decomposable service work a sub bench can perform."
          : "Service-shaped scope but no capability overlap — likely a different trade."
        : "Scope decomposability unclear from the notice text."
    )
  );
  // Licensed-profession work outside the org's lanes (PE stamps, trades) is a false positive.
  const licensed = /\b(professional engineer|licensed (engineer|architect|electrician|plumber|surveyor)|P\.?E\.? (stamp|license)|land surveyor)\b/i.test(text);
  if (licensed && hits.size === 0) improvements.push("Requires licensed professionals outside profiled capabilities — likely pass.");

  // Subcontractor availability/confidence: 10 — Phase 2 bench feeds this; provisional now
  f.push(
    factor(
      "subavail",
      "Sub availability",
      10,
      5,
      "Provisional — subcontractor bench arrives in Phase 2; score assumes discoverable subs."
    )
  );

  // Past performance fit: 15
  const hasPp = !!(org.pastPerformance && org.pastPerformance.trim());
  f.push(
    factor(
      "pastperf",
      "Past performance",
      15,
      hasPp ? 10 : 4,
      hasPp
        ? "Organization past performance on file (relevance not yet auto-assessed)."
        : "No past performance on file — plan to strengthen via subcontractor references (§8)."
    )
  );
  if (!hasPp) improvements.push("Add past performance (or plan sub references) to the profile.");

  // Geographic fit: 5
  const pop = opp.placeOfPerformanceState;
  const geoStates = [org.homeState, ...org.serviceStates].filter(Boolean) as string[];
  const geoMatch = !pop || geoStates.length === 0 || geoStates.includes(pop);
  f.push(
    factor(
      "geo",
      "Geographic fit",
      5,
      geoMatch ? 5 : 1,
      !pop
        ? "No place of performance stated — assuming compatible."
        : geoMatch
          ? `Place of performance (${pop}) is in the service area.`
          : `Place of performance ${pop} is outside the service area.`
    )
  );

  // Financial fit: 10 — first-win window $10k–$100k (§20 decision 6)
  const ceiling = opp.awardCeiling;
  let finPts = 6;
  let finReason = "No award value stated — mid score.";
  if (ceiling != null) {
    if (ceiling >= FIRST_WIN_MIN && ceiling <= FIRST_WIN_MAX) {
      finPts = 10;
      finReason = `Value ~$${ceiling.toLocaleString()} sits in the $10k–$100k first-win window.`;
    } else if (ceiling < FIRST_WIN_MIN) {
      finPts = 3;
      finReason = `Value ~$${ceiling.toLocaleString()} may be too small to justify proposal burden.`;
    } else {
      finPts = 4;
      finReason = `Value ~$${ceiling.toLocaleString()} exceeds the first-win window — slower award, heavier proposal.`;
    }
  }
  f.push(factor("financial", "Financial fit", 10, finPts, finReason));

  // Deadline feasibility: 10 — includes time to qualify subs
  let dlPts = 5;
  let dlReason = "No response deadline stated.";
  if (opp.responseDeadline) {
    const days = Math.floor((opp.responseDeadline.getTime() - Date.now()) / 86_400_000);
    if (days < 0) {
      dlPts = 0;
      dlReason = "Deadline has passed.";
    } else if (days < 7) {
      dlPts = 2;
      dlReason = `${days} days left — too short to qualify subs for most scopes.`;
    } else if (days < 21) {
      dlPts = 6;
      dlReason = `${days} days left — workable if subs are found fast.`;
    } else {
      dlPts = 10;
      dlReason = `${days} days left — enough runway to qualify subs and draft.`;
    }
  }
  f.push(factor("deadline", "Deadline feasibility", 10, dlPts, dlReason));

  // Required credentials/certifications: 10.
  // Check the structured set-aside field AND the notice text — restrictions like
  // "SDVOSB set-aside" often appear only in the title/description (esp. VA notices).
  const setAside = (opp.setAside ?? "").toLowerCase();
  const lowText = text.toLowerCase();
  const certNeedles: Array<[string, string, RegExp]> = [
    ["8(a)", "8(a)", /8\(a\)\s*(set.?aside|sole|competitive|program)/i],
    ["hubzone", "HUBZone", /hubzone\s*(set.?aside|small)/i],
    ["edwosb", "EDWOSB", /\bedwosb\b|economically disadvantaged women.owned/i],
    ["wosb", "WOSB", /\bwosb\b(?!.*edwosb)|women.owned small business/i],
    ["sdvosb", "SDVOSB", /\bsdvosb\b|service.disabled veteran/i],
    ["vosb", "VOSB", /\bvosb\b(?!\s*and)|(?<!service.disabled )veteran.owned small business/i],
  ];
  const needed = certNeedles.filter(([n, , rx]) => setAside.includes(n) || rx.test(setAside) || rx.test(lowText));
  const orgCerts = org.certifications.map((c) => c.toLowerCase());
  let credPts = 10;
  let credReason = "No special certification required.";
  if (needed.length > 0) {
    const have = needed.every(([n]) => orgCerts.some((c) => c.includes(n)));
    credPts = have ? 10 : 0;
    credReason = have
      ? `Set-aside (${needed.map(([, l]) => l).join(", ")}) matches held certifications.`
      : `Set-aside requires ${needed.map(([, l]) => l).join(", ")} — not held.`;
    if (!have) improvements.push(`Pursue ${needed.map(([, l]) => l).join("/")} certification, or treat as partner-path.`);
  } else if (setAside.includes("small business") || setAside.includes("total small")) {
    credReason = "Total small business set-aside — qualifies if size standards are met.";
  }
  f.push(factor("credentials", "Credentials/certs", 10, credPts, credReason));

  // Competition/incumbent risk: 10 — award-history enrichment is Phase 4; heuristic now
  const sourcesSought = /sources sought|presolicitation|rfi\b/i.test(opp.noticeType ?? "");
  // Sole-source/intent notices are closed competitions — recompete intel, not bids.
  const soleSource = /\b(sole.?source|intent to (award|sole)|notice of intent to award|only one responsible source)\b/i.test(`${opp.noticeType ?? ""} ${text}`);
  f.push(
    factor(
      "competition",
      "Competition risk",
      10,
      sourcesSought ? 8 : 6,
      sourcesSought
        ? "Early-stage notice — shaping opportunity, lower competitive lock-in."
        : "Competition history unknown (USAspending enrichment arrives in Phase 4)."
    )
  );

  const score = f.reduce((s, x) => s + x.points, 0);
  // Future score: assume fixable blockers fixed (SAM registration, missing certs)
  const credFactor = f.find((x) => x.key === "credentials")!;
  const futureScore = score + (credFactor.points === 0 ? 10 : 0);

  // ---- Five-path recommendation (PRD §9; sub-variant folds into partner) ----
  let recommendation: FitResult["recommendation"];
  const reasons: string[] = [];
  if (gate === "blocked") {
    recommendation = "no_bid";
    reasons.push(...gateReasons);
  } else if (dlPts === 0) {
    recommendation = "no_bid";
    reasons.push("Response deadline has passed.");
  } else if (opp.source === "samgov" && (!opp.description || /^https?:\/\//i.test(opp.description))) {
    recommendation = "watch";
    reasons.push("SAM.gov description unavailable. Verify the full notice before pursuing.");
  } else if (soleSource) {
    recommendation = "watch";
    reasons.push("Sole-source/intent-to-award notice — not open competition; useful only as recompete intelligence.");
  } else if (gate === "future_ready" || sourcesSought) {
    recommendation = "watch";
    reasons.push(
      gate === "future_ready"
        ? "Blockers are near-term fixable — watch while readiness completes (§9 watch criteria)."
        : "Pre-solicitation stage — watch and consider shaping via RFI/sources-sought response."
    );
  } else if (credPts === 0) {
    recommendation = "partner";
    reasons.push("Certification gap — pursue with a certified partner or as a subcontractor under another prime.");
  } else if (score >= 65 && decomposable) {
    recommendation = "prime_with_subs";
    reasons.push("Strong fit with decomposable scope — prime it and fill work packages with subs.");
  } else if (score >= 65) {
    recommendation = "prime";
    reasons.push("Strong direct fit within current capabilities.");
  } else if (score >= 45) {
    recommendation = "watch";
    reasons.push("Moderate fit — watch, or improve the profile inputs that are dragging the score.");
  } else {
    recommendation = "no_bid";
    reasons.push("Low fit for the first-win window — proposal burden likely outweighs the odds.");
  }
  // Top factor reasons for the match card (PRD §7 "Top 3 reasons")
  const sorted = [...f].sort((a, b) => b.points / b.max - a.points / a.max);
  reasons.push(sorted[0].reason, sorted[sorted.length - 1].reason);

  return { gate, gateReasons, score, futureScore, factors: f, recommendation, reasons: reasons.slice(0, 3), improvements };
}

export const RECOMMENDATION_LABELS: Record<string, string> = {
  prime: "Prime directly",
  prime_with_subs: "Prime with subs",
  partner: "Partner",
  watch: "Watch",
  no_bid: "No-bid",
};
