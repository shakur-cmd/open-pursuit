// Export assembly (PRD §7 Export tab, §14): one loader gathers the whole package;
// DOCX (the Google-Docs path — Drive converts it natively), XLSX matrix, markdown.

import { getActiveOrg } from "@/lib/active-org";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type {
  AttachmentItem,
  BudgetLine,
  Opportunity,
  Organization,
  ProposalSection,
  Pursuit,
  Requirement,
  SubmissionStep,
} from "@/db/schema";
import { REQ_CATEGORY_LABELS, REQ_STATUS_LABELS } from "@/lib/workspace";

export interface ProposalPackage {
  org: Organization;
  opp: Opportunity;
  pursuit: Pursuit;
  sections: ProposalSection[];
  requirements: Requirement[];
  attachments: AttachmentItem[];
  budget: BudgetLine[];
  steps: SubmissionStep[];
}

export async function loadProposalPackage(pursuitId: string): Promise<ProposalPackage | null> {
  const org = await getActiveOrg();
  if (!org) return null;
  const db = await getDb();
  const [pursuit] = await db.select().from(schema.pursuits).where(and(eq(schema.pursuits.id, pursuitId), eq(schema.pursuits.orgId, org.id)));
  if (!pursuit) return null;
  const [opp] = await db
    .select()
    .from(schema.opportunities)
    .where(and(eq(schema.opportunities.id, pursuit.opportunityId), eq(schema.opportunities.orgId, org.id)));
  if (!opp || !org) return null;
  const [sections, requirements, attachments, budget, steps] = await Promise.all([
    db
      .select()
      .from(schema.proposalSections)
      .where(and(eq(schema.proposalSections.pursuitId, pursuitId), eq(schema.proposalSections.orgId, org.id)))
      .orderBy(asc(schema.proposalSections.sortOrder), asc(schema.proposalSections.createdAt)),
    db
      .select()
      .from(schema.requirements)
      .where(and(eq(schema.requirements.opportunityId, opp.id), eq(schema.requirements.orgId, org.id)))
      .orderBy(asc(schema.requirements.sortOrder), asc(schema.requirements.createdAt)),
    db
      .select()
      .from(schema.attachmentItems)
      .where(and(eq(schema.attachmentItems.pursuitId, pursuitId), eq(schema.attachmentItems.orgId, org.id)))
      .orderBy(asc(schema.attachmentItems.createdAt)),
    db
      .select()
      .from(schema.budgetLines)
      .where(and(eq(schema.budgetLines.pursuitId, pursuitId), eq(schema.budgetLines.orgId, org.id)))
      .orderBy(asc(schema.budgetLines.createdAt)),
    db
      .select()
      .from(schema.submissionSteps)
      .where(and(eq(schema.submissionSteps.pursuitId, pursuitId), eq(schema.submissionSteps.orgId, org.id)))
      .orderBy(asc(schema.submissionSteps.sortOrder), asc(schema.submissionSteps.createdAt)),
  ]);
  return { org, opp, pursuit, sections, requirements, attachments, budget, steps };
}

export function exportFileBase(opp: Opportunity): string {
  return (
    opp.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "proposal"
  );
}

/** Sections that go into the proposal document: anything with content, outline order. */
export function exportableSections(pkg: ProposalPackage): ProposalSection[] {
  return pkg.sections.filter((s) => s.content);
}

/** The whole package as one markdown document (copy into Google Docs, email, anywhere). */
export function packageMarkdown(pkg: ProposalPackage): string {
  const { org, opp } = pkg;
  const lines: string[] = [
    `# ${opp.title}`,
    "",
    `**Offeror:** ${org.legalName || org.name}${org.uei ? ` · UEI ${org.uei}` : ""}`,
    `**Buyer:** ${opp.agency ?? "—"}`,
    `**Response deadline:** ${opp.responseDeadline?.toLocaleString() ?? "—"}`,
    `**Prepared:** ${new Date().toLocaleDateString()}`,
    "",
  ];
  for (const s of exportableSections(pkg)) {
    lines.push(`## ${s.title}`, "", s.content ?? "", "");
  }
  if (pkg.requirements.length) {
    lines.push("## Appendix — Compliance Matrix", "");
    lines.push("| # | Requirement | Source | Category | Type | Status |", "|---|---|---|---|---|---|");
    pkg.requirements.forEach((r, i) => {
      const cell = (v: string) => v.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
      lines.push(
        `| R-${i + 1} | ${cell(r.text)} | ${cell(r.sourceRef ?? "")} | ${REQ_CATEGORY_LABELS[r.category] ?? r.category} | ${r.mandatory ? "must" : "should"} | ${REQ_STATUS_LABELS[r.status] ?? r.status} |`
      );
    });
    lines.push("");
  }
  if (pkg.attachments.length) {
    lines.push("## Appendix — Attachments Checklist", "");
    for (const a of pkg.attachments) {
      lines.push(`- [${a.status === "ready" ? "x" : " "}] ${a.name}${a.required ? "" : " (optional)"}${a.note ? ` — ${a.note}` : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
