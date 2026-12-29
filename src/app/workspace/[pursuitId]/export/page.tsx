// Export tab (PRD §7, §14): Google-Docs-first package + DOCX/PDF/XLSX secondaries,
// with a readiness gate summary so nothing half-baked ships silently.
import Link from "next/link";
import { getWorkspace } from "@/lib/workspace";
import { loadProposalPackage, exportableSections, packageMarkdown } from "@/lib/export";
import { Card, SectionTitle } from "@/components/ui";
import { CopyMarkdownButton } from "./copy-button";

export const dynamic = "force-dynamic";

export default async function ExportTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit } = await getWorkspace(pursuitId);
  const pkg = (await loadProposalPackage(pursuit.id))!;

  const drafted = exportableSections(pkg);
  const undrafted = pkg.sections.filter((s) => !s.content);
  const unapproved = drafted.filter((s) => s.status !== "approved");
  const openFlags = pkg.sections.reduce((n, s) => n + s.flags.length, 0);
  const mandatory = pkg.requirements.filter((r) => r.mandatory && r.status !== "na");
  const unaddressed = mandatory.filter((r) => r.status !== "addressed");
  const attachmentsMissing = pkg.attachments.filter((a) => a.required && a.status !== "ready" && a.status !== "na");
  const gates: Array<[boolean, string, string]> = [
    [drafted.length > 0, `${drafted.length} sections have content`, "No section has content yet"],
    [
      pkg.sections.length > 0 && undrafted.length === 0,
      "Every outline section is drafted",
      pkg.sections.length === 0
        ? "No proposal outline exists yet"
        : `${undrafted.length} outline sections have no draft yet (they'd be silently missing from the package)`,
    ],
    [
      drafted.length > 0 && unapproved.length === 0,
      "All drafted sections approved",
      drafted.length === 0 ? "No drafted sections are available to approve" : `${unapproved.length} drafted sections not approved yet`,
    ],
    [openFlags === 0, "No open draft flags", `${openFlags} unresolved draft flags (unsupported claims / missing facts)`],
    [
      mandatory.length > 0 && unaddressed.length === 0,
      `All ${mandatory.length} mandatory requirements addressed`,
      mandatory.length === 0
        ? "No mandatory requirements have been extracted or entered"
        : `${unaddressed.length} of ${mandatory.length} mandatory requirements not addressed`,
    ],
    [attachmentsMissing.length === 0, "All required attachments ready", `${attachmentsMissing.length} required attachments not ready`],
  ];
  const ready = gates.every(([ok]) => ok);

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>Readiness</SectionTitle>
        <ul className="space-y-1 text-sm">
          {gates.map(([ok, okMsg, badMsg], i) => (
            <li key={i} className={ok ? "text-accent" : "text-warn"}>
              {ok ? "✓" : "⚠"} {ok ? okMsg : badMsg}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-black/50">
          {ready
            ? "Package looks export-ready. Human approval remains the final gate — read the export before it goes anywhere official."
            : "You can export a working copy anytime; the flags above are what still blocks a submission-grade package."}
        </p>
      </Card>

      <Card>
        <SectionTitle>Google Docs (primary)</SectionTitle>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>
            <a href={`/api/export/${pursuit.id}/docx`} className="text-accent underline">
              Download the proposal DOCX
            </a>{" "}
            ({drafted.length} sections + compliance matrix and attachments appendices)
          </li>
          <li>
            Upload it to <a href="https://drive.google.com" target="_blank" rel="noreferrer" className="underline">drive.google.com</a> (or
            drag into a Drive folder) — Drive converts DOCX to a native Google Doc on open.
          </li>
          <li>Share/edit there; re-export and re-upload after workspace changes.</li>
        </ol>
        <p className="mt-2 text-xs text-black/50">
          Prefer clipboard? <CopyMarkdownButton markdown={packageMarkdown(pkg)} /> and paste into any Doc — headings
          and the matrix table carry over.
        </p>
      </Card>

      <Card>
        <SectionTitle>Secondary formats</SectionTitle>
        <ul className="space-y-2 text-sm">
          <li>
            <a href={`/api/export/${pursuit.id}/docx`} className="text-accent underline">Proposal DOCX</a>
            <span className="text-black/50"> — Word/Google Docs</span>
          </li>
          <li>
            <a href={`/api/export/${pursuit.id}/xlsx`} className="text-accent underline">Compliance matrix XLSX</a>
            <span className="text-black/50"> — matrix + attachments + budget sheets</span>
          </li>
          <li>
            <Link href={`/print/${pursuit.id}`} className="text-accent underline">Print view</Link>
            <span className="text-black/50"> — browser Print → “Save as PDF” for the PDF package</span>
          </li>
        </ul>
      </Card>

      <Card>
        <SectionTitle>What&apos;s next</SectionTitle>
        <p className="text-sm text-black/60">
          The <Link href={`/workspace/${pursuit.id}/submission`} className="underline">Submission Walkthrough</Link> maps
          each exported piece to the portal field it belongs in. Submission itself always happens in the official portal.
        </p>
      </Card>
    </div>
  );
}
