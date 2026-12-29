// Proposal DOCX (PRD §14). This is also the Google Docs path: upload to Drive
// and it opens as a native Google Doc.
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { loadProposalPackage, exportableSections, exportFileBase } from "@/lib/export";
import { REQ_CATEGORY_LABELS, REQ_STATUS_LABELS } from "@/lib/workspace";

export const dynamic = "force-dynamic";

/** Minimal markdown → docx paragraphs: #/##/### headings, -/* bullets, plain text. Enough
 * for AI drafts; anything fancier survives as literal text the user can restyle in Docs/Word. */
function mdParagraphs(md: string): Paragraph[] {
  const out: Paragraph[] = [];
  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const h = line.match(/^(#{1,3})\s+(.*)/);
    if (h) {
      out.push(
        new Paragraph({
          text: h[2],
          heading: h[1].length === 1 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
          spacing: { before: 200, after: 100 },
        })
      );
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)/);
    if (bullet) {
      out.push(new Paragraph({ text: bullet[1], bullet: { level: 0 }, spacing: { after: 60 } }));
      continue;
    }
    out.push(new Paragraph({ text: line, spacing: { after: 120 } }));
  }
  return out;
}

function cell(text: string, bold = false): TableCell {
  return new TableCell({
    children: [new Paragraph({ children: [new TextRun({ text, bold, size: 18 })] })],
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
  });
}

export async function GET(_req: Request, { params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const pkg = await loadProposalPackage(pursuitId);
  if (!pkg) return new Response("Not found", { status: 404 });
  const { org, opp } = pkg;

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      children: [new TextRun({ text: opp.title, bold: true, size: 48 })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 2400, after: 300 },
    }),
    new Paragraph({
      text: `Proposal of ${org.legalName || org.name}${org.uei ? ` · UEI ${org.uei}` : ""}`,
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
    }),
    new Paragraph({
      text: `${opp.agency ?? ""}${opp.responseDeadline ? ` · Response due ${opp.responseDeadline.toLocaleDateString()}` : ""}`,
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
    }),
    new Paragraph({
      text: `Prepared ${new Date().toLocaleDateString()}`,
      alignment: AlignmentType.CENTER,
    }),
  ];

  let firstSection = true;
  for (const s of exportableSections(pkg)) {
    children.push(
      new Paragraph({
        text: s.title,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 300, after: 150 },
        // docx has no pageBreakAfter — break before the first section ends the title page
        pageBreakBefore: firstSection,
      })
    );
    firstSection = false;
    children.push(...mdParagraphs(s.content ?? ""));
  }

  if (pkg.requirements.length) {
    children.push(
      new Paragraph({
        text: "Appendix — Compliance Matrix",
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 300, after: 150 },
        pageBreakBefore: true,
      })
    );
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: ["#", "Requirement", "Source", "Category", "Type", "Status"].map((h) => cell(h, true)),
          }),
          ...pkg.requirements.map(
            (r, i) =>
              new TableRow({
                children: [
                  cell(`R-${i + 1}`),
                  cell(r.text),
                  cell(r.sourceRef ?? ""),
                  cell(REQ_CATEGORY_LABELS[r.category] ?? r.category),
                  cell(r.mandatory ? "must" : "should"),
                  cell(REQ_STATUS_LABELS[r.status] ?? r.status),
                ],
              })
          ),
        ],
      })
    );
  }

  if (pkg.attachments.length) {
    children.push(
      new Paragraph({
        text: "Appendix — Attachments Checklist",
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 300, after: 150 },
      })
    );
    for (const a of pkg.attachments) {
      children.push(
        new Paragraph({
          text: `${a.status === "ready" ? "☑" : "☐"} ${a.name}${a.required ? "" : " (optional)"}${a.note ? ` — ${a.note}` : ""}`,
          spacing: { after: 60 },
        })
      );
    }
  }

  const doc = new Document({
    creator: org.legalName || org.name,
    title: opp.title,
    sections: [{ children }],
  });
  const buffer = await Packer.toBuffer(doc);

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${exportFileBase(opp)}-proposal.docx"`,
    },
  });
}
