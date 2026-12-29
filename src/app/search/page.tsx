// Search & Matches (PRD §7): sync sources, filter, triage via match cards.
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import { syncGrants, syncSam, saveSearch, runSavedSearch, rescoreAll } from "@/lib/actions";
import { Card, SectionTitle, MatchCard } from "@/components/ui";
import { SOURCES } from "@/lib/sources";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1.5 text-sm";

export default async function Search({ searchParams }: { searchParams: Promise<{ rec?: string; source?: string; error?: string }> }) {
  const { rec, source, error } = await searchParams;
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const db = await getDb();

  const conditions = [eq(schema.opportunities.orgId, org.id)];
  if (rec) conditions.push(eq(schema.opportunities.recommendation, rec));
  if (source) conditions.push(eq(schema.opportunities.source, source));

  const opps = await db
    .select()
    .from(schema.opportunities)
    .where(and(...conditions))
    .orderBy(desc(schema.opportunities.fitScore))
    .limit(100);

  const searches = await db.select().from(schema.savedSearches).where(eq(schema.savedSearches.orgId, org.id));

  async function doGrantsSync(fd: FormData) {
    "use server";
    const o = await getActiveOrg();
    if (!o) return;
    await syncGrants(o.id, String(fd.get("keyword") ?? ""));
  }
  async function doSamSync(fd: FormData) {
    "use server";
    const o = await getActiveOrg();
    if (!o) return;
    try {
      await syncSam(o.id, {
        title: String(fd.get("keyword") ?? "") || undefined,
        ncode: String(fd.get("ncode") ?? "") || undefined,
        state: String(fd.get("state") ?? "") || undefined,
      });
    } catch (e) {
      redirect(`/search?error=${encodeURIComponent(e instanceof Error ? e.message : "SAM sync failed")}`);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded border border-danger/30 bg-red-50 px-3 py-2 text-sm text-danger">{error}</div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <SectionTitle>Pull from Grants.gov (no key needed)</SectionTitle>
          <form action={doGrantsSync} className="flex gap-2">
            <input name="keyword" placeholder="keyword, e.g. facilities maintenance" className={`${inputCls} flex-1`} />
            <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">Sync</button>
          </form>
        </Card>
        <Card>
          <SectionTitle>Pull from SAM.gov (uses daily budget)</SectionTitle>
          <form action={doSamSync} className="flex flex-wrap gap-2">
            <input name="keyword" placeholder="title keyword" className={`${inputCls} flex-1 min-w-32`} />
            <input name="ncode" placeholder="NAICS" className={`${inputCls} w-24`} />
            <input name="state" placeholder="state" maxLength={2} className={`${inputCls} w-16`} />
            <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">Sync</button>
          </form>
          {!org.samApiKey && (
            <p className="mt-2 text-xs text-warn">No SAM.gov API key — add one in <a href="/settings" className="underline">Settings</a>.</p>
          )}
        </Card>
      </div>

      <Card>
        <SectionTitle>Saved searches</SectionTitle>
        <div className="flex flex-wrap items-center gap-2">
          {searches.map((s) => (
            <form
              key={s.id}
              action={async () => {
                "use server";
                await runSavedSearch(s.id);
              }}
            >
              <button className="rounded border border-black/20 px-2 py-1 text-sm hover:bg-black/5" title={JSON.stringify(s.params)}>
                ▶ {s.name} <span className="text-black/40">({s.source})</span>
              </button>
            </form>
          ))}
          <form action={saveSearch.bind(null, org.id)} className="flex flex-wrap gap-2">
            <input name="name" placeholder="name" className={`${inputCls} w-28`} required />
            <select name="source" className={inputCls}>
              {Object.values(SOURCES).map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
            <input name="keyword" placeholder="keyword" className={`${inputCls} w-36`} />
            <input name="ncode" placeholder="NAICS" className={`${inputCls} w-20`} />
            <input name="state" placeholder="ST" maxLength={2} className={`${inputCls} w-14`} />
            <button className="rounded border border-black/20 px-2 py-1 text-sm hover:bg-black/5">+ Save</button>
          </form>
        </div>
      </Card>

      <div className="flex items-center justify-between">
        <div className="flex flex-wrap gap-2 text-sm">
          <FilterLink href="/search" label="All" active={!rec && !source} />
          {["prime", "prime_with_subs", "partner", "watch", "no_bid"].map((r) => (
            <FilterLink key={r} href={`/search?rec=${r}`} label={r.replace(/_/g, " ")} active={rec === r} />
          ))}
          {Object.values(SOURCES).map((s) => (
            <FilterLink key={s.id} href={`/search?source=${s.id}`} label={s.label.split(" (")[0]} active={source === s.id} />
          ))}
        </div>
        <form
          action={async () => {
            "use server";
            const o = await getActiveOrg();
            if (o) await rescoreAll(o.id);
          }}
        >
          <button className="rounded border border-black/20 px-2 py-1 text-sm hover:bg-black/5">Re-score all</button>
        </form>
      </div>

      {opps.length === 0 ? (
        <Card><p className="text-sm text-black/60">No opportunities match. Run a sync above.</p></Card>
      ) : (
        <div className="grid gap-3">{opps.map((o) => <MatchCard key={o.id} opp={o} />)}</div>
      )}
    </div>
  );
}

function FilterLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <a href={href} className={`rounded px-2 py-1 ${active ? "bg-accent text-white" : "border border-black/20 hover:bg-black/5"}`}>
      {label}
    </a>
  );
}
