// Readiness checklist (PRD §7) — guides UEI/SAM/API-key/certification setup.
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import { setReadinessStatus } from "@/lib/actions";
import { READINESS_CHECKLIST, readinessProgress } from "@/lib/readiness";
import { Card } from "@/components/ui";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  na: "N/A",
};

export default async function Readiness() {
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const db = await getDb();
  const items = await db.select().from(schema.readinessItems).where(eq(schema.readinessItems.orgId, org.id));
  const byKey = new Map(items.map((i) => [i.key, i]));
  const progress = readinessProgress(items);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Readiness — {org.name}</h1>
        <p className="mt-1 text-sm text-black/60">
          {progress.done} of {progress.total} done. Official registration happens on the government
          sites — this tracks your progress and stores what you gather so it&apos;s never re-entered.
        </p>
      </div>
      {READINESS_CHECKLIST.map((def) => {
        const item = byKey.get(def.key);
        const status = item?.status ?? "todo";
        return (
          <Card key={def.key} className="flex items-start justify-between gap-4">
            <div>
              <p className={`font-medium ${status === "done" || status === "na" ? "text-black/40 line-through" : ""}`}>{def.label}</p>
              <p className="mt-0.5 text-sm text-black/60">{def.detail}</p>
              {def.link && (
                <a href={def.link} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-accent underline">
                  {def.link}
                </a>
              )}
            </div>
            <form
              action={async (fd: FormData) => {
                "use server";
                await setReadinessStatus(org.id, def.key, String(fd.get("status")));
              }}
              className="flex shrink-0 items-center gap-2"
            >
              {/* key remounts the select after a status change — React 19 resets the form to defaultValue post-action */}
              <select key={status} name="status" defaultValue={status} className="rounded border border-black/20 px-2 py-1 text-sm">
                {Object.entries(STATUS_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
              <button className="rounded border border-black/20 px-2 py-1 text-sm hover:bg-black/5">Set</button>
            </form>
          </Card>
        );
      })}
    </div>
  );
}
