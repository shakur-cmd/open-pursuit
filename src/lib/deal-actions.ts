"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { getActiveOrg } from "@/lib/active-org";
import { getWorkspace, assertSubcontractor, CHECKS } from "@/lib/workspace";
import { getDb, schema } from "@/db";
import { searchComparableAwards } from "@/lib/usaspending";

const wp = (id: string, tab: string) => `/workspace/${id}/${tab}`;
const str = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const int = (fd: FormData, key: string, fallback = 0) => {
  const n = Math.round(Number(fd.get(key) ?? fallback));
  return Number.isFinite(n) ? n : fallback;
};
const bool = (fd: FormData, key: string) => fd.get(key) === "on" || fd.get(key) === "true";

export async function refreshAwardIntelligence(pursuitId: string) {
  const { db, pursuit, opp } = await getWorkspace(pursuitId);
  const rows = await searchComparableAwards(opp);
  for (const r of rows) {
    await db.insert(schema.awardComparables).values({
      orgId: pursuit.orgId, opportunityId: opp.id, sourceAwardId: r.awardId,
      recipientName: r.recipientName, agency: r.agency, description: r.description,
      naicsCode: r.naicsCode, pscCode: r.pscCode, startDate: r.startDate,
      endDate: r.endDate, obligatedAmount: r.obligatedAmount,
      potentialAmount: r.potentialAmount, sourceUrl: r.sourceUrl, raw: r.raw,
    }).onConflictDoUpdate({
      target: [schema.awardComparables.opportunityId, schema.awardComparables.sourceAwardId],
      set: { recipientName: r.recipientName, agency: r.agency, description: r.description,
        obligatedAmount: r.obligatedAmount, potentialAmount: r.potentialAmount,
        sourceUrl: r.sourceUrl, raw: r.raw, fetchedAt: new Date() },
    });
  }
  await db.insert(schema.alerts).values({ orgId: pursuit.orgId, opportunityId: opp.id, kind: "intelligence", message: `USAspending: ${rows.length} comparable awards refreshed for ${opp.naicsCode || opp.pscCode}.` });
  revalidatePath(wp(pursuitId, "intelligence"));
}

export async function saveDealAssessment(orgId: string, pursuitId: string, fd: FormData) {
  const { db } = await getWorkspace(pursuitId, orgId);
  const values = {
    orgId, pursuitId,
    acquisitionMethod: str(fd, "acquisitionMethod") || null,
    evaluationMethod: str(fd, "evaluationMethod") || null,
    contractCategory: str(fd, "contractCategory") || "services",
    setAsideApplies: bool(fd, "setAsideApplies"), losClauseApplies: bool(fd, "losClauseApplies"),
    subcontractConsentRequired: bool(fd, "subcontractConsentRequired"),
    selfPerformanceRequirement: str(fd, "selfPerformanceRequirement") || null,
    primaryVitalWork: str(fd, "primaryVitalWork") || null,
    primeValueAdd: str(fd, "primeValueAdd") || null,
    governmentPaymentDays: int(fd, "governmentPaymentDays", 30),
    subcontractorPaymentDays: int(fd, "subcontractorPaymentDays", 30),
    contingencyBps: int(fd, "contingencyPct", 5) * 100,
    targetProfitBps: int(fd, "targetProfitPct", 15) * 100,
    escalationBps: int(fd, "escalationPct", 3) * 100,
    workingCapitalAvailable: int(fd, "workingCapitalAvailable"),
    decision: str(fd, "decision") || "review",
    decisionRationale: str(fd, "decisionRationale") || null,
    updatedAt: new Date(),
  };
  await db.insert(schema.dealAssessments).values(values).onConflictDoUpdate({ target: schema.dealAssessments.pursuitId, set: values });
  revalidatePath(wp(pursuitId, "deal")); revalidatePath(wp(pursuitId, "submission"));
}

export async function saveQuote(orgId: string, pursuitId: string, fd: FormData) {
  const { db, opp, org } = await getWorkspace(pursuitId, orgId);
  const id = str(fd, "id");
  const values = {
    orgId, pursuitId, workPackageId: str(fd, "workPackageId") || null,
    subcontractorId: str(fd, "subcontractorId"), status: str(fd, "status") || "requested",
    amount: int(fd, "amount"), pricingBasis: str(fd, "pricingBasis") || null,
    assumptions: str(fd, "assumptions") || null, exclusions: str(fd, "exclusions") || null,
    validUntil: str(fd, "validUntil") || null, available: bool(fd, "available"),
    commitmentStatus: str(fd, "commitmentStatus") || "none",
    sourceNote: str(fd, "sourceNote") || null, updatedAt: new Date(),
  };
  if (!values.subcontractorId) return;
  await assertSubcontractor(org.id, values.subcontractorId);
  if (values.workPackageId) {
    const t = schema.workPackages;
    const [row] = await db.select({id:t.id}).from(t).where(and(eq(t.id,values.workPackageId),eq(t.orgId,org.id),eq(t.opportunityId,opp.id)));
    if (!row) throw new Error("Work package unavailable");
  }
  if (id) await db.update(schema.subcontractorQuotes).set(values).where(and(eq(schema.subcontractorQuotes.id, id), eq(schema.subcontractorQuotes.orgId, org.id), eq(schema.subcontractorQuotes.pursuitId, pursuitId)));
  else await db.insert(schema.subcontractorQuotes).values(values);
  revalidatePath(wp(pursuitId, "deal")); revalidatePath(wp(pursuitId, "budget"));
}


export async function initializeDiligence(orgId: string, pursuitId: string, subId: string) {
  const { db, org } = await getWorkspace(pursuitId, orgId);
  await assertSubcontractor(org.id,subId);
  for (const kind of CHECKS) await db.insert(schema.diligenceChecks).values({ orgId, pursuitId, subcontractorId: subId, kind }).onConflictDoNothing();
  revalidatePath(wp(pursuitId, "deal"));
}

export async function updateDiligence(checkId: string, pursuitId: string, fd: FormData) {
  const { db, org } = await getWorkspace(pursuitId);
  await db.update(schema.diligenceChecks).set({ status: str(fd, "status") || "pending", evidence: str(fd, "evidence") || null, sourceUrl: str(fd, "sourceUrl") || null, expiresAt: str(fd, "expiresAt") || null, checkedAt: new Date() }).where(and(eq(schema.diligenceChecks.id, checkId), eq(schema.diligenceChecks.orgId, org.id), eq(schema.diligenceChecks.pursuitId, pursuitId)));
  revalidatePath(wp(pursuitId, "deal"));
}

export async function addChange(orgId: string, pursuitId: string, fd: FormData) {
  const { db } = await getWorkspace(pursuitId, orgId);
  const title = str(fd, "title"); if (!title) return;
  await db.insert(schema.changeItems).values({ orgId, pursuitId, kind: str(fd, "kind") || "amendment", reference: str(fd, "reference") || null, title, detail: str(fd, "detail") || null, receivedAt: str(fd, "receivedAt") || null, responseDue: str(fd, "responseDue") || null, impactScope: bool(fd, "impactScope"), impactPrice: bool(fd, "impactPrice"), impactSchedule: bool(fd, "impactSchedule"), requoteRequired: bool(fd, "requoteRequired"), action: str(fd, "action") || null });
  revalidatePath(wp(pursuitId, "changes"));
}

export async function updateChange(changeId: string, pursuitId: string, fd: FormData) {
  const { db, org } = await getWorkspace(pursuitId);
  await db.update(schema.changeItems).set({ status: str(fd, "status") || "open", action: str(fd, "action") || null, requoteRequired: bool(fd, "requoteRequired") }).where(and(eq(schema.changeItems.id, changeId), eq(schema.changeItems.orgId, org.id), eq(schema.changeItems.pursuitId, pursuitId)));
  revalidatePath(wp(pursuitId, "changes"));
}

export async function createAwardFromPursuit(pursuitId: string, fd: FormData) {
  const { db, pursuit, opp, org } = await getWorkspace(pursuitId);
  const contractNumber = str(fd, "contractNumber"); if (!contractNumber) return;
  await db.transaction(async db => {
    // Serialize conversions on the pursuit, including retries with no award yet.
    const [target] = await db.select().from(schema.pursuits).where(and(eq(schema.pursuits.id,pursuitId),eq(schema.pursuits.orgId,org.id),eq(schema.pursuits.opportunityId,opp.id))).for("update");
    if (!target) throw new Error("Pursuit unavailable");
    const [existing] = await db.select({ id: schema.awards.id }).from(schema.awards).where(eq(schema.awards.pursuitId,pursuitId));
    if (existing) return;
    const [award] = await db.insert(schema.awards).values({ orgId: pursuit.orgId, pursuitId, contractNumber, title: str(fd, "title") || opp.title, agency: opp.agency, startDate: str(fd, "startDate") || null, endDate: str(fd, "endDate") || null, contractType: str(fd, "contractType") || null, setAsideType: opp.setAside, totalValue: int(fd, "totalValue"), fundedValue: int(fd, "fundedValue") }).returning();
    const reqs = await db.select().from(schema.requirements).where(and(eq(schema.requirements.opportunityId, opp.id), eq(schema.requirements.mandatory, true)));
    for (const r of reqs.filter((r) => ["technical", "management", "staffing", "other"].includes(r.category))) await db.insert(schema.awardDeliverables).values({ orgId: pursuit.orgId, awardId: award.id, sourceRef: r.sourceRef, title: r.text.slice(0, 180), description: r.text });
    const quotes = await db.select().from(schema.subcontractorQuotes).where(and(eq(schema.subcontractorQuotes.pursuitId, pursuitId), eq(schema.subcontractorQuotes.status, "selected")));
    const similarChecks = await db.select().from(schema.diligenceChecks).where(and(eq(schema.diligenceChecks.pursuitId, pursuitId), eq(schema.diligenceChecks.kind, "similarly_situated")));
    const similarIds = new Set(similarChecks.filter((c) => c.status === "pass").map((c) => c.subcontractorId));
    for (const q of quotes) await db.insert(schema.subcontractAgreements).values({ orgId: pursuit.orgId, awardId: award.id, subcontractorId: q.subcontractorId, value: q.amount, similarlySituated: similarIds.has(q.subcontractorId), status: "draft", notes: `Capture commitment: ${q.commitmentStatus}. Pricing basis: ${q.pricingBasis ?? "not stated"}.` });
    await db.update(schema.pursuits).set({ stage: "won" }).where(eq(schema.pursuits.id, pursuitId));
  });
  revalidatePath("/awards"); revalidatePath("/pursuits");
}

async function awardContext(awardId: string, expectedOrg?: string) {
  const org = await getActiveOrg();
  if (!org || (expectedOrg !== undefined && org.id !== expectedOrg)) throw new Error("Entity unavailable");
  const db = await getDb();
  const [award] = await db.select({id:schema.awards.id}).from(schema.awards).where(and(eq(schema.awards.id, awardId), eq(schema.awards.orgId, org.id)));
  if (!award) throw new Error("Award unavailable");
  return {db, org};
}

export async function addAwardDeliverable(orgId: string, awardId: string, fd: FormData) {
  const {db, org} = await awardContext(awardId, orgId);
  const title = str(fd, "title"); if (!title) return;
  await assertSubcontractor(org.id,str(fd,"subcontractorId"));
  await db.insert(schema.awardDeliverables).values({ orgId, awardId, title, sourceRef: str(fd, "sourceRef") || null, dueDate: str(fd, "dueDate") || null, subcontractorId: str(fd, "subcontractorId") || null, description: str(fd, "description") || null });
  revalidatePath(`/awards/${awardId}`);
}
export async function updateAwardDeliverable(id: string, awardId: string, fd: FormData) {
  const {db, org} = await awardContext(awardId);
  const status = str(fd, "status") || "not_started";
  await db.update(schema.awardDeliverables).set({ status, acceptedAt: status === "accepted" ? sql`coalesce(${schema.awardDeliverables.acceptedAt}, now())` : null }).where(and(eq(schema.awardDeliverables.id, id), eq(schema.awardDeliverables.orgId, org.id), eq(schema.awardDeliverables.awardId, awardId))); revalidatePath(`/awards/${awardId}`);
}
export async function addAwardInvoice(orgId: string, awardId: string, fd: FormData) {
  const {db, org} = await awardContext(awardId, orgId);
  const invoiceNumber = str(fd, "invoiceNumber"); if (!invoiceNumber) return;
  await assertSubcontractor(org.id,str(fd,"subcontractorId"));
  await db.insert(schema.awardInvoices).values({ orgId, awardId, invoiceNumber, direction: str(fd, "direction") || "sub", subcontractorId: str(fd, "subcontractorId") || null, amount: int(fd, "amount"), dueDate: str(fd, "dueDate") || null, status: str(fd, "status") || "received", notes: str(fd, "notes") || null }); revalidatePath(`/awards/${awardId}`);
}
export async function updateAwardInvoice(id: string, awardId: string, fd: FormData) {
  const {db, org} = await awardContext(awardId);
  const status = str(fd, "status") || "received";
  await db.update(schema.awardInvoices).set({ status, paidAt: status === "paid" ? sql`coalesce(${schema.awardInvoices.paidAt}, now())` : null, notes: str(fd, "notes") || null }).where(and(eq(schema.awardInvoices.id, id), eq(schema.awardInvoices.orgId, org.id), eq(schema.awardInvoices.awardId, awardId))); revalidatePath(`/awards/${awardId}`);
}
export async function updateSubcontractAgreement(id: string, awardId: string, fd: FormData) {
  const {db, org} = await awardContext(awardId);
  await db.update(schema.subcontractAgreements).set({ status: str(fd, "status") || "draft", similarlySituated: bool(fd, "similarlySituated"), flowdownsVerified: bool(fd, "flowdownsVerified"), notes: str(fd, "notes") || null }).where(and(eq(schema.subcontractAgreements.id, id), eq(schema.subcontractAgreements.orgId, org.id), eq(schema.subcontractAgreements.awardId, awardId))); revalidatePath(`/awards/${awardId}`);
}
export async function addContractMod(orgId: string, awardId: string, fd: FormData) {
  const {db, org} = await awardContext(awardId, orgId);
  const modNumber = str(fd, "modNumber"); if (!modNumber) return;
  await db.insert(schema.contractMods).values({ orgId, awardId, modNumber, effectiveDate: str(fd, "effectiveDate") || null, description: str(fd, "description") || null, valueDelta: int(fd, "valueDelta"), authorized: bool(fd, "authorized") }); revalidatePath(`/awards/${awardId}`);
}
