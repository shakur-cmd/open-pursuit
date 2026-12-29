// Subcontractor Bench (PRD §7) — starts empty; manual add + CSV import now, automated discovery in Wave 2.
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import { addSubcontractor, importSubsCsv, setSubStatus, runDiscovery, deleteSubcontractor } from "@/lib/actions";
import { resolveSearchProvider } from "@/lib/discovery";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

export default async function Bench() {
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const db = await getDb();
  const all = await db
    .select()
    .from(schema.subcontractors)
    .where(eq(schema.subcontractors.orgId, org.id))
    .orderBy(desc(schema.subcontractors.createdAt));
  const prospects = all.filter((s) => s.status === "prospect");
  const bench = all.filter((s) => s.status !== "prospect");
  const canDiscover = (await resolveSearchProvider()) !== null;

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold">Subcontractor Bench — {org.name}</h1>
        <p className="text-sm text-black/50">{bench.length} on bench</p>
      </div>

      <Card>
        <SectionTitle>Add subcontractor</SectionTitle>
        <form action={addSubcontractor.bind(null, org.id)} className="grid gap-2 md:grid-cols-4">
          <input name="name" placeholder="company or person *" required className={inputCls} />
          <input name="contactName" placeholder="contact name" className={inputCls} />
          <input name="email" placeholder="email" className={inputCls} />
          <input name="phone" placeholder="phone" className={inputCls} />
          <input name="website" placeholder="website" className={inputCls} />
          <input name="state" placeholder="state (e.g. MD)" maxLength={2} className={inputCls} />
          <input name="naicsCodes" placeholder="NAICS, comma-separated" className={inputCls} />
          <input name="certifications" placeholder="certifications (8(a), WOSB…)" className={inputCls} />
          <input name="capabilities" placeholder="what they do, in plain words" className={`${inputCls} md:col-span-2`} />
          <input name="capabilityTags" placeholder="tags: hvac, landscaping…" className={inputCls} />
          <button className="rounded bg-accent px-3 py-1 text-sm text-white">Add to bench</button>
        </form>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-black/60">Import CSV</summary>
          <form action={importSubsCsv.bind(null, org.id)} className="mt-2 space-y-2">
            <p className="text-xs text-black/50">
              First row must be headers. Recognized: name (required), contactName, email, phone, website,
              state, capabilities, tags, naics, certifications, notes. Lists inside a cell can use ; or |.
            </p>
            <textarea
              name="csv"
              rows={5}
              placeholder={"name,email,state,tags\nExample Grounds LLC,office@example.com,MD,landscaping;snow removal"}
              className="w-full rounded border border-black/20 p-2 font-mono text-xs"
            />
            <button className="rounded border border-black/20 px-3 py-1 text-sm hover:bg-black/5">Import</button>
          </form>
        </details>
      </Card>

      <Card>
        <SectionTitle>Discover prospects</SectionTitle>
        {canDiscover ? (
          <form action={runDiscovery.bind(null, org.id)} className="flex flex-wrap items-center gap-2">
            <input name="keyword" placeholder="capability, e.g. commercial landscaping" required className={`${inputCls} w-72`} />
            <input name="state" placeholder="state" maxLength={2} defaultValue={org.homeState ?? ""} className={`${inputCls} w-20`} />
            <button className="rounded bg-accent px-3 py-1 text-sm text-white">Search the web</button>
            <span className="text-xs text-black/50">organic results only; each prospect keeps its source URL + date</span>
          </form>
        ) : (
          <p className="text-sm text-black/60">
            Automated discovery needs a Serper.dev key — add one in <Link href="/settings" className="underline">Settings</Link>.
            A Firecrawl key upgrades prospects from SERP snippets to extracted contact details.
          </p>
        )}
      </Card>

      {prospects.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-black/50">
            Prospects to review ({prospects.length})
          </h2>
          {prospects.map((sub) => (
            <Card key={sub.id} className="flex items-start justify-between gap-4 border-dashed">
              <div className="min-w-0">
                <p className="font-medium">
                  {sub.name}
                  {sub.state && <span className="ml-2 text-xs text-black/50">{sub.state}</span>}
                </p>
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-black/60">
                  {sub.email && <span>{sub.email}</span>}
                  {sub.phone && <span>{sub.phone}</span>}
                  {sub.website && (
                    <a href={sub.website} target="_blank" rel="noreferrer" className="underline">site ↗</a>
                  )}
                </p>
                {sub.capabilities && <p className="mt-1 text-sm text-black/70">{sub.capabilities}</p>}
                {sub.sourceUrl && (
                  <p className="mt-1 text-xs text-black/40">
                    found at <a href={sub.sourceUrl} target="_blank" rel="noreferrer" className="underline">{new URL(sub.sourceUrl).hostname}</a>
                    {sub.retrievedAt && ` · ${sub.retrievedAt.toLocaleDateString()}`}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <form action={setSubStatus.bind(null, sub.id, "active")}>
                  <button className="rounded bg-accent px-2 py-1 text-xs text-white">Add to bench</button>
                </form>
                <form action={deleteSubcontractor.bind(null, sub.id)}>
                  <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">Dismiss</button>
                </form>
              </div>
            </Card>
          ))}
        </div>
      )}

      {bench.length === 0 ? (
        <Card>
          <p className="text-sm text-black/60">
            Your bench is empty — and an empty bench is the biggest single drag on fit scores for
            prime-with-subs opportunities. Add people you already know first; automated discovery arrives in Wave 2.
          </p>
        </Card>
      ) : (
        bench.map((sub) => (
          <Card key={sub.id} className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="font-medium">
                {sub.name}
                {sub.state && <span className="ml-2 text-xs text-black/50">{sub.state}</span>}
                {sub.status !== "active" && (
                  <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{sub.status}</span>
                )}
              </p>
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-black/60">
                {sub.contactName && <span>{sub.contactName}</span>}
                {sub.email && <a href={`mailto:${sub.email}`} className="underline">{sub.email}</a>}
                {sub.phone && <span>{sub.phone}</span>}
                {sub.website && (
                  <a href={sub.website} target="_blank" rel="noreferrer" className="underline">site ↗</a>
                )}
              </p>
              {sub.capabilities && <p className="mt-1 text-sm text-black/70">{sub.capabilities}</p>}
              <p className="mt-1 flex flex-wrap gap-1">
                {sub.capabilityTags.map((t) => (
                  <span key={t} className="rounded bg-black/5 px-1.5 py-0.5 text-xs">{t}</span>
                ))}
                {sub.naicsCodes.map((n) => (
                  <span key={n} className="rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-800">NAICS {n}</span>
                ))}
                {sub.certifications.map((c) => (
                  <span key={c} className="rounded bg-accent-soft px-1.5 py-0.5 text-xs text-accent">{c}</span>
                ))}
              </p>
              {sub.sourceUrl && (
                <p className="mt-1 text-xs text-black/40">
                  discovered from <a href={sub.sourceUrl} className="underline">{new URL(sub.sourceUrl).hostname}</a>
                  {sub.retrievedAt && ` on ${sub.retrievedAt.toLocaleDateString()}`}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              {sub.status === "active" && <Link href={`/outreach?sub=${sub.id}`} className="text-sm text-accent underline">
                outreach
              </Link>}
              <form action={setSubStatus.bind(null, sub.id, sub.status === "inactive" ? "active" : "inactive")}>
                <button className="text-xs text-black/40 hover:text-black/70">
                  {sub.status === "inactive" ? "reactivate" : "deactivate"}
                </button>
              </form>
            </div>
          </Card>
        ))
      )}
    </div>
  );
}
