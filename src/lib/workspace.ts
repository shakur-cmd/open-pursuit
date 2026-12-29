// Response Workspace shared bits (PRD §7): loader + tab/label definitions.

import { and, eq } from "drizzle-orm";
import { getActiveOrg } from "@/lib/active-org";
import { notFound } from "next/navigation";
import { getDb, schema } from "@/db";

/** Load pursuit + opportunity + org for a workspace page; 404s on a bad id. */
export async function getWorkspace(pursuitId: string, expectedOrg?: string, expectedOpp?: string) {
  const org = await getActiveOrg();
  if (!org || (expectedOrg !== undefined && expectedOrg !== org.id)) notFound();
  const db = await getDb();
  const [row] = await db
    .select({ pursuit: schema.pursuits, opp: schema.opportunities })
    .from(schema.pursuits)
    .innerJoin(schema.opportunities, eq(schema.pursuits.opportunityId, schema.opportunities.id))
    .where(and(eq(schema.pursuits.id, pursuitId), eq(schema.pursuits.orgId, org.id), eq(schema.opportunities.orgId, org.id)));
  if (!row || (expectedOpp !== undefined && expectedOpp !== row.opp.id)) notFound();
  return { pursuit: row.pursuit, opp: row.opp, org, db };
}

/** Requirements ordered for the matrix; shared by several tabs. */
export async function getRequirements(opportunityId: string, orgId: string) {
  const db = await getDb();
  return db
    .select()
    .from(schema.requirements)
    .where(and(eq(schema.requirements.opportunityId, opportunityId), eq(schema.requirements.orgId, orgId)))
    .orderBy(schema.requirements.sortOrder, schema.requirements.createdAt);
}

/** Proposal sections in outline order. */
export async function getSections(pursuitId: string) {
  const db = await getDb();
  return db
    .select()
    .from(schema.proposalSections)
    .where(eq(schema.proposalSections.pursuitId, pursuitId))
    .orderBy(schema.proposalSections.sortOrder, schema.proposalSections.createdAt);
}

export const REQ_CATEGORY_LABELS: Record<string, string> = {
  technical: "Technical",
  management: "Management",
  staffing: "Staffing",
  past_performance: "Past performance",
  pricing: "Pricing",
  submission: "Submission",
  attachment: "Attachment",
  eligibility: "Eligibility",
  other: "Other",
};

export const REQ_STATUS_LABELS: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  addressed: "Addressed",
  na: "N/A",
};

export const SECTION_KINDS: Record<string, string> = {
  executive_summary: "Executive summary",
  technical_approach: "Technical approach",
  management_approach: "Management approach",
  staffing_plan: "Staffing plan",
  subcontractor_management: "Subcontractor management plan",
  quality_control: "Quality control plan",
  risk_management: "Risk management plan",
  transition: "Transition / kickoff plan",
  past_performance: "Past performance",
  pricing_narrative: "Pricing narrative",
  custom: "Custom section",
};

export const SECTION_STATUS_LABELS: Record<string, string> = {
  planned: "Planned",
  drafted: "Drafted",
  in_review: "In review",
  approved: "Approved",
  blocked: "Blocked",
};

export const CONTENT_KINDS: Record<string, string> = {
  boilerplate: "Boilerplate",
  past_performance: "Past performance",
  resume: "Resume",
  case_study: "Case study",
  certification: "Certification",
  budget: "Budget",
  capability_statement: "Capability statement",
  other: "Other",
};

export async function assertSubcontractor(orgId: string, id: string | null) {
  if (!id) return;
  const db = await getDb();
  const t = schema.subcontractors;
  const [row] = await db.select({ id: t.id }).from(t).where(and(eq(t.id, id), eq(t.orgId, orgId)));
  if (!row) notFound();
}

export const CHECKS = ["exclusions", "registration", "license", "insurance", "bonding", "safety", "references", "capacity", "access", "small_business", "similarly_situated", "conflict"];

export function diligenceComplete(selectedIds: Set<string>, checks: Pick<typeof schema.diligenceChecks.$inferSelect, "kind" | "status" | "subcontractorId" | "expiresAt">[]) {
  const today = new Date().toISOString().slice(0, 10);
  return [...selectedIds].every(id => CHECKS.every(kind => checks.some(c =>
    c.subcontractorId === id && c.kind === kind && ["na", "pass"].includes(c.status) && (!c.expiresAt || c.expiresAt >= today)
  )));
}
