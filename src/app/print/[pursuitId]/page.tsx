// Print-ready proposal view (PRD §14 PDF path): browser Print → Save as PDF.
// Lives outside the workspace layout so no app chrome reaches the paper.
import { notFound } from "next/navigation";
import { loadProposalPackage, exportableSections } from "@/lib/export";
import { REQ_CATEGORY_LABELS, REQ_STATUS_LABELS } from "@/lib/workspace";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

export default async function PrintView({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const pkg = await loadProposalPackage(pursuitId);
  if (!pkg) notFound();
  const { org, opp } = pkg;
  const sections = exportableSections(pkg);

  return (
    <div className="mx-auto max-w-3xl bg-white p-10 text-[15px] leading-relaxed text-black print:p-0">
      <PrintButton />
      <div className="flex min-h-[60vh] flex-col items-center justify-center text-center" style={{ pageBreakAfter: "always" }}>
        <h1 className="text-3xl font-bold">{opp.title}</h1>
        <p className="mt-6">Proposal of {org.legalName || org.name}{org.uei ? ` · UEI ${org.uei}` : ""}</p>
        <p className="mt-2 text-black/70">{opp.agency}</p>
        {opp.responseDeadline && <p className="mt-2 text-black/70">Response due {opp.responseDeadline.toLocaleDateString()}</p>}
        <p className="mt-2 text-black/70">Prepared {new Date().toLocaleDateString()}</p>
      </div>

      {sections.map((s) => (
        <section key={s.id} style={{ breakInside: "avoid-page" }}>
          <h2 className="mt-8 border-b border-black/20 pb-1 text-xl font-semibold">{s.title}</h2>
          <div className="mt-3 whitespace-pre-wrap">{s.content}</div>
        </section>
      ))}

      {pkg.requirements.length > 0 && (
        <section style={{ pageBreakBefore: "always" }}>
          <h2 className="mt-8 border-b border-black/20 pb-1 text-xl font-semibold">Appendix — Compliance Matrix</h2>
          <table className="mt-3 w-full border-collapse text-xs">
            <thead>
              <tr>
                {["#", "Requirement", "Source", "Category", "Type", "Status"].map((h) => (
                  <th key={h} className="border border-black/30 p-1.5 text-left">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pkg.requirements.map((r, i) => (
                <tr key={r.id}>
                  <td className="border border-black/30 p-1.5">R-{i + 1}</td>
                  <td className="border border-black/30 p-1.5">{r.text}</td>
                  <td className="border border-black/30 p-1.5">{r.sourceRef}</td>
                  <td className="border border-black/30 p-1.5">{REQ_CATEGORY_LABELS[r.category] ?? r.category}</td>
                  <td className="border border-black/30 p-1.5">{r.mandatory ? "must" : "should"}</td>
                  <td className="border border-black/30 p-1.5">{REQ_STATUS_LABELS[r.status] ?? r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {pkg.attachments.length > 0 && (
        <section>
          <h2 className="mt-8 border-b border-black/20 pb-1 text-xl font-semibold">Appendix — Attachments Checklist</h2>
          <ul className="mt-3 space-y-1">
            {pkg.attachments.map((a) => (
              <li key={a.id}>
                {a.status === "ready" ? "☑" : "☐"} {a.name}
                {!a.required && " (optional)"}
                {a.note && <span className="text-black/60"> — {a.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
