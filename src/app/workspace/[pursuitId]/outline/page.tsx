// Outline tab (PRD §7): the section plan the whole response hangs off.
import Link from "next/link";
import { getWorkspace, getRequirements, getSections, SECTION_KINDS, SECTION_STATUS_LABELS } from "@/lib/workspace";
import {
  runOutlineGeneration,
  addSection,
  updateSectionOutline,
  moveSection,
  deleteSection,
} from "@/lib/proposal-actions";
import { aiEnabled } from "@/lib/ai";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

export default async function OutlineTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, opp, org } = await getWorkspace(pursuitId);
  const canAi = await aiEnabled();
  const sections = await getSections(pursuit.id);
  const reqs = await getRequirements(opp.id, org.id);
  const linkedCount = (sectionId: string) => reqs.filter((r) => r.proposalSectionId === sectionId).length;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SectionTitle>Response outline</SectionTitle>
            <p className="text-sm text-black/60">
              {sections.length === 0
                ? "Generate the section plan from the notice and its requirements — drafting works section by section from here."
                : `${sections.length} sections. Regeneration replaces only undrafted AI sections; anything with content is kept.`}
              {reqs.length === 0 && (
                <>
                  {" "}
                  Extract <Link href={`/workspace/${pursuit.id}/requirements`} className="underline">requirements</Link> first for a
                  better outline.
                </>
              )}
            </p>
          </div>
          {canAi ? (
            <form action={runOutlineGeneration.bind(null, pursuit.id)}>
              <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">
                {sections.length ? "Regenerate outline" : "Generate outline with AI"}
              </button>
            </form>
          ) : (
            <p className="text-sm text-black/50">Configure an AI provider in Settings to generate the outline.</p>
          )}
        </div>
      </Card>

      {sections.map((s, i) => (
        <Card key={s.id}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">
                <span className="mr-2 text-black/40">{i + 1}.</span>
                {s.title}
                <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{SECTION_KINDS[s.kind] ?? s.kind}</span>
                <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{SECTION_STATUS_LABELS[s.status] ?? s.status}</span>
              </p>
              <p className="mt-0.5 text-xs text-black/50">
                {linkedCount(s.id)} requirements mapped ·{" "}
                <Link href={`/workspace/${pursuit.id}/matrix`} className="underline">map in matrix</Link> ·{" "}
                <Link href={`/workspace/${pursuit.id}/drafts#${s.id}`} className="underline">draft</Link>
              </p>
              {s.outline && <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-black/70">{s.outline}</pre>}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <form action={moveSection.bind(null, s.id, pursuit.id, "up")}>
                <button disabled={i === 0} className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5 disabled:opacity-30">↑</button>
              </form>
              <form action={moveSection.bind(null, s.id, pursuit.id, "down")}>
                <button disabled={i === sections.length - 1} className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5 disabled:opacity-30">↓</button>
              </form>
              <form action={deleteSection.bind(null, s.id, pursuit.id)}>
                <button className="px-2 py-1 text-xs text-black/40 hover:text-danger">remove</button>
              </form>
            </div>
          </div>
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-black/50">Edit title / planned coverage</summary>
            <form action={updateSectionOutline.bind(null, s.id, pursuit.id)} className="mt-2 space-y-2">
              <input name="title" defaultValue={s.title} required className={`${inputCls} w-full`} />
              <textarea
                name="outline"
                rows={4}
                defaultValue={s.outline ?? ""}
                placeholder="planned coverage bullets"
                className="w-full rounded border border-black/20 p-2 text-sm"
              />
              <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Save</button>
            </form>
          </details>
        </Card>
      ))}

      <Card>
        <SectionTitle>Add section manually</SectionTitle>
        <form action={addSection.bind(null, org.id, pursuit.id)} className="flex flex-wrap items-center gap-2">
          <input name="title" required placeholder="section title" className={`${inputCls} min-w-64 flex-1`} />
          <select name="kind" className={inputCls}>
            {Object.entries(SECTION_KINDS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
          <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Add</button>
        </form>
      </Card>
    </div>
  );
}
