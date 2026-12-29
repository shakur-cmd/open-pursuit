// Creates a demo entity so the app has something to show on first run.
// Also seeds one realistic manual RFP + pursuit so the Response Workspace is
// explorable before any SAM.gov key exists. Guarded: runs only on an empty DB.
import { getDb, schema } from "../src/db";

const DEMO_RFP = `SOLICITATION: Grounds Maintenance and Facility Support Services — Federal Field Office Campus

SECTION C — STATEMENT OF WORK
C.1 The Contractor shall provide all labor, supervision, equipment, and materials to perform grounds maintenance across the 12-acre campus, including weekly mowing April–October, edging and trimming, seasonal planting, irrigation system inspection, and snow/ice removal November–March with a 4-hour response time after snowfall exceeding 2 inches.
C.2 The Contractor shall perform interior facility support: daily janitorial service for 3 buildings (58,000 sq ft total), restroom servicing twice daily, trash/recycling collection, and quarterly window cleaning.
C.3 The Contractor shall provide a dedicated on-site supervisor during business hours and maintain a quality control program with monthly self-inspections reported to the COR.
C.4 All personnel shall pass facility access screening. No security clearance is required.

SECTION L — INSTRUCTIONS TO OFFERORS
L.1 Proposals are due no later than 30 days after issuance, submitted electronically via SAM.gov as a single PDF not exceeding 25 pages.
L.2 Volume I (Technical) shall include: (a) technical approach, (b) management and staffing plan identifying the on-site supervisor, (c) quality control plan, (d) past performance: three references for similar services within the last 3 years.
L.3 Volume II (Price) shall include a firm-fixed monthly price and a price breakdown by task area.
L.4 Offerors shall complete and return Attachment 1 (Representations and Certifications), Attachment 2 (Past Performance Questionnaire, sent directly by references), and Attachment 3 (Wage Determination acknowledgment).

SECTION M — EVALUATION
M.1 Award will be made on a best-value tradeoff basis considering: technical approach, management/staffing, past performance, and price. Technical factors combined are significantly more important than price.
M.2 The Government intends to award without discussions.

This is a total small business set-aside under NAICS 561730. Estimated award value $85,000/year, base plus two option years. Subcontracting is permitted; the limitations on subcontracting in FAR 52.219-14 apply.`;

async function main() {
  const db = await getDb();
  const existing = await db.select().from(schema.organizations).limit(1);
  if (existing.length) {
    console.log("already seeded:", existing[0].name);
    return;
  }
  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: "My Company",
      samStatus: "none",
      capabilities: "project management, facilities maintenance coordination, subcontractor management",
    })
    .returning();
  console.log("seeded entity:", org.name, org.id);

  const deadline = new Date(Date.now() + 30 * 86_400_000);
  const [opp] = await db
    .insert(schema.opportunities)
    .values({
      orgId: org.id,
      source: "manual",
      sourceId: "demo-grounds-maintenance",
      title: "Grounds Maintenance and Facility Support Services (demo)",
      agency: "General Services Administration — Field Office Campus",
      noticeType: "Solicitation",
      postedDate: new Date().toISOString().slice(0, 10),
      responseDeadline: deadline,
      naicsCode: "561730",
      setAside: "Total Small Business Set-Aside",
      description: DEMO_RFP,
      awardCeiling: 85000,
      active: true,
    })
    .returning();
  const [pursuit] = await db
    .insert(schema.pursuits)
    .values({ orgId: org.id, opportunityId: opp.id, stage: "drafting", pursuitMode: "prime_with_subs" })
    .returning();
  console.log("seeded demo RFP + pursuit:", pursuit.id);
}

main().then(() => process.exit(0));
