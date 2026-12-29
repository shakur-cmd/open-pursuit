// Progressive onboarding (PRD §7, v1.5 decision): every field skippable, app
// fully usable without them, data entered once and reused everywhere.
import { getActiveOrg } from "@/lib/active-org";
import { createOrg, updateOrgProfile } from "@/lib/actions";
import { Card, SectionTitle } from "@/components/ui";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const inputCls = "w-full rounded border border-black/20 px-2 py-1.5 text-sm";
const labelCls = "block text-xs font-medium text-black/60 mb-1";

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: isNew } = await searchParams;
  const org = await getActiveOrg();

  if (!org || isNew) {
    return (
      <div className="mx-auto max-w-md">
        <h1 className="text-xl font-semibold">Create an entity</h1>
        <p className="mt-1 text-sm text-black/60">
          Just a working name to start — legal details come later (or never, until you need them).
          You can add more entities any time; each keeps its own profile, readiness state, and pipeline.
        </p>
        <Card className="mt-4">
          <form action={createOrg} className="space-y-3">
            <div>
              <label className={labelCls}>Entity name</label>
              <input name="name" required placeholder="e.g. Example Company LLC" className={inputCls} />
            </div>
            <button className="rounded bg-accent px-4 py-2 text-sm text-white">Create entity</button>
          </form>
        </Card>
      </div>
    );
  }

  const update = updateOrgProfile.bind(null, org.id);

  async function saveAndFinish(fd: FormData) {
    "use server";
    await update(fd);
    redirect("/");
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Onboarding — {org.name}</h1>
        <p className="mt-1 text-sm text-black/60">
          Fill in what you know; skip the rest. Anything missing shows up as a readiness flag, never a
          locked door. Every answer is stored once and reused across search, scoring, and proposals.
        </p>
      </div>
      <form action={saveAndFinish} className="space-y-4">
        <Card>
          <SectionTitle>Company basics</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Legal entity name</label>
              <input name="legalName" defaultValue={org.legalName ?? ""} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Entity type</label>
              <input name="entityType" defaultValue={org.entityType ?? ""} placeholder="small business, LLC..." className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>UEI (from SAM.gov)</label>
              <input name="uei" defaultValue={org.uei ?? ""} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>SAM.gov registration status</label>
              <select name="samStatus" defaultValue={org.samStatus} className={inputCls}>
                <option value="none">Not started</option>
                <option value="in_progress">In progress</option>
                <option value="active">Active</option>
                <option value="expired">Expired</option>
              </select>
            </div>
          </div>
        </Card>
        <Card>
          <SectionTitle>What you do</SectionTitle>
          <div className="space-y-3">
            <div>
              <label className={labelCls}>Capabilities (plain English — feeds prime-fit scoring)</label>
              <textarea name="capabilities" defaultValue={org.capabilities ?? ""} rows={3} className={inputCls}
                placeholder="e.g. project management for facilities maintenance, grounds keeping, IT support coordination..." />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>NAICS codes (comma-separated)</label>
                <input name="naicsCodes" defaultValue={org.naicsCodes.join(", ")} placeholder="561730, 561210" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Certifications (comma-separated)</label>
                <input name="certifications" defaultValue={org.certifications.join(", ")} placeholder="8(a), HUBZone, SDVOSB..." className={inputCls} />
              </div>
            </div>
          </div>
        </Card>
        <Card>
          <SectionTitle>Where you work</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Home state (2 letters — drives sub discovery)</label>
              <input name="homeState" defaultValue={org.homeState ?? ""} maxLength={2} placeholder="TX" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Other service states (comma-separated)</label>
              <input name="serviceStates" defaultValue={org.serviceStates.join(", ")} placeholder="OK, LA" className={inputCls} />
            </div>
          </div>
        </Card>
        <div className="flex gap-3">
          <button className="rounded bg-accent px-4 py-2 text-sm text-white">Save & go to dashboard</button>
          <a href="/" className="rounded border border-black/20 px-4 py-2 text-sm">Skip for now</a>
        </div>
      </form>
    </div>
  );
}
