// Organization profile (PRD §11) — the matching engine's foundation, per entity.
import { getActiveOrg } from "@/lib/active-org";
import { updateOrgProfile } from "@/lib/actions";
import { Card, SectionTitle } from "@/components/ui";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const inputCls = "w-full rounded border border-black/20 px-2 py-1.5 text-sm";
const labelCls = "block text-xs font-medium text-black/60 mb-1";

export default async function Profile() {
  const org = await getActiveOrg();
  if (!org) redirect("/onboarding");
  const update = updateOrgProfile.bind(null, org.id);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">Profile — {org.name}</h1>
      <form action={update} className="space-y-4">
        <Card>
          <SectionTitle>Identity</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls}>Working name</label><input name="name" defaultValue={org.name} className={inputCls} /></div>
            <div><label className={labelCls}>Legal name</label><input name="legalName" defaultValue={org.legalName ?? ""} className={inputCls} /></div>
            <div><label className={labelCls}>Entity type</label><input name="entityType" defaultValue={org.entityType ?? ""} className={inputCls} /></div>
            <div><label className={labelCls}>UEI</label><input name="uei" defaultValue={org.uei ?? ""} className={inputCls} /></div>
            <div><label className={labelCls}>CAGE code</label><input name="cageCode" defaultValue={org.cageCode ?? ""} className={inputCls} /></div>
            <div>
              <label className={labelCls}>SAM status</label>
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
          <SectionTitle>Matching inputs</SectionTitle>
          <div className="space-y-3">
            <div><label className={labelCls}>Capabilities</label><textarea name="capabilities" rows={3} defaultValue={org.capabilities ?? ""} className={inputCls} /></div>
            <div><label className={labelCls}>Past performance</label><textarea name="pastPerformance" rows={3} defaultValue={org.pastPerformance ?? ""} className={inputCls} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={labelCls}>NAICS codes</label><input name="naicsCodes" defaultValue={org.naicsCodes.join(", ")} className={inputCls} /></div>
              <div><label className={labelCls}>PSC codes</label><input name="pscCodes" defaultValue={org.pscCodes.join(", ")} className={inputCls} /></div>
              <div><label className={labelCls}>Certifications</label><input name="certifications" defaultValue={org.certifications.join(", ")} className={inputCls} /></div>
              <div><label className={labelCls}>Home state</label><input name="homeState" maxLength={2} defaultValue={org.homeState ?? ""} className={inputCls} /></div>
              <div><label className={labelCls}>Service states</label><input name="serviceStates" defaultValue={org.serviceStates.join(", ")} className={inputCls} /></div>
              <div><label className={labelCls}>Exclusion keywords (auto no-bid)</label><input name="exclusionKeywords" defaultValue={org.exclusionKeywords.join(", ")} className={inputCls} /></div>
            </div>
          </div>
        </Card>
        <button className="rounded bg-accent px-4 py-2 text-sm text-white">Save profile</button>
      </form>
    </div>
  );
}
