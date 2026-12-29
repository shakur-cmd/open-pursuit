// Phase 3 Response AI (PRD §10): requirement extraction, outline, section drafting.
// Evidence-first guardrail: every extracted item carries a sourceRef into the notice,
// and prompts forbid inventing requirements the text does not state.

import type {
  ContentItem,
  Opportunity,
  Organization,
  ProposalSection,
  Requirement,
  Subcontractor,
  SubResponse,
  WorkPackage,
} from "@/db/schema";
import { complete } from "@/lib/llm";
import { noticeContext, parseJson } from "@/lib/ai";

export const REQUIREMENT_CATEGORIES = [
  "technical",
  "management",
  "staffing",
  "past_performance",
  "pricing",
  "submission",
  "attachment",
  "eligibility",
  "other",
] as const;

export interface ExtractedRequirement {
  sourceRef: string; // e.g. "Section L.2(b)" or "para 3"
  text: string;
  category: (typeof REQUIREMENT_CATEGORIES)[number];
  mandatory: boolean;
}

export interface ExtractedAttachment {
  name: string;
  description: string;
  required: boolean;
}

export interface RequirementExtraction {
  requirements: ExtractedRequirement[];
  attachments: ExtractedAttachment[];
}

/** RFP/notice → compliance-matrix rows + required-attachments checklist (PRD §7, §17.3). */
export async function extractRequirements(opp: Opportunity): Promise<RequirementExtraction> {
  const text = await complete({
    maxTokens: 4096,
    system:
      "You extract compliance requirements from federal solicitations and grant notices for a small " +
      "prime contractor. Use ONLY the notice text — never invent a requirement that is not stated. " +
      "A requirement is anything the offeror MUST or SHOULD do, provide, demonstrate, or comply with: " +
      "scope/performance duties, proposal content and format instructions, evaluation-driven expectations, " +
      "eligibility/set-aside conditions, and deadlines. Split compound clauses into separate atomic rows. " +
      `Categories: ${REQUIREMENT_CATEGORIES.join(", ")}. Use "submission" for how/where/when to submit, ` +
      '"attachment" for required forms/documents to return. mandatory=true for shall/must/required, ' +
      "false for should/encouraged. sourceRef cites where in the notice each item appears (section number, " +
      "or a short quoted phrase when the notice has no numbering). " +
      "Also list every required form or attachment separately under attachments. " +
      'Reply with ONLY JSON: {"requirements":[{"sourceRef","text","category","mandatory"}],' +
      '"attachments":[{"name","description","required"}]}. ' +
      'If the notice has too little detail, return {"requirements":[],"attachments":[]}.',
    prompt: noticeContext(opp),
  });
  const parsed = parseJson<RequirementExtraction>(text);
  const reqs = Array.isArray(parsed.requirements) ? parsed.requirements : [];
  const atts = Array.isArray(parsed.attachments) ? parsed.attachments : [];
  return {
    requirements: reqs
      .filter((r) => r && r.text)
      .map((r) => ({
        sourceRef: r.sourceRef ?? "",
        text: r.text,
        category: REQUIREMENT_CATEGORIES.includes(r.category) ? r.category : "other",
        mandatory: r.mandatory !== false,
      })),
    attachments: atts
      .filter((a) => a && a.name)
      .map((a) => ({ name: a.name, description: a.description ?? "", required: a.required !== false })),
  };
}

// ——— Outline generation (PRD §10 proposal outline generation) ———

export const SECTION_KIND_KEYS = [
  "executive_summary",
  "technical_approach",
  "management_approach",
  "staffing_plan",
  "subcontractor_management",
  "quality_control",
  "risk_management",
  "transition",
  "past_performance",
  "pricing_narrative",
  "custom",
] as const;

export interface OutlineSection {
  kind: (typeof SECTION_KIND_KEYS)[number];
  title: string;
  outline: string; // planned coverage, bullet text with requirement refs
}

function requirementsContext(reqs: Requirement[], limit = 60): string {
  if (reqs.length === 0) return "No extracted requirements yet.";
  return reqs
    .slice(0, limit)
    .map((r, i) => `R-${i + 1} [${r.category}${r.mandatory ? ", must" : ""}${r.sourceRef ? `, ${r.sourceRef}` : ""}]: ${r.text}`)
    .join("\n");
}

/** Propose the response outline: ordered sections keyed to what the notice actually asks for. */
export async function suggestOutline(opp: Opportunity, reqs: Requirement[], org: Organization): Promise<OutlineSection[]> {
  const text = await complete({
    maxTokens: 2048,
    system:
      "You propose a proposal outline for a small prime contractor responding to a federal notice. " +
      "Order sections the way the notice's instructions (Section L or equivalent) require — include ONLY " +
      "sections this notice actually calls for plus an executive summary; do not pad with boilerplate " +
      "sections the notice never asks about. Each outline entry lists planned coverage as short bullets " +
      "referencing requirement ids (R-1, R-2 ...) where applicable. " +
      `kind must be one of: ${SECTION_KIND_KEYS.join(", ")} (use "custom" when nothing fits). ` +
      'Reply with ONLY a JSON array: [{"kind","title","outline"}].',
    prompt:
      `Organization: capabilities="${org.capabilities ?? "not set"}"; the org primes and manages subcontractors.\n\n` +
      `Requirements:\n${requirementsContext(reqs)}\n\n${noticeContext(opp)}`,
  });
  const sections = parseJson<OutlineSection[]>(text);
  if (!Array.isArray(sections)) throw new Error("AI outline output was not an array.");
  return sections
    .filter((s) => s && s.title)
    .map((s) => ({
      kind: SECTION_KIND_KEYS.includes(s.kind) ? s.kind : "custom",
      title: s.title,
      outline: s.outline ?? "",
    }));
}

// ——— Section drafting (PRD §10, §6 quality bar) ———

export interface SectionDraft {
  content: string;
  flags: string[]; // unsupported/missing-input claims the user must resolve
}

export interface DraftContext {
  org: Organization;
  opp: Opportunity;
  section: ProposalSection;
  requirements: Requirement[]; // all extracted; linked ones are marked
  library: ContentItem[]; // approved items only
  subs: Subcontractor[];
  responses: SubResponse[];
  packages: WorkPackage[];
}

/** Draft one section from approved sources only, with citations and unsupported-claim flags. */
export async function draftSection(ctx: DraftContext): Promise<SectionDraft> {
  const { org, opp, section, requirements, library, subs, responses, packages } = ctx;
  const subName = (id: string) => subs.find((s) => s.id === id)?.name ?? "unknown sub";

  const linked = requirements.filter((r) => r.proposalSectionId === section.id);
  const libraryContext =
    library.length === 0
      ? "No approved content library items."
      : library
          .slice(0, 12)
          .map((c) => `[LIB: ${c.title}] (${c.kind}): ${c.body.slice(0, 1500)}`)
          .join("\n---\n");
  const subContext =
    responses.length === 0
      ? "No subcontractor answers on file."
      : responses
          .slice(0, 10)
          .map((r) => {
            const answers = Object.entries(r.extracted ?? {})
              .map(([topic, a]) => `${topic}: ${a}`)
              .join("; ");
            return `[SUB: ${subName(r.subcontractorId)}] ${answers || "(no structured answers)"}`;
          })
          .join("\n");
  const packageContext =
    packages.length === 0
      ? ""
      : `Planned subcontractor work packages:\n${packages.map((p) => `- ${p.title}: ${p.description ?? ""}`).join("\n")}\n\n`;

  const text = await complete({
    maxTokens: 3000,
    system:
      "You draft one proposal section for a small prime contractor that manages subcontractor delivery. " +
      "Write serious, specific, submission-quality prose — no filler, no hype. " +
      "HARD GUARDRAILS (PRD): every factual claim must trace to the notice, a requirement, an approved " +
      "library item, or a subcontractor answer provided below. Cite inline: requirements as [R-n], " +
      "library items as [LIB: title], subcontractor input as [SUB: name]. When the section needs a fact " +
      "you were not given (numbers, names, dates, references), write a clearly marked placeholder like " +
      "[NEEDS: on-site supervisor name] and add a matching entry to flags. Never invent facts. " +
      'Reply with ONLY JSON: {"content":"<markdown draft>","flags":["<each unsupported or missing item>"]}.',
    prompt:
      `Section to draft: "${section.title}" (${section.kind}).\n` +
      (section.outline ? `Planned coverage:\n${section.outline}\n\n` : "") +
      (linked.length
        ? `Requirements mapped to THIS section:\n${linked.map((r) => `- ${r.text}`).join("\n")}\n\n`
        : "") +
      `All requirements (cite by id):\n${requirementsContext(requirements)}\n\n` +
      `Organization: ${org.legalName || org.name}; capabilities: ${org.capabilities ?? "not set"}; ` +
      `past performance: ${org.pastPerformance ?? "none recorded"}; certifications: ${org.certifications.join(", ") || "none"}.\n\n` +
      packageContext +
      `Approved content library:\n${libraryContext}\n\n` +
      `Subcontractor answers:\n${subContext}\n\n` +
      noticeContext(opp),
  });
  const parsed = parseJson<SectionDraft>(text);
  if (typeof parsed.content !== "string" || !parsed.content) throw new Error("AI draft had no content.");
  return { content: parsed.content, flags: Array.isArray(parsed.flags) ? parsed.flags : [] };
}

// ——— Reviews (PRD §10: compliance check, red-team against evaluation criteria) ———

export interface ComplianceVerdict {
  index: number; // 1-based R-n over the ordered requirement list
  verdict: "addressed" | "partial" | "missing";
  note: string;
}

export function sectionsContext(sections: ProposalSection[]): string {
  const drafted = sections.filter((s) => s.content);
  if (drafted.length === 0) return "No drafted sections yet.";
  return drafted
    .map((s) => `### ${s.title} (${s.kind})\n${s.content ?? ""}`)
    .join("\n\n");
}

/** Check every requirement against the drafted sections (PRD §10 compliance check). */
export async function complianceCheck(reqs: Requirement[], sections: ProposalSection[]): Promise<ComplianceVerdict[]> {
  const text = await complete({
    maxTokens: 3000,
    system:
      "You are a compliance reviewer for federal proposals. For EVERY requirement listed, judge whether " +
      "the drafted sections actually satisfy it: addressed (clearly and fully covered), partial (touched " +
      "but incomplete or vague), or missing (not covered anywhere). Judge only from the draft text given — " +
      "intent does not count, and submission/format requirements count as addressed only if a draft or " +
      "checklist item explicitly commits to them. note = one short sentence of evidence or what is missing. " +
      'Reply with ONLY a JSON array covering every requirement id: [{"index":<n from R-n>,"verdict","note"}].',
    // No 60-row cap here: a compliance check must see EVERY requirement or silently
    // stale rows would keep their old status with no indication.
    prompt: `Requirements:\n${requirementsContext(reqs, reqs.length)}\n\nDrafted sections:\n${sectionsContext(sections)}`,
  });
  const verdicts = parseJson<ComplianceVerdict[]>(text);
  return checkedVerdicts(verdicts, reqs.length);
}

export function checkedVerdicts(verdicts: ComplianceVerdict[], count: number) {
  if (!Array.isArray(verdicts)) throw new Error("AI compliance output was not an array.");
  const valid = verdicts.filter(
    (v) =>
      v &&
      Number.isInteger(v.index) &&
      v.index >= 1 &&
      v.index <= count && typeof v.note === "string" &&
      ["addressed", "partial", "missing"].includes(v.verdict)
  );
  if (verdicts.length !== count || new Set(valid.map(v => v.index)).size !== count) throw new Error("Incomplete or duplicate compliance verdicts");
  return valid;
}

export interface EvaluatorReview {
  strengths: string[];
  weaknesses: string[];
  risks: string[];
  recommendations: string[];
}

/** Red-team the draft the way a government evaluator would score it (PRD §10). */
export async function evaluatorReview(opp: Opportunity, sections: ProposalSection[]): Promise<EvaluatorReview> {
  const text = await complete({
    maxTokens: 2048,
    system:
      "You are a skeptical government evaluator reviewing a proposal draft against the notice's evaluation " +
      "criteria (Section M or equivalent). Score what is on the page, not what the offeror intends. " +
      "Call out unsupported claims, placeholders, missing evaluation factors, and anything a competing " +
      "offeror would beat. Be specific — quote or reference the draft. " +
      'Reply with ONLY JSON: {"strengths":[],"weaknesses":[],"risks":[],"recommendations":[]}.',
    prompt: `${noticeContext(opp)}\n\nDrafted sections:\n${sectionsContext(sections)}`,
  });
  const parsed = parseJson<EvaluatorReview>(text);
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return {
    strengths: arr(parsed.strengths),
    weaknesses: arr(parsed.weaknesses),
    risks: arr(parsed.risks),
    recommendations: arr(parsed.recommendations),
  };
}

// ——— Submission walkthrough (PRD §7: map proposal pieces to portal fields) ———

export interface WalkthroughStep {
  title: string;
  detail: string;
  portalField: string;
}

export async function generateWalkthrough(
  opp: Opportunity,
  sections: ProposalSection[],
  attachmentNames: string[]
): Promise<WalkthroughStep[]> {
  const text = await complete({
    maxTokens: 2048,
    system:
      "You write a submission walkthrough for a small federal contractor: the ordered, concrete steps to " +
      "get THIS proposal from workspace to submitted, based ONLY on the notice's stated submission " +
      "instructions. Each step maps a proposal piece to where it goes (portal screen, upload field, or " +
      "email address from the notice). Include assembling volumes per the format rules, every required " +
      "attachment, and the final submit/confirm step. If the notice does not state where to submit, say so " +
      "in a step rather than guessing a portal. " +
      'Reply with ONLY a JSON array: [{"title","detail","portalField"}].',
    prompt:
      `Proposal sections ready to package: ${sections.map((s) => s.title).join("; ") || "none yet"}.\n` +
      `Attachments on the checklist: ${attachmentNames.join("; ") || "none"}.\n\n` +
      noticeContext(opp),
  });
  const steps = parseJson<WalkthroughStep[]>(text);
  if (!Array.isArray(steps)) throw new Error("AI walkthrough output was not an array.");
  return steps
    .filter((s) => s && s.title)
    .map((s) => ({ title: s.title, detail: s.detail ?? "", portalField: s.portalField ?? "" }));
}
