// Spreadsheet export (PRD §14): compliance matrix + attachments + budget workbook.
import ExcelJS from "exceljs";
import { loadProposalPackage, exportFileBase } from "@/lib/export";
import { REQ_CATEGORY_LABELS, REQ_STATUS_LABELS } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const pkg = await loadProposalPackage(pursuitId);
  if (!pkg) return new Response("Not found", { status: 404 });

  const wb = new ExcelJS.Workbook();
  wb.creator = pkg.org.legalName || pkg.org.name;

  const matrix = wb.addWorksheet("Compliance Matrix");
  matrix.columns = [
    { header: "#", key: "id", width: 6 },
    { header: "Requirement", key: "text", width: 80 },
    { header: "Source", key: "source", width: 12 },
    { header: "Category", key: "category", width: 16 },
    { header: "Type", key: "type", width: 8 },
    { header: "Owner", key: "owner", width: 12 },
    { header: "Status", key: "status", width: 12 },
    { header: "Response section", key: "section", width: 28 },
    { header: "Notes", key: "notes", width: 40 },
  ];
  matrix.getRow(1).font = { bold: true };
  const sectionTitle = (id: string | null) => pkg.sections.find((s) => s.id === id)?.title ?? "";
  pkg.requirements.forEach((r, i) => {
    matrix.addRow({
      id: `R-${i + 1}`,
      text: r.text,
      source: r.sourceRef ?? "",
      category: REQ_CATEGORY_LABELS[r.category] ?? r.category,
      type: r.mandatory ? "must" : "should",
      owner: r.owner ?? "",
      status: REQ_STATUS_LABELS[r.status] ?? r.status,
      section: sectionTitle(r.proposalSectionId),
      notes: r.notes ?? "",
    });
  });
  matrix.getColumn("text").alignment = { wrapText: true, vertical: "top" };
  matrix.getColumn("notes").alignment = { wrapText: true, vertical: "top" };

  if (pkg.attachments.length) {
    const att = wb.addWorksheet("Attachments");
    att.columns = [
      { header: "Attachment", key: "name", width: 50 },
      { header: "Required", key: "required", width: 10 },
      { header: "Status", key: "status", width: 12 },
      { header: "Note", key: "note", width: 50 },
    ];
    att.getRow(1).font = { bold: true };
    for (const a of pkg.attachments) {
      att.addRow({ name: a.name, required: a.required ? "yes" : "optional", status: a.status, note: a.note ?? "" });
    }
  }

  if (pkg.budget.length) {
    const bud = wb.addWorksheet("Budget");
    bud.columns = [
      { header: "Line", key: "label", width: 40 },
      { header: "Kind", key: "kind", width: 14 },
      { header: "Amount ($)", key: "amount", width: 14 },
      { header: "Notes", key: "notes", width: 50 },
    ];
    bud.getRow(1).font = { bold: true };
    for (const l of pkg.budget) bud.addRow({ label: l.label, kind: l.kind, amount: l.amount, notes: l.notes ?? "" });
    const totalRow = bud.addRow({ label: "TOTAL", amount: pkg.budget.reduce((s, l) => s + l.amount, 0) });
    totalRow.font = { bold: true };
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${exportFileBase(pkg.opp)}-compliance-matrix.xlsx"`,
    },
  });
}
