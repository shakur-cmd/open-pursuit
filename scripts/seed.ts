import { getDb, schema } from "../src/db";

const clauses = [
  "Describe how a second import of the same records will avoid duplicates.",
  "Explain how a staff member will refresh the report independently after handoff.",
];

async function main() {
  const db = await getDb();
  // A partial example would make the next run believe setup already succeeded.
  const id = await db.transaction(async tx => {
    const [existing] = await tx.select({ id: schema.organizations.id }).from(schema.organizations).limit(1);
    if (existing) return;

    const [{ id: orgId }] = await tx.insert(schema.organizations).values({
      name: "Sample Studio (demo)",
      capabilities: "Data integration, reporting and staff training",
    }).returning();
    const now = new Date();
    const [{ id: opportunityId }] = await tx.insert(schema.opportunities).values({
      orgId,
      source: "manual",
      sourceId: "demo-reporting",
      title: "Community grant reporting pilot (demo)",
      agency: "Fictional Community Fund",
      noticeType: "Solicitation",
      postedDate: now.toISOString().slice(0, 10),
      responseDeadline: new Date(now.getTime() + 30 * 86_400_000),
      description: [
        "Fictional exercise. No real submission is possible.",
        "Our team combines grant reports from separate spreadsheets every month. We want one repeatable refresh.",
        ...clauses.map((text, i) => "Section " + (i + 1) + ". " + text),
        "Attachment A. Include a sample reconciliation report with invented data.",
      ].join("\n\n"),
    }).returning();
    const [{ id: pursuitId }] = await tx.insert(schema.pursuits).values({
      orgId, opportunityId, stage: "drafting", pursuitMode: "prime",
    }).returning();
    const [{ id: proposalSectionId }] = await tx.insert(schema.proposalSections).values({
      orgId, pursuitId, title: "Monthly refresh", source: "manual", kind: "technical_approach",
      status: "drafted",
      content: "We will match on grant ID and reporting month, update existing rows and reject missing IDs. We will run the same input twice and compare record counts and totals.\n\nFor handoff, we will give staff a checklist and observe a staff member refreshing a new month without assistance. The operator will compare the result with the original spreadsheet before publishing.",
    }).returning();
    await tx.insert(schema.requirements).values(clauses.map((text, i) => ({
      orgId, opportunityId, proposalSectionId, text, sortOrder: i,
      source: "manual", sourceRef: "Section " + (i + 1), category: "technical",
      owner: "Project lead", status: i === 0 ? "addressed" : "in_progress",
    })));
    await tx.insert(schema.attachmentItems).values({
      orgId, pursuitId, source: "manual", name: "Attachment A · Sample reconciliation report",
    });
    return pursuitId;
  });
  console.log(id ? `Demo ready at /workspace/${id}/matrix` : "An entity already exists. No demo added.");
}

main().then(() => process.exit(0));
