// Email digest via Resend's plain HTTP API (no SDK dependency).
// Key/recipient resolve from app_settings first, then env — same pattern as discovery.ts.

import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { OrgSyncResult } from "@/lib/sync-core";

async function getSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key));
  return row?.value ?? null;
}

export async function getNotifyConfig() {
  return {
    // "||" not "??": an empty placeholder line in .env must count as unset.
    resendKey: (await getSetting("notify.resendKey")) || process.env.RESEND_API_KEY || null,
    to: (await getSetting("notify.email")) || process.env.DIGEST_EMAIL || null,
    from: (await getSetting("notify.from")) || process.env.RESEND_FROM || "Grant Assistant <onboarding@resend.dev>",
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

interface DigestOpp {
  title: string;
  url: string | null;
  agency: string | null;
  fitScore: number | null;
  responseDeadline: Date | null;
  scoreBreakdown?: unknown;
  aiSummary?: string | null;
}

// Triage urgent deadlines before discovery volume can consume the daily budget.
export function triageCandidates<T extends { id: string; responseDeadline: Date | null }>(newMatches: T[], deadlines: T[]) {
  return [...new Map([...deadlines.slice().sort((a,b) => (a.responseDeadline?.getTime() ?? Infinity) - (b.responseDeadline?.getTime() ?? Infinity)), ...newMatches].map(o => [o.id, o])).values()];
}

// Only the analyst's explicit review decision earns space in the email.
// Unknown or legacy assessments stay in the application until triaged.
export function worthReviewing(o: DigestOpp) {
  return (o.scoreBreakdown as { emailDecision?: string } | null)?.emailDecision === "review" && !!o.aiSummary?.trim() && !o.aiSummary.startsWith("⚠");
}

// Show the notice and the analyst's reasoning, without conflicting keyword-score boilerplate.
function oppLine(o: DigestOpp) {
  const deadline = o.responseDeadline ? ` | due ${o.responseDeadline.toISOString().slice(0, 10)}` : " | deadline unknown";
  const url = o.url && /^https?:\/\//i.test(o.url) ? o.url : null;
  const title = url ? `<a href="${esc(url).replace(/"/g, "&quot;")}">${esc(o.title)}</a>` : esc(o.title);
  return `<li><strong>${title}</strong>${o.agency ? ` | ${esc(o.agency)}` : ""}${deadline}<p>${esc(((o.scoreBreakdown as { emailReason?: string } | null)?.emailReason ?? o.aiSummary)?.slice(0, 650) ?? "Analysis unavailable; eligibility is unknown.")}</p></li>`;
}

export function buildDigestHtml(results: OrgSyncResult[], extraHtml = "", now = new Date()): { subject: string; html: string; notable: boolean; notificationKey: string } {
  const parts: string[] = [], signals: unknown[] = [];
  let selected = 0, errors = 0;
  for (const r of results) {
    const deadlines = r.upcomingDeadlines.filter(worthReviewing).sort((a,b) => (a.responseDeadline?.getTime() ?? Infinity) - (b.responseDeadline?.getTime() ?? Infinity));
    const candidates = [...deadlines, ...[...r.newMatches, ...r.amended].filter(worthReviewing).sort((a,b) => (b.fitScore ?? 0) - (a.fitScore ?? 0))];
    const unique = candidates.filter((o,i) => candidates.findIndex(x => x.url === o.url && x.title === o.title) === i);
    const picks = unique.slice(0, Math.max(0, 3-selected)); selected += picks.length; errors += r.errors.length;
    // Wording drift from a fresh model pass is not a new business event.
    signals.push({ org: r.org.name, picks: picks.map(o => ({ title: o.title, url: o.url, due: o.responseDeadline, urgent: !!o.responseDeadline && o.responseDeadline.getTime() - now.getTime() <= 86400_000 })), errors: r.errors.slice().sort() });
    parts.push(`<h2>${esc(r.org.name)}</h2>`);
    if (picks.length) parts.push(`<p>Review these notices before deciding to pursue. Analyst assessments are not verified eligibility.</p><ol>${picks.map(oppLine).join("")}</ol>`);
    if (unique.length > picks.length) parts.push(`<p>${unique.length-picks.length} additional candidates remain in the application.</p>`);

    if (r.errors.length) parts.push(`<p>Agent maintenance: ${r.errors.map(esc).join("; ")}. Discovery coverage is incomplete; this is not a request for you to debug it.</p>`);
  }
  return {
    subject: `Grant/RFP: ${selected ? `${selected} notice${selected === 1 ? "" : "s"} to review` : extraHtml ? "proposal workspace ready" : errors ? "discovery coverage reduced" : "nothing to review"}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:640px">${parts.join("\n")}${extraHtml}</div>`,
    notable: selected > 0 || errors > 0 || !!extraHtml,
    notificationKey: JSON.stringify({ signals, workspace: extraHtml }),
  };
}

// Unchanged errors/results get a weekly reminder; persist only after confirmed acceptance.
export function shouldNotify(fingerprint: string, previous: { fingerprint: string; at: string } | null, now = new Date()) {
  return !previous || previous.fingerprint !== fingerprint || !Number.isFinite(Date.parse(previous.at)) || now.getTime() - Date.parse(previous.at) >= 7 * 86400_000;
}

export async function sendEmail(subject: string, html: string): Promise<{ sent: boolean; detail: string }> {
  const cfg = await getNotifyConfig();
  if (!cfg.resendKey) return { sent: false, detail: "No Resend API key configured (app_settings notify.resendKey or RESEND_API_KEY)" };
  if (!cfg.to) return { sent: false, detail: "No recipient configured (app_settings notify.email or DIGEST_EMAIL)" };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: cfg.from, to: [cfg.to], subject, html }),
  });
  if (!res.ok) return { sent: false, detail: `Resend ${res.status}: ${await res.text()}` };
  return { sent: true, detail: `sent to ${cfg.to}` };
}
