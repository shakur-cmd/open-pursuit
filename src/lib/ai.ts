// AI features (PRD §10 Analysis AI, v1 slice) — provider-agnostic via src/lib/llm.ts.
// Evidence-first guardrail (PRD §10): prompts forbid invention beyond notice text.

import type { Opportunity, Organization, Subcontractor, WorkPackage } from "@/db/schema";
import { complete, llmEnabled } from "@/lib/llm";

/** Parse the first JSON value in a completion (models sometimes wrap JSON in prose/fences). */
export function parseJson<T>(text: string): T {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/) ?? [null, text];
  const body = (match[1] ?? text).trim();
  const start = body.search(/[[{]/);
  if (start === -1) throw new Error(`AI returned no JSON: ${text.slice(0, 200)}`);
  // Balanced scan so trailing prose after the JSON value doesn't break the parse.
  const open = body[start];
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  let inString = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1)) as T;
  }
  throw new Error(`AI returned unterminated JSON: ${text.slice(0, 200)}`);
}

export function noticeContext(opp: Opportunity): string {
  return (
    `Opportunity notice:\nTitle: ${opp.title}\nAgency: ${opp.agency ?? "n/a"}\n` +
    `Type: ${opp.noticeType ?? "n/a"}\nSet-aside: ${opp.setAside ?? "none stated"}\n` +
    `NAICS: ${opp.naicsCode ?? "n/a"} PSC: ${opp.pscCode ?? "n/a"}\n` +
    `Deadline: ${opp.responseDeadline?.toISOString() ?? "n/a"}\n` +
    `Place of performance: ${opp.placeOfPerformanceState ?? "n/a"}\n` +
    `Description:\n${(opp.description ?? "No description provided.").slice(0, 12000)}`
  );
}

export async function aiEnabled(): Promise<boolean> {
  return llmEnabled();
}

export async function summarizeOpportunity(opp: Opportunity, org: Organization): Promise<string> {
  return complete({
    maxTokens: 1024,
    system:
      "You summarize federal contract and grant opportunities for a small new federal contractor " +
      "that primes contracts and delegates delivery to subcontractors. Write plain English. " +
      "Use ONLY the notice text provided — if something is not stated, say it is not stated. " +
      "Structure: 2-3 sentence executive summary; what the government is buying; who can bid " +
      "(set-aside/eligibility); key dates; and one sentence on whether this looks decomposable " +
      "into subcontractor work packages.",
    prompt:
      `Organization context: capabilities="${org.capabilities ?? "not set"}", ` +
      `home state=${org.homeState ?? "not set"}, certifications=${org.certifications.join(", ") || "none"}.\n\n` +
      noticeContext(opp),
  });
}

export interface ExtractedWorkPackage {
  title: string;
  description: string;
  capabilityTags: string[];
  qualificationCriteria: string;
}

/** Decompose a notice into subcontractor-deliverable work packages (PRD §10). */
export async function extractWorkPackages(opp: Opportunity): Promise<ExtractedWorkPackage[]> {
  const text = await complete({
    maxTokens: 2048,
    system:
      "You decompose federal contract/grant notices into work packages a prime contractor could " +
      "delegate to subcontractors. Use ONLY the notice text — do not invent scope that is not stated. " +
      "3-7 packages; each must be a coherent piece of work one subcontractor type could deliver. " +
      "capabilityTags are short lowercase search terms a local business would use to describe itself " +
      '(e.g. "landscaping", "hvac", "grant writing"). qualificationCriteria is one sentence on what a ' +
      "sub must show to be credible for this package. " +
      'Reply with ONLY a JSON array: [{"title","description","capabilityTags":[],"qualificationCriteria"}]. ' +
      "If the notice has too little scope detail to decompose, return [].",
    prompt: noticeContext(opp),
  });
  const packages = parseJson<ExtractedWorkPackage[]>(text);
  if (!Array.isArray(packages)) throw new Error("AI work-package output was not an array.");
  return packages.filter((p) => p && p.title);
}

const OUTREACH_KINDS = {
  email: "an introduction email asking whether they take subcontract work of this kind",
  phone_script: "an opening phone script for a first call (natural spoken language, ~45 seconds)",
  voicemail: "a voicemail script (under 30 seconds spoken)",
  followup: "a short follow-up email for a sub who has not replied to an earlier ask",
  question_packet:
    "a question packet: numbered questions covering capability fit, relevant past performance, " +
    "staffing, pricing assumptions, certifications, insurance/bonding, availability, and risks",
} as const;

export type OutreachKind = keyof typeof OUTREACH_KINDS;

/** Generate one outreach artifact for a sub + work package (PRD §7 Outreach Center). */
export async function generateOutreach(
  kind: OutreachKind,
  org: Organization,
  sub: Subcontractor,
  opp: Opportunity | null,
  pkg: WorkPackage | null
): Promise<string> {
  return complete({
    maxTokens: 1200,
    system:
      `You write subcontractor outreach for ${org.legalName || org.name}, a small prime contractor ` +
      "pursuing federal contracts. Plain, direct, respectful of a small-business owner's time — no " +
      "hype, no federal jargon without a one-phrase explanation. Never promise award or invent " +
      "details beyond the provided context. Do not fabricate a contact name if none is given. " +
      `Write ${OUTREACH_KINDS[kind]}. Reply with the artifact text only — no preamble or commentary.`,
    prompt:
      `Subcontractor: ${sub.name}${sub.contactName ? `, contact ${sub.contactName}` : ""}` +
      `${sub.state ? `, based in ${sub.state}` : ""}. Known capabilities: ${sub.capabilities || sub.capabilityTags.join(", ") || "unknown"}.\n\n` +
      (pkg
        ? `Work package we want them for: ${pkg.title} — ${pkg.description ?? ""}\n` +
          `They must show: ${pkg.qualificationCriteria ?? "n/a"}\n\n`
        : "") +
      (opp ? noticeContext(opp) : "No specific opportunity yet — this is relationship-building outreach."),
  });
}

// Topics every qualified sub must eventually answer (PRD §7 missing-input tracking).
export const RESPONSE_TOPICS = [
  "capability_fit",
  "past_performance",
  "staffing",
  "pricing",
  "certifications",
  "insurance_bonding",
  "availability",
  "risks",
] as const;

export interface NormalizedResponse {
  extracted: Record<string, string>;
  gaps: string[];
}

/** Turn raw sub input (notes/transcript/email) into structured answers + gaps (PRD §10). */
export async function normalizeSubResponse(sub: Subcontractor, rawInput: string): Promise<NormalizedResponse> {
  const text = await complete({
    maxTokens: 1500,
    system:
      "You extract structured subcontractor answers from raw call notes, transcripts, or emails. " +
      `Topics: ${RESPONSE_TOPICS.join(", ")}. For each topic the input actually addresses, write a ` +
      "1-3 sentence summary IN THE SUBCONTRACTOR'S OWN TERMS — never infer or fill in what was not " +
      "said. List every topic not addressed under gaps. " +
      'Reply with ONLY JSON: {"extracted": {"<topic>": "<summary>"}, "gaps": ["<topic>"]}.',
    prompt: `Subcontractor: ${sub.name}.\n\nRaw input:\n${rawInput.slice(0, 20000)}`,
  });
  const parsed = parseJson<NormalizedResponse>(text);
  return {
    extracted: parsed.extracted ?? {},
    gaps: Array.isArray(parsed.gaps) ? parsed.gaps : [],
  };
}
