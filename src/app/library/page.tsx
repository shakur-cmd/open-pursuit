// Content Library (PRD §7): reusable, approvable organization content.
// Guardrail: only APPROVED items are fed to AI drafting.
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import {
  addContentItem,
  updateContentItem,
  setContentApproved,
  deleteContentItem,
} from "@/lib/proposal-actions";
import { CONTENT_KINDS } from "@/lib/workspace";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

export default async function Library() {
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const db = await getDb();
  const items = await db
    .select()
    .from(schema.contentItems)
    .where(eq(schema.contentItems.orgId, org.id))
    .orderBy(desc(schema.contentItems.updatedAt));

  const approved = items.filter((i) => i.approved).length;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Content Library — {org.name}</h1>
        <p className="mt-1 text-sm text-black/60">
          {items.length} items · {approved} approved. Only approved items feed AI proposal drafts — approval is the
          human gate that makes generated claims traceable.
        </p>
      </div>

      <Card>
        <SectionTitle>Add content</SectionTitle>
        <form action={addContentItem.bind(null, org.id)} className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <input name="title" required placeholder="title (e.g. Corporate overview, J. Doe resume)" className={`${inputCls} min-w-72 flex-1`} />
            <select name="kind" className={inputCls}>
              {Object.entries(CONTENT_KINDS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <input name="tags" placeholder="tags, comma-separated" className={inputCls} />
          </div>
          <textarea
            name="body"
            rows={4}
            required
            placeholder="The content itself — paste boilerplate, a past performance write-up, a resume, a case study…"
            className="w-full rounded border border-black/20 p-2 text-sm"
          />
          <label className="flex items-center gap-2 text-sm text-black/60">
            <input type="checkbox" name="approved" /> approved for use in drafts
          </label>
          <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">Add to library</button>
        </form>
      </Card>

      {items.map((item) => (
        <Card key={item.id}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">
                {item.title}
                <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{CONTENT_KINDS[item.kind] ?? item.kind}</span>
                <span
                  className={`ml-2 rounded px-1.5 py-0.5 text-xs ${
                    item.approved ? "bg-accent-soft text-accent" : "bg-warn-soft text-warn"
                  }`}
                >
                  {item.approved ? "approved" : "not approved"}
                </span>
              </p>
              {item.tags.length > 0 && (
                <p className="mt-1 flex flex-wrap gap-1">
                  {item.tags.map((t) => (
                    <span key={t} className="rounded bg-black/5 px-1.5 py-0.5 text-xs">{t}</span>
                  ))}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <form action={setContentApproved.bind(null, item.id, !item.approved)}>
                <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">
                  {item.approved ? "Revoke approval" : "Approve"}
                </button>
              </form>
              <form action={deleteContentItem.bind(null, item.id)}>
                <button className="text-xs text-black/40 hover:text-danger">remove</button>
              </form>
            </div>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm text-black/80">{item.body.length > 400 ? `${item.body.slice(0, 400)}…` : item.body}</p>
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-black/50">Edit</summary>
            <form action={updateContentItem.bind(null, item.id)} className="mt-2 space-y-2">
              <div className="flex flex-wrap gap-2">
                <input name="title" defaultValue={item.title} required className={`${inputCls} min-w-72 flex-1`} />
                <select name="kind" defaultValue={item.kind} className={inputCls}>
                  {Object.entries(CONTENT_KINDS).map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
                <input name="tags" defaultValue={item.tags.join(", ")} className={inputCls} />
              </div>
              <textarea name="body" rows={6} defaultValue={item.body} required className="w-full rounded border border-black/20 p-2 text-sm" />
              <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Save changes</button>
            </form>
          </details>
        </Card>
      ))}
    </div>
  );
}
