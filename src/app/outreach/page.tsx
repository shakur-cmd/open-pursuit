// Outreach Center (PRD §7): turn work packages into clear subcontractor asks,
// track due dates, and normalize whatever comes back into proposal inputs.
import { pastDue } from "@/lib/due-date";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { getActiveOrg } from "@/lib/active-org";
import { createOutreach, setOutreachStatus, intakeResponse } from "@/lib/actions";
import { aiEnabled, RESPONSE_TOPICS, type OutreachKind } from "@/lib/ai";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

const inputCls = "rounded border border-black/20 px-2 py-1 text-sm";

const KIND_LABELS: Record<string, string> = {
  email: "Intro email",
  phone_script: "Phone script",
  voicemail: "Voicemail script",
  followup: "Follow-up email",
  question_packet: "Question packet",
};

const TOPIC_LABELS: Record<string, string> = {
  capability_fit: "Capability fit",
  past_performance: "Past performance",
  staffing: "Staffing",
  pricing: "Pricing",
  certifications: "Certifications",
  insurance_bonding: "Insurance/bonding",
  availability: "Availability",
  risks: "Risks",
};

export default async function Outreach({
  searchParams,
}: {
  searchParams: Promise<{ sub?: string; opp?: string; pkg?: string }>;
}) {
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const params = await searchParams;
  const canAi = await aiEnabled();
  const db = await getDb();

  // Active only — unreviewed discovery prospects are not outreach targets yet.
  const bench = (
    await db.select().from(schema.subcontractors).where(eq(schema.subcontractors.orgId, org.id))
  ).filter((s) => s.status === "active");
  const requests = await db
    .select({ req: schema.outreachRequests, sub: schema.subcontractors })
    .from(schema.outreachRequests)
    .innerJoin(schema.subcontractors, eq(schema.outreachRequests.subcontractorId, schema.subcontractors.id))
    .where(eq(schema.outreachRequests.orgId, org.id))
    .orderBy(desc(schema.outreachRequests.createdAt));
  const responses = await db
    .select({ resp: schema.subResponses, sub: schema.subcontractors })
    .from(schema.subResponses)
    .innerJoin(schema.subcontractors, eq(schema.subResponses.subcontractorId, schema.subcontractors.id))
    .where(eq(schema.subResponses.orgId, org.id))
    .orderBy(desc(schema.subResponses.createdAt));
  const packages = params.opp
    ? await db.select().from(schema.workPackages).where(and(eq(schema.workPackages.opportunityId, params.opp),eq(schema.workPackages.orgId,org.id)))
    : [];

  const generate = async (fd: FormData) => {
    "use server";
    await createOutreach(
      String(fd.get("orgId")),
      String(fd.get("subcontractorId")),
      String(fd.get("kind")) as OutreachKind,
      String(fd.get("opportunityId")) || null,
      String(fd.get("workPackageId")) || null,
      String(fd.get("dueDate")) || null
    );
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Outreach Center — {org.name}</h1>

      <Card>
        <SectionTitle>Generate an ask</SectionTitle>
        {bench.length === 0 ? (
          <p className="text-sm text-black/60">
            No subcontractors yet — <Link href="/bench" className="underline">build your bench</Link> first.
          </p>
        ) : !canAi ? (
          <p className="text-sm text-black/50">Configure an AI provider in Settings to generate outreach.</p>
        ) : (
          <form action={generate} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="orgId" value={org.id} />
            <input type="hidden" name="opportunityId" value={params.opp ?? ""} />
            <select name="subcontractorId" required defaultValue={bench.some(s=>s.id===params.sub) ? params.sub : ""} className={inputCls}>
              <option value="" disabled>Select an active subcontractor</option>
              {bench.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select name="kind" className={inputCls}>
              {Object.entries(KIND_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            {packages.length > 0 ? (
              <select name="workPackageId" defaultValue={params.pkg} className={inputCls}>
                <option value="">whole opportunity</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            ) : (
              <input type="hidden" name="workPackageId" value="" />
            )}
            <label className="flex items-center gap-1 text-sm text-black/60">
              due
              <input type="date" name="dueDate" className={inputCls} />
            </label>
            <button className="rounded bg-accent px-3 py-1 text-sm text-white">Generate</button>
            {params.opp && (
              <span className="text-xs text-black/50">
                for <Link href={`/opportunities/${params.opp}`} className="underline">this opportunity</Link>
              </span>
            )}
          </form>
        )}
      </Card>

      <Card>
        <SectionTitle>Log what came back</SectionTitle>
        {bench.length === 0 ? (
          <p className="text-sm text-black/60">Add subcontractors first.</p>
        ) : (
          <form action={intakeResponse.bind(null, org.id)} className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <select name="subcontractorId" className={inputCls}>
                {bench.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <select name="channel" className={inputCls}>
                <option value="notes">call notes</option>
                <option value="transcript">transcript</option>
                <option value="email">email</option>
              </select>
              <select name="outreachRequestId" className={inputCls}>
                <option value="">not tied to a request</option>
                {requests
                  .filter(({ req }) => req.status === "sent" || req.status === "draft")
                  .map(({ req, sub }) => (
                    <option key={req.id} value={req.id}>
                      {sub.name} — {KIND_LABELS[req.kind] ?? req.kind}
                    </option>
                  ))}
              </select>
            </div>
            <textarea
              name="rawInput"
              rows={4}
              required
              placeholder="Paste call notes, a transcript, or an email. AI sorts it into structured answers and flags what's still missing."
              className="w-full rounded border border-black/20 p-2 text-sm"
            />
            <button className="rounded bg-accent px-3 py-1 text-sm text-white" disabled={!canAi}>
              {canAi ? "Intake & extract" : "AI provider required"}
            </button>
          </form>
        )}
      </Card>

      {requests.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-black/50">Open asks</h2>
          {requests.map(({ req, sub }) => (
            <Card key={req.id}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-medium">
                  {sub.name}
                  <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{KIND_LABELS[req.kind] ?? req.kind}</span>
                  <span
                    className={`ml-2 rounded px-1.5 py-0.5 text-xs ${
                      req.status === "responded"
                        ? "bg-accent-soft text-accent"
                        : req.status === "declined"
                          ? "bg-red-50 text-danger"
                          : req.dueDate && pastDue(req.dueDate)
                            ? "bg-warn-soft text-warn"
                            : "bg-black/5"
                    }`}
                  >
                    {req.status === "sent" && req.dueDate && pastDue(req.dueDate) ? "overdue" : req.status}
                  </span>
                </p>
                <p className="text-xs text-black/50">
                  {req.dueDate && `due ${req.dueDate}`} · {req.createdAt.toLocaleDateString()}
                </p>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-black/60">Show text</summary>
                <pre className="mt-2 whitespace-pre-wrap rounded bg-black/[.03] p-3 text-sm">{req.content}</pre>
              </details>
              {(req.status === "draft" || req.status === "sent") && (
                <div className="mt-2 flex gap-2">
                  {req.status === "draft" && (
                    <form action={setOutreachStatus.bind(null, req.id, "sent")}>
                      <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">Mark sent</button>
                    </form>
                  )}
                  <form action={setOutreachStatus.bind(null, req.id, "declined")}>
                    <button className="rounded border border-black/20 px-2 py-1 text-xs hover:bg-black/5">They declined</button>
                  </form>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {responses.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-black/50">Responses & gaps</h2>
          {responses.map(({ resp, sub }) => (
            <Card key={resp.id}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-medium">
                  {sub.name}
                  <span className="ml-2 rounded bg-black/5 px-1.5 py-0.5 text-xs">{resp.channel}</span>
                </p>
                <p className="text-xs text-black/50">{resp.createdAt.toLocaleDateString()}</p>
              </div>
              {resp.extracted && Object.keys(resp.extracted).length > 0 && (
                <dl className="mt-2 space-y-1 text-sm">
                  {Object.entries(resp.extracted).map(([topic, answer]) => (
                    <div key={topic}>
                      <dt className="text-xs font-medium text-black/50">{TOPIC_LABELS[topic] ?? topic}</dt>
                      <dd>{answer}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {resp.gaps.length > 0 && (
                <p className="mt-2 text-xs text-warn">
                  Still missing: {resp.gaps.map((g) => TOPIC_LABELS[g] ?? g).join(", ")}
                </p>
              )}
              {resp.gaps.length === 0 && (
                <p className="mt-2 text-xs text-accent">All {RESPONSE_TOPICS.length} topics covered.</p>
              )}
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-black/40">Raw input</summary>
                <pre className="mt-1 whitespace-pre-wrap rounded bg-black/[.03] p-2 text-xs">{resp.rawInput}</pre>
              </details>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
