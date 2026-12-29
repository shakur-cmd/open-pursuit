// Readiness checklist definitions (PRD §7 Readiness Onboarding) and
// profile-completeness computation that powers the persistent flags (v1.5 decision:
// missing info never hard-gates; it stays visible until complete).

import type { Organization, ReadinessItem } from "@/db/schema";

export interface ChecklistDef {
  key: string;
  label: string;
  detail: string;
  link?: string;
}

export const READINESS_CHECKLIST: ChecklistDef[] = [
  {
    key: "login_gov",
    label: "Create a Login.gov account",
    detail: "One account for SAM.gov and other federal systems.",
    link: "https://login.gov",
  },
  {
    key: "uei",
    label: "Request or confirm your UEI",
    detail: "Unique Entity ID is issued through SAM.gov — no cost.",
    link: "https://sam.gov",
  },
  {
    key: "sam_registration",
    label: "Register the entity in SAM.gov (All Awards)",
    detail:
      "Full registration required to bid. Gather legal name, address, TIN, banking, and points of contact first.",
    link: "https://sam.gov/entity-registration",
  },
  {
    key: "cage_code",
    label: "Record your CAGE code",
    detail:
      "Assigned automatically by DLA when the SAM registration goes Active — copy it into the profile; many forms require it.",
    link: "https://sam.gov",
  },
  {
    key: "entity_docs",
    label: "Gather legal entity details",
    detail: "Legal name, physical address, taxpayer ID, banking info, CAGE-related details, points of contact.",
  },
  {
    key: "naics_selection",
    label: "Select initial NAICS codes and capability keywords",
    detail: "Use the profile page — the Category Explorer will refine these over time.",
  },
  {
    key: "sam_api_key",
    label: "Get a SAM.gov API key",
    detail: "Personal key from your SAM.gov account profile. Allows ~10 requests/day.",
    link: "https://sam.gov/profile/details",
  },
  {
    key: "system_account",
    label: "Apply for a SAM.gov system account",
    detail: "Raises the API limit from ~10 to ~1,000 requests/day (PRD §20 decision 11).",
  },
  {
    key: "certifications",
    label: "Assess SBA certification eligibility",
    detail: "8(a), HUBZone, WOSB/EDWOSB, VOSB/SDVOSB — apply via MySBA Certifications if eligible.",
    link: "https://certifications.sba.gov/",
  },
  {
    key: "capability_statement",
    label: "Prepare a capability statement",
    detail: "One-pager: capabilities, differentiators, past performance placeholders, contact info.",
  },
];

export interface ProfileFlag {
  field: string;
  message: string;
  href: string;
}

/** Persistent, non-blocking flags (PRD §7 v1.5): what's missing and why it matters. */
export function profileFlags(org: Organization): ProfileFlag[] {
  const flags: ProfileFlag[] = [];
  if (!org.legalName)
    flags.push({ field: "legalName", message: "No legal entity name — needed for SAM registration.", href: "/profile" });
  if (!org.uei)
    flags.push({ field: "uei", message: "No UEI on file — request one via SAM.gov.", href: "/readiness" });
  if (org.samStatus !== "active")
    flags.push({ field: "samStatus", message: "SAM.gov registration not active — required to bid.", href: "/readiness" });
  if (org.samStatus === "active" && !org.cageCode)
    flags.push({ field: "cageCode", message: "SAM is active but no CAGE code recorded — copy it from your SAM entity record.", href: "/profile" });
  if (org.naicsCodes.length === 0)
    flags.push({ field: "naics", message: "No NAICS codes — fit scores are provisional.", href: "/profile" });
  if (!org.capabilities)
    flags.push({ field: "capabilities", message: "No capabilities described — prime-fit scoring is provisional.", href: "/profile" });
  if (!org.homeState)
    flags.push({ field: "homeState", message: "No home state — geographic fit and sub discovery unscoped.", href: "/profile" });
  if (!org.samApiKey)
    flags.push({ field: "samApiKey", message: "No SAM.gov API key — contract sync disabled.", href: "/settings" });
  return flags;
}

export function readinessProgress(items: ReadinessItem[]): { done: number; total: number } {
  const byKey = new Map(items.map((i) => [i.key, i.status]));
  const done = READINESS_CHECKLIST.filter((d) => {
    const s = byKey.get(d.key);
    return s === "done" || s === "na";
  }).length;
  return { done, total: READINESS_CHECKLIST.length };
}
