// Drafts tab (PRD §7): section-by-section drafting from approved sources,
// with citations ([R-n], [LIB: title], [SUB: name]) and unsupported-claim flags.
import Link from "next/link";
import { and, count, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getWorkspace, getSections, SECTION_KINDS, SECTION_STATUS_LABELS } from "@/lib/workspace";
import { runSectionDraft, saveSectionContent, setSectionStatus, clearSectionFlag } from "@/lib/proposal-actions";
import { aiEnabled } from "@/lib/ai";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<string, string> = {
  planned: "bg-black/5 text-black/60",
  drafted: "bg-blue-50 text-blue-800",
  in_review: "bg-warn-soft text-warn",
  approved: "bg-accent-soft text-accent",
  blocked: "bg-red-50 text-danger",
};

export default async function DraftsTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, org } = await getWorkspace(pursuitId);
  const canAi = await aiEnabled();
  const db = await getDb();
  const sections = await getSections(pursuit.id);
  const [{ total: approvedLib }] = await db
    .select({total:count()})
    .from(schema.contentItems)
    .where(and(eq(schema.contentItems.orgId, org.id), eq(schema.contentItems.approved, true)));

  if (sections.length === 0) {
    return (
      <Card>
        <p className="text-sm text-black/60">
          No sections yet — build the{" "}
          <Link href={`/workspace/${pursuit.id}/outline`} className="underline">outline</Link> first.
        </p>
      </Card>
    );
  }

  const drafted = sections.filter((s) => s.content).length;

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>Drafting progress</SectionTitle>
        <p className="text-sm text-black/60">
          {drafted} of {sections.length} sections drafted · {approvedLib} approved library items available as
          source material{approvedLib === 0 && (
            <>
              {" "}
              — <Link href="/library" className="underline">add and approve content</Link> so drafts can cite your
              real material
            </>
          )}
          . Drafts cite sources inline: [R-n] requirements, [LIB: title] library items, [SUB: name] subcontractor
          answers. [NEEDS: …] marks facts you must supply.
        </p>
      </Card>

      {sections.map((s) => (
        <Card key={s.id} className="scroll-mt-4" id={s.id}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-medium">
              {s.title}
              <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{SECTION_KINDS[s.kind] ?? s.kind}</span>
              <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${STATUS_STYLES[s.status] ?? "bg-black/5"}`}>
                {SECTION_STATUS_LABELS[s.status] ?? s.status}
              </span>
            </p>
            {canAi ? (
              <form action={runSectionDraft.bind(null, s.id, pursuit.id)}>
                <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">
                  {s.content ? "Redraft with AI" : "Draft with AI"}
                </button>
              </form>
            ) : (
              <p className="text-sm text-black/50">AI provider required to draft.</p>
            )}
          </div>

          {s.blockedReason && (
            <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-danger">Blocked: {s.blockedReason}</p>
          )}

          {s.flags.length > 0 && (
            <div className="mt-2 space-y-1">
              {s.flags.map((f) => (
                <div key={f} className="flex items-start justify-between gap-2 rounded bg-warn-soft px-2 py-1 text-xs text-warn">
                  <span>⚑ {f}</span>
                  <form action={clearSectionFlag.bind(null, s.id, pursuit.id, f)}>
                    <button className="underline">resolved</button>
                  </form>
                </div>
              ))}
            </div>
          )}

          {s.content ? (
            <details className="mt-3" open>
              <summary className="cursor-pointer text-xs text-black/50">Draft (click to collapse)</summary>
              {/* Keyed on the content itself: remounts after a redraft/save (fresh defaultValue)
                  but NOT when adjacent forms (status, flags) bump updatedAt — those must not
                  discard typed-but-unsaved edits. */}
              <form key={`${s.content.length}:${s.content.slice(0, 48)}`} action={saveSectionContent.bind(null, s.id, pursuit.id)} className="mt-2 space-y-2">
                <textarea
                  name="content"
                  rows={Math.min(24, Math.max(8, s.content.split("\n").length + 2))}
                  defaultValue={s.content}
                  className="w-full rounded border border-black/20 p-2 font-mono text-sm"
                />
                <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Save edits</button>
              </form>
            </details>
          ) : (
            <p className="mt-2 text-sm text-black/50">
              Not drafted yet.{s.outline && <> Planned coverage:</>}
            </p>
          )}
          {!s.content && s.outline && (
            <pre className="mt-1 whitespace-pre-wrap font-sans text-sm text-black/60">{s.outline}</pre>
          )}

          <form action={setSectionStatus.bind(null, s.id, pursuit.id)} className="mt-3 flex flex-wrap items-center gap-2 border-t border-black/5 pt-2 text-sm">
            <select name="status" defaultValue={s.status} key={s.status} className="rounded border border-black/20 px-2 py-1 text-xs">
              {Object.entries(SECTION_STATUS_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <input
              name="blockedReason"
              defaultValue={s.blockedReason ?? ""}
              placeholder="if blocked: what's missing (sub input, company docs…)"
              className="min-w-64 flex-1 rounded border border-black/20 px-2 py-1 text-xs"
            />
            <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">Set status</button>
          </form>
        </Card>
      ))}
    </div>
  );
}
