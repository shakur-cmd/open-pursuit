import { and, desc, eq, lt } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import Link from "next/link";

export default async function Market() {
  const org = await getActiveOrg();
  if (!org) return <Link href="/onboarding">Create an entity to review past notices</Link>;
  const o = schema.opportunities;
  const past = await (await getDb()).select({id:o.id,title:o.title,agency:o.agency,deadline:o.responseDeadline,source:o.source})
    .from(o).where(and(eq(o.orgId,org.id),lt(o.responseDeadline,new Date())))
    .orderBy(desc(o.responseDeadline)).limit(50);
  return <section className="grid gap-3">
    <h1 className="text-2xl font-semibold">Market intelligence</h1>
    <p>Recent past deadlines for {org.name}. A listing shows what a buyer requested. Check the award before estimating actual spending.</p>
    {!past.length && <p>No past deadlines recorded.</p>}
    {past.map(p=><Link key={p.id} className="rounded bg-white p-4" href={`/opportunities/${p.id}`}>
      <strong className="text-accent">{p.title}</strong><br/>{p.agency} · {p.source} · {p.deadline?.toISOString().slice(0,10)} UTC
    </Link>)}
  </section>;
}
