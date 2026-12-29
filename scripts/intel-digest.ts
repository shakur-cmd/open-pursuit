// Morning intelligence pass (runs after daily-sync).
// Uses the local Claude Code CLI (subscription — no API key) to:
//   1. write a "win angle" for each new match (stored in aiSummary),
//   2. tune discovery: propose at most one new saved search per day,
//   3. append learnings to .rfp-learning.log, which is fed back into the next
//      pass — the loop that makes finding (and later filling out) grants
//      improve with every iteration,
//   4. send the daily digest email.
// Manual run: bun scripts/intel-digest.ts
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

if (existsSync(".env") && typeof process.loadEnvFile === "function" && !process.versions.bun) process.loadEnvFile(".env");

const LEARNING_FILE = ".rfp-learning.log";
const MAX_MATCHES = 25;

interface IntelOutput {
  winAngles: Array<{ id: string; angle: string; decision: "review" | "skip" | "watch" | "unknown" }>;
  newSearch?: { source: string; name: string; keyword?: string; ncode?: string; state?: string } | null;
  searchUpdates?: Array<{ id: string; keyword?: string; ncode?: string; state?: string; reason: string }>;
  insights: string[];
}

interface DraftOutput {
  sections: Array<{ kind: string; title: string; outline: string; content: string }>;
}

const SECTION_KINDS = new Set([
  "executive_summary", "technical_approach", "management_approach", "staffing_plan",
  "subcontractor_management", "quality_control", "risk_management", "transition",
  "past_performance", "pricing_narrative", "custom",
]);

function callClaudeRaw(prompt: string): string {
  const res = spawnSync("claude", ["-p", "--output-format", "text"], {
    input: prompt,
    encoding: "utf8",
    timeout: 10 * 60 * 1000,
    maxBuffer: 10 * 1024 * 1024,
    env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: "grant-intel" },
  });
  if (res.status !== 0) throw new Error(`claude CLI failed (${res.status}): ${res.stderr?.slice(0, 500)}`);
  return res.stdout.trim();
}

function extractJson<T>(text: string, check: (v: T) => boolean): T {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error(`claude returned no JSON: ${text.slice(0, 300)}`);
  const parsed = JSON.parse(json) as T;
  if (!check(parsed)) throw new Error("claude JSON missing fields");
  return parsed;
}

function callClaude(prompt: string): IntelOutput {
  return extractJson<IntelOutput>(callClaudeRaw(prompt), (v) => Array.isArray(v.winAngles) && Array.isArray(v.insights));
}

async function main() {
  const { getDb, schema } = await import("../src/db");
  const { buildDigestHtml, sendEmail, shouldNotify, triageCandidates } = await import("../src/lib/notify");
  const { SOURCES } = await import("../src/lib/sources");
  const { and, eq, gte, lte, inArray, desc } = await import("drizzle-orm");
  const db = await getDb();

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) return console.log("[intel] no org");
  const since = new Date(Date.now() - 26 * 3600_000);

  // Today's new matches + deadline alerts (written by daily-sync).
  const alerts = await db.select().from(schema.alerts).where(and(eq(schema.alerts.orgId, org.id), gte(schema.alerts.createdAt, since)));
  const matchIds = [...new Set(alerts.filter((a) => a.kind === "new_match").map((a) => a.opportunityId).filter((x): x is string => !!x))];
  const newMatches = matchIds.length
    ? await db.select().from(schema.opportunities).where(inArray(schema.opportunities.id, matchIds))
    : [];
  const currentPursuits = await db.select().from(schema.pursuits).where(eq(schema.pursuits.orgId, org.id));
  const pursuedIds = new Set(currentPursuits.map(p => p.opportunityId));
  // Deadline alerts are emitted once by sync; reload the live window so a
  // previously alerted notice can still surface when it becomes urgent.
  const deadlineRows = await db.select().from(schema.opportunities).where(and(
    eq(schema.opportunities.orgId, org.id),
    eq(schema.opportunities.active, true),
    gte(schema.opportunities.responseDeadline, new Date()),
    lte(schema.opportunities.responseDeadline, new Date(Date.now() + 7 * 86400_000))
  ));
  const deadlines = deadlineRows.filter(o => pursuedIds.has(o.id) || (o.fitScore ?? 0) >= 60);

  let extraHtml = "";
  const analysisCandidates = triageCandidates(newMatches, deadlines);
  const triageErrors: string[] = analysisCandidates.length > MAX_MATCHES ? ["Triage capacity reached; additional notices remain unreviewed in the application. Deadlines are checked first."] : [];
  if (analysisCandidates.length) {
    // Learning signal: what the organization pursued, and past insights.
    const pursuits = currentPursuits;
    const pursuedOpps = pursuits.length
      ? await db.select().from(schema.opportunities).where(inArray(schema.opportunities.id, pursuits.map((p) => p.opportunityId)))
      : [];
    const searches = await db.select().from(schema.savedSearches).where(eq(schema.savedSearches.orgId, org.id));
    const learningLog = existsSync(LEARNING_FILE) ? readFileSync(LEARNING_FILE, "utf8").split("\n").slice(-80).join("\n") : "(empty — first pass)";

    const prompt = `You are the daily intelligence pass of a government contracting/grants assistant for this small business:
Org: ${org.name} | capabilities: ${org.capabilities ?? "n/a"} | NAICS: ${(org.naicsCodes ?? []).join(",") || "n/a"} | certifications: ${(org.certifications ?? []).join(",") || "none"} | home state: ${org.homeState ?? "n/a"} | service states: ${(org.serviceStates ?? []).join(",") || "n/a"} | max contract value: ${org.maxContractValue ?? "n/a"} | past performance: ${(org.pastPerformance ?? "n/a").slice(0, 400)}

NEW MATCHES AND UPCOMING DEADLINES TO TRIAGE (id | source | score | title | agency | deadline | description excerpt):
${analysisCandidates.slice(0, MAX_MATCHES).map((o) => `${o.id} | ${o.source} | ${o.fitScore} | ${o.title} | ${o.agency ?? ""} | ${o.responseDeadline?.toISOString().slice(0, 10) ?? ""} | ${(o.description ?? "").slice(0, 300)}`).join("\n") || "(none)"}

WHAT THE USER HAS ACTUALLY PURSUED (positive signal for tuning):
${pursuedOpps.map((o) => `- ${o.source} | ${o.naicsCode ?? ""} | ${o.title}`).join("\n") || "(nothing yet)"}

CURRENT SAVED SEARCHES (id | name | source | params):
${searches.map((s) => `${s.id} | ${s.name} | ${s.source} | ${JSON.stringify(s.params)}`).join("\n")}
AVAILABLE SOURCES: ${Object.keys(SOURCES).join(", ")} (samgov also accepts ncode + state params; keep SAM budget in mind — max ~6 samgov searches total)

ACCUMULATED LEARNING LOG (your own notes from previous passes):
${learningLog}

ELIGIBILITY CHECKS — do these yourself for every match, don't tell the user to check:
- Set-asides: if the notice text/set-aside implies SDVOSB/VOSB/8(a)/HUBZone/WOSB and the org lacks that certification, say so in the angle and recommend skip or partner-path (the scorer gates this too, but verify from the text).
- Sole-source / intent-to-award notices: mark as recompete intelligence only.
- Licensed-profession work (PE stamps, trades) outside the org's capabilities: recommend pass.

Reply with ONLY a JSON object, no markdown fences, shaped exactly:
{"winAngles":[{"id":"<opportunity id>","decision":"review|skip|watch|unknown","angle":"<2-3 sentences: why THIS org can win THIS one (or why to skip), concrete and specific — capability fit, eligibility verdict, competitive angle, first thing to do>"}],"newSearch":{"source":"...","name":"...","keyword":"...","ncode":"...","state":"..."} or null,"searchUpdates":[{"id":"<saved search id>","keyword":"...","ncode":"...","state":"...","reason":"<why this refinement>"}],"insights":["<1-3 short observations worth remembering for future passes: which sources/keywords/NAICS produce winnable matches, what to stop chasing, patterns in the user's pursuits>"]}
Rules: one winAngle per listed opportunity (use the exact ids). Decision is mandatory: review only for a concrete in-scope opportunity with a useful next step; skip for an identified disqualifier or irrelevant scope; watch for account/prime intelligence without an action now; unknown when evidence is insufficient. Scores and keyword overlaps are not proof of eligibility. Never invent certifications, clearance requirements, past performance or company capabilities. Distinguish explicit notice requirements from uncertainties. Begin each review angle with a specific next step, then why this business should consider it. No generic "research this" or unsupported win probabilities. Propose newSearch ONLY if the data clearly suggests an untapped keyword/NAICS/source; otherwise null. searchUpdates: act on your own past critiques in the learning log — refine params of existing searches (ids listed above); max 2 updates, only when the log/data justifies it; omitted params keep their current value; never update a search the user just created today. Never propose a duplicate of a current saved search.`;

    console.log(`[intel] asking Claude about ${Math.min(analysisCandidates.length, MAX_MATCHES)} matches...`);
    try {
      const out = callClaude(prompt);
      // 1. Win angles → aiSummary (only fill empty/failed ones; never clobber user content)
      let applied = 0;
      for (const wa of out.winAngles) {
        const opp = analysisCandidates.find((o) => o.id === wa.id);
        if (!opp || !wa.angle || !["review", "skip", "watch", "unknown"].includes(wa.decision)) continue;
        const scoreBreakdown = { ...(opp.scoreBreakdown as Record<string, unknown> ?? {}), emailDecision: wa.decision, emailReason: wa.angle };
        // Preserve an existing user/analyst summary; store the fresh decision separately.
        const aiSummary = opp.aiSummary && !opp.aiSummary.startsWith("⚠") ? opp.aiSummary : wa.angle;
        await db.update(schema.opportunities).set({ aiSummary, scoreBreakdown }).where(eq(schema.opportunities.id, wa.id));
        for (const copy of [...newMatches, ...deadlines]) if (copy.id === wa.id) { copy.aiSummary = aiSummary; copy.scoreBreakdown = scoreBreakdown; }
        applied++;
      }
      console.log(`[intel] win angles applied: ${applied}`);
      if (applied < Math.min(analysisCandidates.length, MAX_MATCHES)) triageErrors.push("Some notices could not be triaged; eligibility remains unknown.");
      // 2. Search tuning — at most one new search per day, validated
      if (out.newSearch?.source && SOURCES[out.newSearch.source]) {
        const params: Record<string, string> = {};
        for (const k of ["keyword", "ncode", "state"] as const) if (out.newSearch[k]) params[k] = String(out.newSearch[k]);
        const dup = searches.some((s) => s.source === out.newSearch!.source && JSON.stringify(s.params) === JSON.stringify(params));
        if (!dup && Object.keys(params).length) {
          await db.insert(schema.savedSearches).values({ orgId: org.id, name: `[auto] ${out.newSearch.name ?? "tuned search"}`, source: out.newSearch.source, params });
          console.log(`[intel] added saved search: ${out.newSearch.source} ${JSON.stringify(params)}`);
          out.insights.push(`Added saved search ${out.newSearch.source}:${JSON.stringify(params)} — watch whether it produces matches.`);
        }
      }
      // 2b. Self-tuning: act on its own critiques by refining existing searches (max 2/day)
      for (const upd of (out.searchUpdates ?? []).slice(0, 2)) {
        const target = searches.find((s) => s.id === upd.id);
        if (!target) continue;
        const createdToday = target.createdAt && Date.now() - new Date(target.createdAt).getTime() < 24 * 3600_000;
        if (createdToday && !target.name.startsWith("[auto]")) continue; // don't touch searches the user just made
        const params = { ...target.params };
        for (const k of ["keyword", "ncode", "state"] as const) if (upd[k] !== undefined && upd[k] !== null) params[k] = String(upd[k]);
        await db.update(schema.savedSearches).set({ params }).where(eq(schema.savedSearches.id, target.id));
        console.log(`[intel] refined search "${target.name}": ${JSON.stringify(params)} (${upd.reason})`);
        out.insights.push(`Refined search "${target.name}" → ${JSON.stringify(params)} because: ${upd.reason}`);
      }
      // 3. Learning log append — feeds the next pass
      if (out.insights.length) {
        appendFileSync(LEARNING_FILE, `\n## ${new Date().toISOString().slice(0, 10)}\n${out.insights.map((i) => `- ${i}`).join("\n")}\n`);
        // Learning stays in the project log, not in the morning email.
      }
    } catch (e) {
      triageErrors.push("Notice analysis unavailable; no new eligibility recommendation is established.");
      console.error("[intel] Claude pass failed, sending plain digest:", e instanceof Error ? e.message : e);
    }
  }

  // 3b. Pre-draft the Response Workspace for fresh pursuits (max 2/pass).
  // Invariant preserved: only pursuits with ZERO proposal sections get drafts —
  // AI never overwrites or appends to a workspace the user has touched.
  let predrafted: string[] = [];
  {
    const pursuits = currentPursuits;
    const candidates = [];
    for (const p of pursuits) {
      const [existing] = await db.select({ id: schema.proposalSections.id }).from(schema.proposalSections).where(eq(schema.proposalSections.pursuitId, p.id)).limit(1);
      if (!existing) candidates.push(p);
      if (candidates.length >= 2) break;
    }
    for (const p of candidates) {
      const [opp] = await db.select().from(schema.opportunities).where(eq(schema.opportunities.id, p.opportunityId));
      if (!opp) continue;
      const draftPrompt = `Draft the initial proposal skeleton for this pursuit. Business: ${org.name} — ${org.capabilities ?? ""}. Past performance: ${(org.pastPerformance ?? "").slice(0, 400)}. Certifications: ${(org.certifications ?? []).join(",") || "none"}.
Opportunity: ${opp.title} | ${opp.agency ?? ""} | ${opp.noticeType ?? ""} | set-aside: ${opp.setAside ?? "none"} | deadline: ${opp.responseDeadline?.toISOString().slice(0, 10) ?? "n/a"}
Description: ${(opp.description ?? "").slice(0, 2000)}
Win angle already identified: ${opp.aiSummary ?? "n/a"}

Produce 4-6 proposal sections. Allowed kinds: executive_summary, technical_approach, management_approach, staffing_plan, quality_control, risk_management, past_performance, pricing_narrative, custom.
Reply with ONLY JSON: {"sections":[{"kind":"...","title":"...","outline":"<bullet plan of what this section must cover, incl. any compliance requirements implied by the notice>","content":"<a solid first-draft in markdown, 150-400 words, specific to this opportunity and org; flag unknowns as [TODO: ...] rather than inventing facts>"}]}`;
      try {
        const draft = extractJson<DraftOutput>(callClaudeRaw(draftPrompt), (v) => Array.isArray(v.sections) && v.sections.length > 0);
        let order = 0;
        for (const s of draft.sections.slice(0, 8)) {
          await db.insert(schema.proposalSections).values({
            orgId: org.id,
            pursuitId: p.id,
            sortOrder: order++,
            kind: SECTION_KINDS.has(s.kind) ? s.kind : "custom",
            title: s.title?.slice(0, 200) || "Untitled section",
            outline: s.outline ?? null,
            content: s.content ?? null,
            status: "drafted",
            source: "ai",
          });
        }
        predrafted.push(opp.title);
        console.log(`[intel] pre-drafted ${draft.sections.length} sections for pursuit: ${opp.title}`);
      } catch (e) {
        console.error(`[intel] pre-draft failed for "${opp.title}":`, e instanceof Error ? e.message : e);
      }
    }
  }
  if (predrafted.length) {
    extraHtml += `<h3>Workspace pre-drafted</h3><ul>${predrafted.map((t) => `<li>${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")} — first-draft sections are waiting in the workspace</li>`).join("")}</ul>`;
  }

  // 4. Send the digest (this job owns the email; daily-sync runs with SKIP_DIGEST=1)
  const [run] = await db.select().from(schema.syncRuns).where(eq(schema.syncRuns.orgId, org.id)).orderBy(desc(schema.syncRuns.startedAt)).limit(1);
  const stats = (run?.stats ?? {}) as Record<string, number>;
  const digest = buildDigestHtml(
    [{
      org,
      searchesRun: stats.searchesRun ?? 0,
      searchesFailed: stats.searchesFailed ?? 0,
      fetched: stats.fetched ?? 0,
      errors: [...(run?.error ? run.error.split("\n") : []), ...triageErrors],
      newMatches,
      amended: [],
      upcomingDeadlines: deadlines,
    }],
    extraHtml
  );
  if (digest.notable || process.env.DIGEST_ALWAYS === "1") {
    const fingerprint = createHash("sha256").update(digest.notificationKey).digest("hex");
    const key = "notify.lastIntelDigest";
    const [prior] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key));
    let previous = null;
    try { previous = prior ? JSON.parse(prior.value) : null; } catch { /* Send once if old notification state is unreadable. */ }
    if (!shouldNotify(fingerprint, previous)) return console.log("[intel] unchanged report suppressed");
    const { sent, detail } = await sendEmail(digest.subject, digest.html);
    if (sent) await db.insert(schema.appSettings).values({ key, value: JSON.stringify({ fingerprint, at: new Date().toISOString() }) }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: JSON.stringify({ fingerprint, at: new Date().toISOString() }), updatedAt: new Date() } });
    console.log(sent ? `[intel] digest ${detail}` : `[intel] digest NOT sent: ${detail}`);
  } else {
    console.log("[intel] nothing notable — no digest sent");
  }
}

main().then(() => process.exit(0)).catch((e) => { console.error("[intel] fatal:", e); process.exit(1); });
