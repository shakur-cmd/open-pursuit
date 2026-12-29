// Attachments tab (PRD §6): required forms/documents checklist. Seeded by
// requirement extraction; the app stores no binaries — the note says where each file lives.
import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getWorkspace } from "@/lib/workspace";
import { addAttachment, updateAttachment, deleteAttachment } from "@/lib/proposal-actions";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

const STATUS_LABELS: Record<string, string> = {
  missing: "Missing",
  in_progress: "In progress",
  ready: "Ready",
  na: "N/A",
};

const STATUS_STYLES: Record<string, string> = {
  missing: "bg-red-50 text-danger",
  in_progress: "bg-warn-soft text-warn",
  ready: "bg-accent-soft text-accent",
  na: "bg-black/5 text-black/40",
};

export default async function AttachmentsTab({ params }: { params: Promise<{ pursuitId: string }> }) {
  const { pursuitId } = await params;
  const { pursuit, org } = await getWorkspace(pursuitId);
  const db = await getDb();
  const items = await db
    .select()
    .from(schema.attachmentItems)
    .where(eq(schema.attachmentItems.pursuitId, pursuit.id))
    .orderBy(schema.attachmentItems.createdAt);

  const required = items.filter((i) => i.required && i.status !== "na");
  const ready = required.filter((i) => i.status === "ready");

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>Readiness</SectionTitle>
        {items.length === 0 ? (
          <p className="text-sm text-black/60">
            Nothing tracked yet. Run extraction on the{" "}
            <Link href={`/workspace/${pursuit.id}/requirements`} className="underline">Requirements tab</Link> — required
            forms named in the notice land here — or add items below.
          </p>
        ) : (
          <p className="text-sm">
            <span className={`font-semibold ${ready.length === required.length ? "text-accent" : ""}`}>
              {ready.length} of {required.length}
            </span>{" "}
            required attachments ready. The app stores no files — use the note to record where each one lives
            (Drive, folder, email).
          </p>
        )}
      </Card>

      {items.map((item) => (
        <Card key={item.id}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">
                {item.name}
                <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${item.required ? "bg-red-50 text-danger" : "bg-black/5 text-black/60"}`}>
                  {item.required ? "required" : "optional"}
                </span>
                <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${STATUS_STYLES[item.status] ?? "bg-black/5"}`}>
                  {STATUS_LABELS[item.status] ?? item.status}
                </span>
              </p>
              {item.description && <p className="mt-0.5 text-sm text-black/60">{item.description}</p>}
            </div>
            <form action={deleteAttachment.bind(null, item.id, pursuit.id)}>
              <button className="text-xs text-black/40 hover:text-danger">remove</button>
            </form>
          </div>
          <form
            key={`${item.status}|${item.note}`}
            action={updateAttachment.bind(null, item.id, pursuit.id)}
            className="mt-2 flex flex-wrap items-center gap-2"
          >
            <select name="status" defaultValue={item.status} className={inputCls}>
              {Object.entries(STATUS_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <input
              name="note"
              defaultValue={item.note ?? ""}
              placeholder="where it lives / what's left to do"
              className={`${inputCls} min-w-64 flex-1`}
            />
            <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Save</button>
          </form>
        </Card>
      ))}

      <Card>
        <SectionTitle>Add attachment</SectionTitle>
        <form action={addAttachment.bind(null, org.id, pursuit.id)} className="flex flex-wrap items-center gap-2">
          <input name="name" required placeholder="attachment / form name" className={`${inputCls} min-w-64 flex-1`} />
          <input name="description" placeholder="description" className={`${inputCls} min-w-48`} />
          <select name="required" className={inputCls}>
            <option value="true">required</option>
            <option value="false">optional</option>
          </select>
          <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Add</button>
        </form>
      </Card>
    </div>
  );
}
