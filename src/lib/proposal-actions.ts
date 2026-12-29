"use server";

// Phase 3 server actions: requirements, compliance matrix, content library,
// outline, drafting, budget (PRD §7 Response Workspace).

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getActiveOrg } from "@/lib/active-org";
import { getWorkspace, assertSubcontractor } from "@/lib/workspace";
import { getDb, schema } from "@/db";
import {
  complianceCheck,
  draftSection,
  evaluatorReview,
  extractRequirements,
  generateWalkthrough,
  suggestOutline,
} from "@/lib/proposal-ai";

function ws(pursuitId: string, tab: string) {
  return `/workspace/${pursuitId}/${tab}`;
}

// ——— Requirements + attachments extraction ———

export async function runRequirementExtraction(pursuitId: string) {
  const { db, pursuit, opp, org } = await getWorkspace(pursuitId);

  const { requirements, attachments } = await extractRequirements(opp);

  // Empty-result guard: a thin/flaky AI response must never wipe existing rows.
  if (requirements.length === 0) {
    await db.insert(schema.alerts).values({
      orgId: pursuit.orgId,
      kind: "workspace",
      message: `Extraction found no requirements in "${opp.title}" — existing rows kept. Is the notice text too thin?`,
      opportunityId: opp.id,
    });
    revalidatePath(ws(pursuitId, "requirements"));
    return;
  }

  // Re-extraction replaces prior AI rows; manual rows are untouched, and matrix
  // work (status/owner/notes/section link) carries over to re-extracted rows
  // whose text is unchanged.
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  await db.transaction(async db => {
    const [target] = await db.select().from(schema.pursuits).where(and(eq(schema.pursuits.id,pursuitId),eq(schema.pursuits.opportunityId,opp.id),eq(schema.pursuits.orgId,org.id))).for("update");
    if (!target) throw new Error("Pursuit unavailable");
    const oldAiRows = await db
      .select()
      .from(schema.requirements)
      .where(and(eq(schema.requirements.orgId,org.id), eq(schema.requirements.opportunityId, opp.id), eq(schema.requirements.source, "ai")));
    const oldByText = new Map(oldAiRows.map((r) => [norm(r.text), r]));
    await db
      .delete(schema.requirements)
      .where(and(eq(schema.requirements.orgId,org.id), eq(schema.requirements.opportunityId, opp.id), eq(schema.requirements.source, "ai")));
    let order = 0;
    for (const r of requirements) {
      const prior = oldByText.get(norm(r.text));
      await db.insert(schema.requirements).values({
        orgId: pursuit.orgId,
        opportunityId: opp.id,
        sourceRef: r.sourceRef || null,
        text: r.text,
        category: r.category,
        mandatory: r.mandatory,
        sortOrder: order++,
        status: prior?.status ?? "not_started",
        owner: prior?.owner ?? null,
        notes: prior?.notes ?? null,
        proposalSectionId: prior?.proposalSectionId ?? null,
      });
    }
    if (attachments.length) {
      const oldAtts = await db
        .select()
        .from(schema.attachmentItems)
        .where(and(eq(schema.attachmentItems.pursuitId, pursuitId), eq(schema.attachmentItems.source, "ai")));
      const oldAttByName = new Map(oldAtts.map((a) => [norm(a.name), a]));
      await db
        .delete(schema.attachmentItems)
        .where(and(eq(schema.attachmentItems.pursuitId, pursuitId), eq(schema.attachmentItems.source, "ai")));
      for (const a of attachments) {
        const prior = oldAttByName.get(norm(a.name));
        await db.insert(schema.attachmentItems).values({
          orgId: pursuit.orgId,
          pursuitId,
          name: a.name,
          description: a.description || null,
          required: a.required,
          status: prior?.status ?? "missing",
          note: prior?.note ?? null,
        });
      }
    }
    await db.insert(schema.alerts).values({
      orgId: pursuit.orgId,
      kind: "workspace",
      message: `Extracted ${requirements.length} requirements and ${attachments.length} attachments: ${opp.title}`,
      opportunityId: opp.id,
    });
  });
  revalidatePath(ws(pursuitId, "requirements"));
  revalidatePath(ws(pursuitId, "matrix"));
  revalidatePath(ws(pursuitId, "attachments"));
}

export async function addRequirement(orgId: string, oppId: string, pursuitId: string, formData: FormData) {
  const { db } = await getWorkspace(pursuitId, orgId, oppId);
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return;
  await db.insert(schema.requirements).values({
    orgId,
    opportunityId: oppId,
    text,
    sourceRef: String(formData.get("sourceRef") ?? "").trim() || null,
    category: String(formData.get("category") ?? "other"),
    mandatory: formData.get("mandatory") !== "false",
    source: "manual",
    sortOrder: 9999, // manual adds land at the end; extraction order rules the matrix
  });
  revalidatePath(ws(pursuitId, "requirements"));
  revalidatePath(ws(pursuitId, "matrix"));
}

export async function deleteRequirement(reqId: string, pursuitId: string) {
  const { db, opp, org } = await getWorkspace(pursuitId);
  await db.delete(schema.requirements).where(and(eq(schema.requirements.id, reqId), eq(schema.requirements.orgId, org.id), eq(schema.requirements.opportunityId, opp.id)));
  revalidatePath(ws(pursuitId, "requirements"));
  revalidatePath(ws(pursuitId, "matrix"));
}

/** Inline matrix-row update: status, owner, section link, notes — only fields present in the form. */
export async function updateRequirementRow(reqId: string, pursuitId: string, formData: FormData) {
  const { db, opp, org } = await getWorkspace(pursuitId);
  const updates: Record<string, unknown> = {};
  for (const k of ["status", "owner", "notes", "category"] as const) {
    const v = formData.get(k);
    if (v !== null) updates[k] = String(v).trim() || (k === "status" || k === "category" ? undefined : null);
  }
  if (formData.get("proposalSectionId") !== null) {
    // Schema has no FK here (sections table is defined later) — validate in app
    // code so a stale form can't persist a dangling or malformed id.
    const raw = String(formData.get("proposalSectionId")).trim();
    if (!raw) {
      updates.proposalSectionId = null;
    } else if (!/^[0-9a-f-]{36}$/i.test(raw)) {
      // non-uuid garbage: ignore rather than 500 on the uuid cast
    } else {
      const [section] = await db
        .select({ id: schema.proposalSections.id })
        .from(schema.proposalSections)
        .where(and(eq(schema.proposalSections.id, raw), eq(schema.proposalSections.pursuitId, pursuitId)));
      if (section) updates.proposalSectionId = section.id;
    }
  }
  if (formData.get("mandatory") !== null) updates.mandatory = formData.get("mandatory") === "true";
  // Drizzle throws "No values to set" when every value is undefined — drop them first.
  for (const [k, v] of Object.entries(updates)) if (v === undefined) delete updates[k];
  if (Object.keys(updates).length) {
    await db.update(schema.requirements).set(updates).where(and(eq(schema.requirements.id, reqId), eq(schema.requirements.orgId, org.id), eq(schema.requirements.opportunityId, opp.id)));
  }
  revalidatePath(ws(pursuitId, "matrix"));
  revalidatePath(ws(pursuitId, "requirements"));
}

// ——— Content library (PRD §7) ———

export async function addContentItem(orgId: string, formData: FormData) {
  const org = await getActiveOrg();
  if (!org || org.id !== orgId) throw new Error("Entity unavailable");
  const db = await getDb();
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!title || !body) return;
  await db.insert(schema.contentItems).values({
    orgId,
    title,
    body,
    kind: String(formData.get("kind") ?? "boilerplate"),
    tags: String(formData.get("tags") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    approved: formData.get("approved") === "on",
  });
  revalidatePath("/library");
}

export async function updateContentItem(itemId: string, formData: FormData) {
  const org = await getActiveOrg();
  if (!org) throw new Error("Entity unavailable");
  const db = await getDb();
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!title || !body) return;
  await db
    .update(schema.contentItems)
    .set({
      title,
      body,
      kind: String(formData.get("kind") ?? "boilerplate"),
      tags: String(formData.get("tags") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      updatedAt: new Date(),
    })
    .where(and(eq(schema.contentItems.id, itemId), eq(schema.contentItems.orgId, org.id)));
  revalidatePath("/library");
}

export async function setContentApproved(itemId: string, approved: boolean) {
  const org = await getActiveOrg();
  if (!org) throw new Error("Entity unavailable");
  const db = await getDb();
  await db
    .update(schema.contentItems)
    .set({ approved, updatedAt: new Date() })
    .where(and(eq(schema.contentItems.id, itemId), eq(schema.contentItems.orgId, org.id)));
  revalidatePath("/library");
}

export async function deleteContentItem(itemId: string) {
  const org = await getActiveOrg();
  if (!org) throw new Error("Entity unavailable");
  const db = await getDb();
  await db.delete(schema.contentItems).where(and(eq(schema.contentItems.id, itemId), eq(schema.contentItems.orgId, org.id)));
  revalidatePath("/library");
}

// ——— Outline (PRD §10 proposal outline generation) ———

export async function runOutlineGeneration(pursuitId: string) {
  const { db, pursuit, opp, org } = await getWorkspace(pursuitId);
  const reqs = await db
    .select()
    .from(schema.requirements)
    .where(eq(schema.requirements.opportunityId, opp.id))
    .orderBy(asc(schema.requirements.sortOrder), asc(schema.requirements.createdAt));

  const outline = await suggestOutline(opp, reqs, org);
  if (outline.length === 0) return; // thin/flaky AI response must never wipe sections

  await db.transaction(async db => {
    const [target] = await db.select().from(schema.pursuits).where(and(eq(schema.pursuits.id,pursuitId),eq(schema.pursuits.opportunityId,opp.id),eq(schema.pursuits.orgId,org.id))).for("update");
    if (!target) throw new Error("Pursuit unavailable");
    // Regeneration must never destroy work: replace only pristine AI sections —
    // no draft, never edited (edits flip source to manual), no status/owner/due-date set.
    const existing = await db
      .select()
      .from(schema.proposalSections)
      .where(eq(schema.proposalSections.pursuitId, pursuitId)).for("update");
    const removable = existing.filter(
      (s) => s.source === "ai" && !s.content && s.status === "planned" && !s.owner && !s.dueDate
    );
    for (const s of removable) {
      await db.delete(schema.proposalSections).where(and(eq(schema.proposalSections.id, s.id), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
      // Same dangling-link cleanup deleteSection does.
      await db
        .update(schema.requirements)
        .set({ proposalSectionId: null })
        .where(eq(schema.requirements.proposalSectionId, s.id));
    }
    const kept = existing.filter((s) => !removable.some((r) => r.id === s.id));
    const keptTitles = new Set(kept.map((s) => s.title.toLowerCase()));
    let order = kept.length ? Math.max(...kept.map((s) => s.sortOrder)) + 1 : 0;
    for (const s of outline) {
      if (keptTitles.has(s.title.toLowerCase())) continue; // don't duplicate a kept/drafted section
      keptTitles.add(s.title.toLowerCase()); // ...or a repeated title within one AI response
      await db.insert(schema.proposalSections).values({
        orgId: pursuit.orgId,
        pursuitId,
        sortOrder: order++,
        kind: s.kind,
        title: s.title,
        outline: s.outline || null,
      });
    }
  });
  revalidatePath(ws(pursuitId, "outline"));
  revalidatePath(ws(pursuitId, "drafts"));
  revalidatePath(ws(pursuitId, "matrix"));
}

export async function addSection(orgId: string, pursuitId: string, formData: FormData) {
  const { db } = await getWorkspace(pursuitId, orgId);
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  const existing = await db
    .select()
    .from(schema.proposalSections)
    .where(eq(schema.proposalSections.pursuitId, pursuitId));
  await db.insert(schema.proposalSections).values({
    orgId,
    pursuitId,
    sortOrder: existing.length ? Math.max(...existing.map((s) => s.sortOrder)) + 1 : 0,
    kind: String(formData.get("kind") ?? "custom"),
    title,
    outline: String(formData.get("outline") ?? "").trim() || null,
    source: "manual",
  });
  revalidatePath(ws(pursuitId, "outline"));
  revalidatePath(ws(pursuitId, "drafts"));
}

export async function updateSectionOutline(sectionId: string, pursuitId: string, formData: FormData) {
  const { db, org } = await getWorkspace(pursuitId);
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  await db
    .update(schema.proposalSections)
    .set({
      title,
      outline: String(formData.get("outline") ?? "").trim() || null,
      source: "manual", // user-curated now — outline regeneration must not remove it
      updatedAt: new Date(),
    })
    .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "outline"));
  revalidatePath(ws(pursuitId, "drafts"));
}

export async function moveSection(sectionId: string, pursuitId: string, direction: "up" | "down") {
  const { db, org } = await getWorkspace(pursuitId);
  const sections = await db
    .select()
    .from(schema.proposalSections)
    .where(eq(schema.proposalSections.pursuitId, pursuitId))
    .orderBy(asc(schema.proposalSections.sortOrder), asc(schema.proposalSections.createdAt));
  const i = sections.findIndex((s) => s.id === sectionId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i === -1 || j < 0 || j >= sections.length) return;
  // Renumber the whole list — seeded rows can share sortOrder, where a pairwise swap is a no-op.
  const reordered = [...sections];
  [reordered[i], reordered[j]] = [reordered[j], reordered[i]];
  for (let k = 0; k < reordered.length; k++) {
    if (reordered[k].sortOrder !== k) {
      await db.update(schema.proposalSections).set({ sortOrder: k }).where(and(eq(schema.proposalSections.id, reordered[k].id), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
    }
  }
  revalidatePath(ws(pursuitId, "outline"));
  revalidatePath(ws(pursuitId, "drafts"));
}

export async function deleteSection(sectionId: string, pursuitId: string) {
  const { db, opp, org } = await getWorkspace(pursuitId);
  await db.delete(schema.proposalSections).where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  // Unlink matrix rows that pointed here (no FK — cross-checked in app code).
  await db
    .update(schema.requirements)
    .set({ proposalSectionId: null })
    .where(and(eq(schema.requirements.proposalSectionId, sectionId), eq(schema.requirements.opportunityId,opp.id),eq(schema.requirements.orgId,org.id)));
  revalidatePath(ws(pursuitId, "outline"));
  revalidatePath(ws(pursuitId, "drafts"));
  revalidatePath(ws(pursuitId, "matrix"));
}

// ——— Drafting (PRD §10 draft section generation) ———

export async function runSectionDraft(sectionId: string, pursuitId: string) {
  const { db, pursuit, opp, org } = await getWorkspace(pursuitId);
  const [section] = await db
    .select()
    .from(schema.proposalSections)
    .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  if (!section) return;

  const [requirements, library, subs, allResponses, packages, oppRequests] = await Promise.all([
    db
      .select()
      .from(schema.requirements)
      .where(eq(schema.requirements.opportunityId, opp.id))
      .orderBy(asc(schema.requirements.sortOrder), asc(schema.requirements.createdAt)),
    db
      .select()
      .from(schema.contentItems)
      .where(and(eq(schema.contentItems.orgId, org.id), eq(schema.contentItems.approved, true))),
    db.select().from(schema.subcontractors).where(eq(schema.subcontractors.orgId, org.id)),
    db.select().from(schema.subResponses).where(eq(schema.subResponses.orgId, org.id)),
    db.select().from(schema.workPackages).where(eq(schema.workPackages.opportunityId, opp.id)),
    db.select().from(schema.outreachRequests).where(and(eq(schema.outreachRequests.opportunityId, opp.id),eq(schema.outreachRequests.orgId,org.id))),
  ]);
  // The same subcontractor may answer multiple opportunities.
  const requests = new Map(oppRequests.map(r => [r.id,r.subcontractorId]));
  const responses = allResponses.filter(r => r.outreachRequestId && requests.get(r.outreachRequestId) === r.subcontractorId);

  const { content, flags } = await draftSection({ org, opp, section, requirements, library, subs, responses, packages });
  if (!content.trim()) throw new Error("Empty draft");
  await db.transaction(async db => {
    const [latest] = await db.select().from(schema.proposalSections).where(eq(schema.proposalSections.id, sectionId)).for("update");
    if (!latest || latest.pursuitId !== pursuitId || latest.orgId !== org.id || latest.updatedAt.getTime() !== section.updatedAt.getTime() || latest.content !== section.content) throw new Error("Section changed while drafting. Review the latest edit and retry.");
    // Regeneration must never destroy work: stash the outgoing draft as a section
    // comment so a redraft over hand-edited or approved text is always recoverable.
    if (section.content && section.content !== content) {
      await db.insert(schema.sectionComments).values({
        orgId: pursuit.orgId,
        sectionId,
        author: "system",
        body: `Previous draft, auto-saved before AI redraft (${new Date().toLocaleString()}):\n\n${section.content}`,
      });
    }
    await db
      .update(schema.proposalSections)
      .set({ content, flags, status: "drafted", updatedAt: new Date() })
      .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  });
  revalidatePath(ws(pursuitId, "drafts"));
  revalidatePath(ws(pursuitId, "review"));
}

export async function saveSectionContent(sectionId: string, pursuitId: string, formData: FormData) {
  const { db, org } = await getWorkspace(pursuitId);
  const content = String(formData.get("content") ?? "");
  await db
    .update(schema.proposalSections)
    // source flips to manual: outline regeneration treats edited sections as user work
    .set({ content: content.trim() || null, source: "manual", updatedAt: new Date() })
    .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "drafts"));
}

export async function setSectionStatus(sectionId: string, pursuitId: string, formData: FormData) {
  const { db, org } = await getWorkspace(pursuitId);
  const status = String(formData.get("status") ?? "planned");
  await db
    .update(schema.proposalSections)
    .set({
      status,
      blockedReason: status === "blocked" ? String(formData.get("blockedReason") ?? "").trim() || null : null,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "drafts"));
  revalidatePath(ws(pursuitId, "review"));
}

export async function clearSectionFlag(sectionId: string, pursuitId: string, flag: string) {
  const { db, org } = await getWorkspace(pursuitId);
  const [section] = await db
    .select()
    .from(schema.proposalSections)
    .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  if (!section) return;
  await db
    .update(schema.proposalSections)
    .set({ flags: section.flags.filter((f) => f !== flag), updatedAt: new Date() })
    .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "drafts"));
  revalidatePath(ws(pursuitId, "review"));
}

// ——— Budget (PRD §7 Budget/Pricing tab) ———

export async function addBudgetLine(orgId: string, pursuitId: string, formData: FormData) {
  const { db, org } = await getWorkspace(pursuitId, orgId);
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return;
  const amount = Math.round(Number(formData.get("amount") ?? 0));
  await assertSubcontractor(org.id, String(formData.get("subcontractorId") ?? ""));
  await db.insert(schema.budgetLines).values({
    orgId,
    pursuitId,
    label,
    kind: String(formData.get("kind") ?? "other"),
    subcontractorId: String(formData.get("subcontractorId") ?? "") || null,
    amount: Number.isFinite(amount) ? amount : 0,
    notes: String(formData.get("notes") ?? "").trim() || null,
  });
  revalidatePath(ws(pursuitId, "budget"));
}

export async function deleteBudgetLine(lineId: string, pursuitId: string) {
  const { db, org } = await getWorkspace(pursuitId);
  await db.delete(schema.budgetLines).where(and(eq(schema.budgetLines.id, lineId), eq(schema.budgetLines.orgId, org.id), eq(schema.budgetLines.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "budget"));
}

// ——— Review workflow (PRD §7: status, owners, due dates, comments) ———

export async function updateSectionAssignment(sectionId: string, pursuitId: string, formData: FormData) {
  const { db, org } = await getWorkspace(pursuitId);
  await db
    .update(schema.proposalSections)
    .set({
      owner: String(formData.get("owner") ?? "").trim() || null,
      dueDate: String(formData.get("dueDate") ?? "").trim() || null,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.proposalSections.id, sectionId), eq(schema.proposalSections.orgId, org.id), eq(schema.proposalSections.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "review"));
  revalidatePath(ws(pursuitId, "drafts"));
}

export async function addComment(sectionId: string, pursuitId: string, orgId: string, formData: FormData) {
  const { db, org } = await getWorkspace(pursuitId, orgId);
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return;
  const t = schema.proposalSections;
  const [target] = await db.select({id:t.id}).from(t).where(and(eq(t.id, sectionId),eq(t.pursuitId,pursuitId),eq(t.orgId,org.id)));
  if (!target) throw new Error("Section unavailable");
  await db.insert(schema.sectionComments).values({
    orgId,
    sectionId,
    author: String(formData.get("author") ?? "").trim() || "me",
    body,
  });
  revalidatePath(ws(pursuitId, "review"));
}

export async function resolveComment(commentId: string, pursuitId: string) {
  const { db, org } = await getWorkspace(pursuitId);
  await db
    .update(schema.sectionComments)
    .set({ resolvedAt: new Date() })
    .where(and(eq(schema.sectionComments.id, commentId), eq(schema.sectionComments.orgId, org.id), inArray(schema.sectionComments.sectionId, db.select({id:schema.proposalSections.id}).from(schema.proposalSections).where(eq(schema.proposalSections.pursuitId, pursuitId)))));
  revalidatePath(ws(pursuitId, "review"));
}

/** AI compliance check: verdict per requirement, stored as a run; statuses auto-applied (na rows kept). */
export async function runComplianceCheck(pursuitId: string) {
  const { db, pursuit, opp, org } = await getWorkspace(pursuitId);
  const reqs = await db
    .select()
    .from(schema.requirements)
    .where(eq(schema.requirements.opportunityId, pursuit.opportunityId))
    .orderBy(asc(schema.requirements.sortOrder), asc(schema.requirements.createdAt));
  const sections = await db
    .select()
    .from(schema.proposalSections)
    .where(eq(schema.proposalSections.pursuitId, pursuitId))
    .orderBy(asc(schema.proposalSections.sortOrder), asc(schema.proposalSections.createdAt));
  if (reqs.length === 0) return;

  const verdicts = await complianceCheck(reqs, sections);
  if (verdicts.length === 0) return; // a flaky empty run must not shadow the last real report
  const output = verdicts.map((v) => ({
    requirementId: reqs[v.index - 1].id,
    text: reqs[v.index - 1].text,
    verdict: v.verdict,
    note: v.note,
  }));
  await db.insert(schema.reviewRuns).values({ orgId: pursuit.orgId, pursuitId, kind: "compliance", output });

  // Auto-apply: transparent (stored run shows why), user can override in the matrix; "na" rows untouched.
  const statusFor = { addressed: "addressed", partial: "in_progress", missing: "not_started" } as const;
  for (const v of verdicts) {
    const req = reqs[v.index - 1];
    if (req.status === "na") continue;
    await db
      .update(schema.requirements)
      .set({ status: statusFor[v.verdict] })
      .where(and(eq(schema.requirements.id, req.id), eq(schema.requirements.orgId, org.id), eq(schema.requirements.opportunityId, opp.id)));
  }
  revalidatePath(ws(pursuitId, "review"));
  revalidatePath(ws(pursuitId, "matrix"));
}

export async function runEvaluatorReview(pursuitId: string) {
  const { db, pursuit, opp } = await getWorkspace(pursuitId);
  const sections = await db
    .select()
    .from(schema.proposalSections)
    .where(eq(schema.proposalSections.pursuitId, pursuitId))
    .orderBy(asc(schema.proposalSections.sortOrder), asc(schema.proposalSections.createdAt));

  const output = await evaluatorReview(opp, sections);
  const empty =
    !output.strengths.length && !output.weaknesses.length && !output.risks.length && !output.recommendations.length;
  if (empty) return; // don't shadow the last real report with a blank card
  await db.insert(schema.reviewRuns).values({ orgId: pursuit.orgId, pursuitId, kind: "evaluator", output });
  revalidatePath(ws(pursuitId, "review"));
}

// ——— Attachments checklist ———

export async function addAttachment(orgId: string, pursuitId: string, formData: FormData) {
  const { db } = await getWorkspace(pursuitId, orgId);
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  await db.insert(schema.attachmentItems).values({
    orgId,
    pursuitId,
    name,
    description: String(formData.get("description") ?? "").trim() || null,
    required: formData.get("required") !== "false",
    source: "manual",
  });
  revalidatePath(ws(pursuitId, "attachments"));
}

export async function updateAttachment(attachmentId: string, pursuitId: string, formData: FormData) {
  const { db, org } = await getWorkspace(pursuitId);
  await db
    .update(schema.attachmentItems)
    .set({
      status: String(formData.get("status") ?? "missing"),
      note: String(formData.get("note") ?? "").trim() || null,
    })
    .where(and(eq(schema.attachmentItems.id, attachmentId), eq(schema.attachmentItems.orgId, org.id), eq(schema.attachmentItems.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "attachments"));
  revalidatePath(ws(pursuitId, "export"));
}

export async function deleteAttachment(attachmentId: string, pursuitId: string) {
  const { db, org } = await getWorkspace(pursuitId);
  await db.delete(schema.attachmentItems).where(and(eq(schema.attachmentItems.id, attachmentId), eq(schema.attachmentItems.orgId, org.id), eq(schema.attachmentItems.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "attachments"));
}

// ——— Submission walkthrough ———

export async function runWalkthroughGeneration(pursuitId: string) {
  const { db, pursuit, opp, org } = await getWorkspace(pursuitId);
  const sections = await db
    .select()
    .from(schema.proposalSections)
    .where(eq(schema.proposalSections.pursuitId, pursuitId))
    .orderBy(asc(schema.proposalSections.sortOrder), asc(schema.proposalSections.createdAt));
  const attachments = await db
    .select()
    .from(schema.attachmentItems)
    .where(eq(schema.attachmentItems.pursuitId, pursuitId));

  const steps = await generateWalkthrough(opp, sections, attachments.map((a) => a.name));
  if (steps.length === 0) return; // don't wipe an existing walkthrough on a thin response

  await db.transaction(async db => {
    const [target] = await db.select().from(schema.pursuits).where(and(eq(schema.pursuits.id,pursuitId),eq(schema.pursuits.opportunityId,opp.id),eq(schema.pursuits.orgId,org.id))).for("update");
    if (!target) throw new Error("Pursuit unavailable");
    // Replace AI steps; manual steps stay; done-state carries over by title.
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
    const existing = await db
      .select()
      .from(schema.submissionSteps)
      .where(and(eq(schema.submissionSteps.pursuitId, pursuitId), eq(schema.submissionSteps.source, "ai")));
    const oldByTitle = new Map(existing.map((s) => [norm(s.title), s]));
    await db
      .delete(schema.submissionSteps)
      .where(and(eq(schema.submissionSteps.pursuitId, pursuitId), eq(schema.submissionSteps.source, "ai")));
    let order = 0;
    for (const s of steps) {
      await db.insert(schema.submissionSteps).values({
        orgId: pursuit.orgId,
        pursuitId,
        sortOrder: order++,
        title: s.title,
        detail: s.detail || null,
        portalField: s.portalField || null,
        status: oldByTitle.get(norm(s.title))?.status ?? "todo",
      });
    }
    // Manual steps keep their relative order but move after the new AI steps —
    // otherwise stale absolute sortOrders interleave them mid-walkthrough.
    const manual = await db
      .select()
      .from(schema.submissionSteps)
      .where(and(eq(schema.submissionSteps.pursuitId, pursuitId), eq(schema.submissionSteps.source, "manual")))
      .orderBy(asc(schema.submissionSteps.sortOrder), asc(schema.submissionSteps.createdAt));
    for (const m of manual) {
      await db.update(schema.submissionSteps).set({ sortOrder: order++ }).where(and(eq(schema.submissionSteps.id, m.id), eq(schema.submissionSteps.orgId, org.id), eq(schema.submissionSteps.pursuitId, pursuitId)));
    }
  });
  revalidatePath(ws(pursuitId, "submission"));
}

export async function addSubmissionStep(orgId: string, pursuitId: string, formData: FormData) {
  const { db } = await getWorkspace(pursuitId, orgId);
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  const existing = await db
    .select()
    .from(schema.submissionSteps)
    .where(eq(schema.submissionSteps.pursuitId, pursuitId));
  await db.insert(schema.submissionSteps).values({
    orgId,
    pursuitId,
    sortOrder: existing.length ? Math.max(...existing.map((s) => s.sortOrder)) + 1 : 0,
    title,
    detail: String(formData.get("detail") ?? "").trim() || null,
    portalField: String(formData.get("portalField") ?? "").trim() || null,
    source: "manual",
  });
  revalidatePath(ws(pursuitId, "submission"));
}

export async function toggleSubmissionStep(stepId: string, pursuitId: string, done: boolean) {
  const { db, org } = await getWorkspace(pursuitId);
  await db
    .update(schema.submissionSteps)
    .set({ status: done ? "done" : "todo" })
    .where(and(eq(schema.submissionSteps.id, stepId), eq(schema.submissionSteps.orgId, org.id), eq(schema.submissionSteps.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "submission"));
}

export async function deleteSubmissionStep(stepId: string, pursuitId: string) {
  const { db, org } = await getWorkspace(pursuitId);
  await db.delete(schema.submissionSteps).where(and(eq(schema.submissionSteps.id, stepId), eq(schema.submissionSteps.orgId, org.id), eq(schema.submissionSteps.pursuitId, pursuitId)));
  revalidatePath(ws(pursuitId, "submission"));
}
