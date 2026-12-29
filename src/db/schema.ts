import {
  pgTable,
  text,
  uuid,
  integer,
  timestamp,
  date,
  jsonb,
  boolean,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

// Entity-agnostic (PRD §11): every record hangs off an organization.
// A user may own several legal entities; each gets its own row here.
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  entityType: text("entity_type"), // small business, nonprofit, etc.
  uei: text("uei"),
  cageCode: text("cage_code"), // assigned by DLA when SAM registration activates
  samStatus: text("sam_status").notNull().default("none"), // none | in_progress | active | expired
  samExpiration: date("sam_expiration"),
  loginGovStatus: text("login_gov_status").notNull().default("none"),
  samApiKey: text("sam_api_key"),
  samApiTier: text("sam_api_tier").notNull().default("personal"), // personal (~10/day) | system (~1000/day)
  naicsCodes: jsonb("naics_codes").$type<string[]>().notNull().default([]),
  pscCodes: jsonb("psc_codes").$type<string[]>().notNull().default([]),
  certifications: jsonb("certifications").$type<string[]>().notNull().default([]),
  capabilities: text("capabilities"),
  pastPerformance: text("past_performance"),
  homeState: text("home_state"), // two-letter; drives geographic fit + sub discovery
  serviceStates: jsonb("service_states").$type<string[]>().notNull().default([]),
  maxContractValue: integer("max_contract_value"), // financial-capacity ceiling, dollars
  avoidClearanceWork: boolean("avoid_clearance_work").notNull().default(true), // §20 decision 8: only hard exclusion
  exclusionKeywords: jsonb("exclusion_keywords").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    source: text("source").notNull(), // samgov | grantsgov | manual
    sourceId: text("source_id").notNull(),
    title: text("title").notNull(),
    agency: text("agency"),
    noticeType: text("notice_type"), // Solicitation, Presolicitation, Sources Sought, grant, ...
    postedDate: date("posted_date"),
    responseDeadline: timestamp("response_deadline", { withTimezone: true }),
    naicsCode: text("naics_code"),
    pscCode: text("psc_code"),
    setAside: text("set_aside"),
    description: text("description"),
    url: text("url"),
    placeOfPerformanceState: text("pop_state"),
    awardCeiling: integer("award_ceiling"),
    awardFloor: integer("award_floor"),
    active: boolean("active").notNull().default(true),
    raw: jsonb("raw"),
    fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
    // Fit scoring (PRD §8) — recomputed on profile change or refresh
    fitScore: integer("fit_score"),
    futureFitScore: integer("future_fit_score"),
    eligibilityGate: text("eligibility_gate"), // pass | blocked | future_ready
    recommendation: text("recommendation"), // prime | prime_with_subs | partner | watch | no_bid
    scoreBreakdown: jsonb("score_breakdown"),
    scoredAt: timestamp("scored_at"),
    aiSummary: text("ai_summary"),
  },
  (t) => [
    uniqueIndex("opp_org_source_unique").on(t.orgId, t.source, t.sourceId),
    index("opp_org_deadline").on(t.orgId, t.responseDeadline),
  ]
);

// Amendment tracking (PRD §2 implication: SAM returns only latest version, so snapshot)
export const opportunitySnapshots = pgTable("opportunity_snapshots", {
  id: uuid("id").primaryKey().defaultRandom(),
  opportunityId: uuid("opportunity_id")
    .notNull()
    .references(() => opportunities.id, { onDelete: "cascade" }),
  raw: jsonb("raw").notNull(),
  capturedAt: timestamp("captured_at").notNull().defaultNow(),
});

export const savedSearches = pgTable("saved_searches", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  source: text("source").notNull(), // samgov | grantsgov
  params: jsonb("params").$type<Record<string, string>>().notNull().default({}),
  lastRunAt: timestamp("last_run_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const pursuits = pgTable("pursuits", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  opportunityId: uuid("opportunity_id")
    .notNull()
    .references(() => opportunities.id, { onDelete: "cascade" }),
  stage: text("stage").notNull().default("discovered"), // PRD §7 Pursuit Board stages
  pursuitMode: text("pursuit_mode"), // prime | prime_with_subs | partner | watch
  nextAction: text("next_action"),
  dueDate: date("due_date"),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Readiness checklist state (definitions live in src/lib/readiness.ts)
export const readinessItems = pgTable(
  "readiness_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    status: text("status").notNull().default("todo"), // todo | in_progress | done | na
    note: text("note"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("readiness_org_key_unique").on(t.orgId, t.key)]
);

export const alerts = pgTable("alerts", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // deadline | new_match | sync | readiness | bench | intelligence
  message: text("message").notNull(),
  opportunityId: uuid("opportunity_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  readAt: timestamp("read_at"),
});

// SAM.gov daily request budget (PRD §2: ~10/day on a personal key)
export const apiUsage = pgTable(
  "api_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    api: text("api").notNull(), // samgov
    day: date("day").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [uniqueIndex("usage_org_api_day_unique").on(t.orgId, t.api, t.day)]
);

// ——— Phase 2: Prime-With-Subs capture workflow (PRD §7) ———

// Work packages: pieces of an opportunity a subcontractor could deliver (PRD §10 work-package decomposition).
export const workPackages = pgTable("work_packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  opportunityId: uuid("opportunity_id")
    .notNull()
    .references(() => opportunities.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  capabilityTags: jsonb("capability_tags").$type<string[]>().notNull().default([]),
  qualificationCriteria: text("qualification_criteria"), // what a sub must show to be credible
  status: text("status").notNull().default("open"), // open | matched | covered
  source: text("source").notNull().default("ai"), // ai | manual
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Subcontractor bench (PRD §7) — starts empty; manual add + CSV now, automated discovery in Wave 2.
export const subcontractors = pgTable("subcontractors", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  contactName: text("contact_name"),
  email: text("email"),
  phone: text("phone"),
  website: text("website"),
  capabilities: text("capabilities"),
  capabilityTags: jsonb("capability_tags").$type<string[]>().notNull().default([]),
  naicsCodes: jsonb("naics_codes").$type<string[]>().notNull().default([]),
  certifications: jsonb("certifications").$type<string[]>().notNull().default([]),
  state: text("state"), // two-letter home state
  pastPerformance: text("past_performance"),
  pricingNotes: text("pricing_notes"),
  capacity: text("capacity"),
  insuranceBonding: text("insurance_bonding"),
  refs: text("refs"), // "references" is reserved-ish in JS; keep the column plain
  notes: text("notes"),
  status: text("status").notNull().default("active"), // active | prospect | inactive
  // Crawled-data hygiene (PRD §7): discovery records keep provenance; manual entries leave these null.
  sourceUrl: text("source_url"),
  retrievedAt: timestamp("retrieved_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Outreach Center (PRD §7): every generated ask is a tracked request with a due date.
export const outreachRequests = pgTable("outreach_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  subcontractorId: uuid("subcontractor_id")
    .notNull()
    .references(() => subcontractors.id, { onDelete: "cascade" }),
  opportunityId: uuid("opportunity_id").references(() => opportunities.id, { onDelete: "cascade" }),
  workPackageId: uuid("work_package_id").references(() => workPackages.id, { onDelete: "set null" }),
  kind: text("kind").notNull(), // email | phone_script | voicemail | followup | question_packet
  content: text("content").notNull(),
  status: text("status").notNull().default("draft"), // draft | sent | responded | declined
  dueDate: date("due_date"),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Subcontractor response intake (PRD §7): notes/transcripts/emails in, structured answers + gaps out.
export const subResponses = pgTable("sub_responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  subcontractorId: uuid("subcontractor_id")
    .notNull()
    .references(() => subcontractors.id, { onDelete: "cascade" }),
  outreachRequestId: uuid("outreach_request_id").references(() => outreachRequests.id, {
    onDelete: "set null",
  }),
  channel: text("channel").notNull().default("notes"), // notes | transcript | email
  rawInput: text("raw_input").notNull(),
  extracted: jsonb("extracted").$type<Record<string, string>>(), // normalized answers by topic
  gaps: jsonb("gaps").$type<string[]>().notNull().default([]), // missing-input tracking
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ——— Phase 3: Full Proposal Workspace (PRD §7 Response Workspace, §17.3) ———

// Requirements double as compliance-matrix rows (PRD §7): extraction fills them,
// the matrix tab adds status/owner/section mapping on the same record.
export const requirements = pgTable("requirements", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  opportunityId: uuid("opportunity_id")
    .notNull()
    .references(() => opportunities.id, { onDelete: "cascade" }),
  sourceRef: text("source_ref"), // where in the notice this comes from (e.g. "Section L.3.2", "para 4")
  text: text("text").notNull(),
  category: text("category").notNull().default("other"), // technical | management | staffing | past_performance | pricing | submission | attachment | eligibility | other
  mandatory: boolean("mandatory").notNull().default(true), // must vs should
  status: text("status").notNull().default("not_started"), // not_started | in_progress | addressed | na
  owner: text("owner"),
  proposalSectionId: uuid("proposal_section_id"), // matrix mapping; FK enforced in app code (sections table defined below)
  notes: text("notes"),
  sortOrder: integer("sort_order").notNull().default(0),
  source: text("source").notNull().default("ai"), // ai | manual
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// One row per proposal section: outline entry first, then the working draft (PRD §6 quality bar).
export const proposalSections = pgTable("proposal_sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id")
    .notNull()
    .references(() => pursuits.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").notNull().default(0),
  kind: text("kind").notNull().default("custom"), // executive_summary | technical_approach | management_approach | staffing_plan | subcontractor_management | quality_control | risk_management | transition | past_performance | pricing_narrative | custom
  title: text("title").notNull(),
  outline: text("outline"), // planned coverage, bullet text
  content: text("content"), // working draft, markdown
  // PRD §6: ready / needs review / blocked states must be distinguishable
  status: text("status").notNull().default("planned"), // planned | drafted | in_review | approved | blocked
  blockedReason: text("blocked_reason"), // missing sub input / missing company docs / unsupported by sources
  owner: text("owner"),
  dueDate: date("due_date"),
  flags: jsonb("flags").$type<string[]>().notNull().default([]), // unsupported-claim flags from drafting AI
  source: text("source").notNull().default("ai"), // ai | manual
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Review workflow comments (PRD §7: status, owners, due dates, comments).
export const sectionComments = pgTable("section_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  sectionId: uuid("section_id")
    .notNull()
    .references(() => proposalSections.id, { onDelete: "cascade" }),
  author: text("author").notNull().default("me"),
  body: text("body").notNull(),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Content library (PRD §7): reusable boilerplate, past performance, resumes, case studies...
export const contentItems = pgTable("content_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("boilerplate"), // boilerplate | past_performance | resume | case_study | certification | budget | capability_statement | other
  title: text("title").notNull(),
  body: text("body").notNull(),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  // Guardrail (PRD §10): only approved content feeds AI drafts.
  approved: boolean("approved").notNull().default(false),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Required attachments/forms checklist per pursuit (PRD §6 quality bar).
export const attachmentItems = pgTable("attachment_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id")
    .notNull()
    .references(() => pursuits.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  required: boolean("required").notNull().default(true),
  status: text("status").notNull().default("missing"), // missing | in_progress | ready | na
  note: text("note"), // where the file lives — the app stores no binaries in v1
  source: text("source").notNull().default("ai"), // ai | manual
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Submission walkthrough steps: map proposal pieces to SAM.gov/portal fields (PRD §7).
export const submissionSteps = pgTable("submission_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id")
    .notNull()
    .references(() => pursuits.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").notNull().default(0),
  title: text("title").notNull(),
  detail: text("detail"),
  portalField: text("portal_field"), // which portal screen/field/email this maps to
  status: text("status").notNull().default("todo"), // todo | done
  source: text("source").notNull().default("ai"), // ai | manual
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Budget/pricing tab: line items; the narrative is a proposal section (kind pricing_narrative).
export const budgetLines = pgTable("budget_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id")
    .notNull()
    .references(() => pursuits.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  kind: text("kind").notNull().default("other"), // labor | subcontractor | materials | travel | other
  subcontractorId: uuid("subcontractor_id").references(() => subcontractors.id, { onDelete: "set null" }),
  amount: integer("amount").notNull().default(0), // dollars
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Stored outputs of AI compliance / evaluator-perspective reviews (PRD §10, audit history).
export const reviewRuns = pgTable("review_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id")
    .notNull()
    .references(() => pursuits.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // compliance | evaluator
  output: jsonb("output").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ——— Capture intelligence + deal desk ———

// Comparable federal awards imported from USAspending (or entered manually). Keeping the
// source payload and URL makes every pricing inference auditable rather than folklore.
export const awardComparables = pgTable("award_comparables", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  opportunityId: uuid("opportunity_id").notNull().references(() => opportunities.id, { onDelete: "cascade" }),
  sourceAwardId: text("source_award_id").notNull(),
  recipientName: text("recipient_name"),
  agency: text("agency"),
  description: text("description"),
  naicsCode: text("naics_code"),
  pscCode: text("psc_code"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  obligatedAmount: integer("obligated_amount").notNull().default(0),
  potentialAmount: integer("potential_amount"),
  sourceUrl: text("source_url"),
  raw: jsonb("raw"),
  fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("comparable_opp_award_unique").on(t.opportunityId, t.sourceAwardId)]);

export const subcontractorQuotes = pgTable("subcontractor_quotes", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id").notNull().references(() => pursuits.id, { onDelete: "cascade" }),
  workPackageId: uuid("work_package_id").references(() => workPackages.id, { onDelete: "set null" }),
  subcontractorId: uuid("subcontractor_id").notNull().references(() => subcontractors.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("requested"), // requested | received | selected | backup | declined | expired
  amount: integer("amount").notNull().default(0),
  pricingBasis: text("pricing_basis"),
  assumptions: text("assumptions"),
  exclusions: text("exclusions"),
  validUntil: date("valid_until"),
  available: boolean("available").notNull().default(false),
  commitmentStatus: text("commitment_status").notNull().default("none"), // none | verbal | letter | teaming_agreement
  sourceNote: text("source_note"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const diligenceChecks = pgTable("diligence_checks", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id").notNull().references(() => pursuits.id, { onDelete: "cascade" }),
  subcontractorId: uuid("subcontractor_id").notNull().references(() => subcontractors.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // exclusions | registration | license | insurance | bonding | safety | references | capacity | access | small_business | similarly_situated | conflict
  status: text("status").notNull().default("pending"), // pending | pass | fail | expires | na
  evidence: text("evidence"),
  sourceUrl: text("source_url"),
  expiresAt: date("expires_at"),
  checkedAt: timestamp("checked_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("diligence_pursuit_sub_kind_unique").on(t.pursuitId, t.subcontractorId, t.kind)]);

// One authoritative commercial/compliance assessment per pursuit. Percent values use
// basis points (1250 = 12.50%) to avoid floating-point money surprises.
export const dealAssessments = pgTable("deal_assessments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id").notNull().references(() => pursuits.id, { onDelete: "cascade" }),
  acquisitionMethod: text("acquisition_method"), // rfq | rfp | ifb | other
  evaluationMethod: text("evaluation_method"), // lpta | low_price | best_value | other
  contractCategory: text("contract_category").notNull().default("services"),
  setAsideApplies: boolean("set_aside_applies").notNull().default(false),
  losClauseApplies: boolean("los_clause_applies").notNull().default(false),
  subcontractConsentRequired: boolean("subcontract_consent_required").notNull().default(false),
  selfPerformanceRequirement: text("self_performance_requirement"),
  primaryVitalWork: text("primary_vital_work"),
  primeValueAdd: text("prime_value_add"),
  governmentPaymentDays: integer("government_payment_days").notNull().default(30),
  subcontractorPaymentDays: integer("subcontractor_payment_days").notNull().default(30),
  contingencyBps: integer("contingency_bps").notNull().default(500),
  targetProfitBps: integer("target_profit_bps").notNull().default(1500),
  escalationBps: integer("escalation_bps").notNull().default(300),
  workingCapitalAvailable: integer("working_capital_available").notNull().default(0),
  decision: text("decision").notNull().default("review"), // bid | conditional | partner | no_bid | review
  decisionRationale: text("decision_rationale"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("deal_assessment_pursuit_unique").on(t.pursuitId)]);

export const changeItems = pgTable("change_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id").notNull().references(() => pursuits.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("amendment"), // amendment | qa | scope_change | clarification
  reference: text("reference"),
  title: text("title").notNull(),
  detail: text("detail"),
  receivedAt: date("received_at"),
  responseDue: date("response_due"),
  impactScope: boolean("impact_scope").notNull().default(false),
  impactPrice: boolean("impact_price").notNull().default(false),
  impactSchedule: boolean("impact_schedule").notNull().default(false),
  requoteRequired: boolean("requote_required").notNull().default(false),
  status: text("status").notNull().default("open"), // open | assessed | incorporated | closed
  action: text("action"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ——— Post-award operations ———
export const awards = pgTable("awards", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  pursuitId: uuid("pursuit_id").references(() => pursuits.id, { onDelete: "set null" }),
  contractNumber: text("contract_number").notNull(),
  title: text("title").notNull(),
  agency: text("agency"),
  contractingOfficer: text("contracting_officer"),
  cor: text("cor"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  contractType: text("contract_type"),
  setAsideType: text("set_aside_type"),
  totalValue: integer("total_value").notNull().default(0),
  fundedValue: integer("funded_value").notNull().default(0),
  billedValue: integer("billed_value").notNull().default(0),
  status: text("status").notNull().default("active"), // active | option_pending | closeout | closed
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const awardDeliverables = pgTable("award_deliverables", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  awardId: uuid("award_id").notNull().references(() => awards.id, { onDelete: "cascade" }),
  subcontractorId: uuid("subcontractor_id").references(() => subcontractors.id, { onDelete: "set null" }),
  sourceRef: text("source_ref"),
  title: text("title").notNull(),
  description: text("description"),
  dueDate: date("due_date"),
  status: text("status").notNull().default("not_started"), // not_started | in_progress | sub_submitted | prime_review | government_submitted | accepted | rework
  acceptedAt: timestamp("accepted_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const subcontractAgreements = pgTable("subcontract_agreements", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  awardId: uuid("award_id").notNull().references(() => awards.id, { onDelete: "cascade" }),
  subcontractorId: uuid("subcontractor_id").notNull().references(() => subcontractors.id, { onDelete: "cascade" }),
  agreementType: text("agreement_type").notNull().default("fixed_price"),
  value: integer("value").notNull().default(0),
  similarlySituated: boolean("similarly_situated").notNull().default(false),
  flowdownsVerified: boolean("flowdowns_verified").notNull().default(false),
  status: text("status").notNull().default("draft"), // draft | negotiating | executed | terminated | closed
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const awardInvoices = pgTable("award_invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  awardId: uuid("award_id").notNull().references(() => awards.id, { onDelete: "cascade" }),
  subcontractorId: uuid("subcontractor_id").references(() => subcontractors.id, { onDelete: "set null" }),
  invoiceNumber: text("invoice_number").notNull(),
  direction: text("direction").notNull().default("sub"), // sub | government
  amount: integer("amount").notNull().default(0),
  dueDate: date("due_date"),
  status: text("status").notNull().default("received"), // received | disputed | approved | submitted | paid
  notes: text("notes"),
  paidAt: timestamp("paid_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const contractMods = pgTable("contract_mods", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  awardId: uuid("award_id").notNull().references(() => awards.id, { onDelete: "cascade" }),
  modNumber: text("mod_number").notNull(),
  effectiveDate: date("effective_date"),
  description: text("description"),
  valueDelta: integer("value_delta").notNull().default(0),
  endDateDelta: date("end_date_delta"),
  authorized: boolean("authorized").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Observability for scheduled/manual syncs: one row per run, stats + error kept.
export const syncRuns = pgTable(
  "sync_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull().default("manual"), // manual | daily
    status: text("status").notNull().default("ok"), // ok | partial | error
    stats: jsonb("stats"),
    error: text("error"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [index("sync_runs_org_started").on(t.orgId, t.startedAt)]
);

// Deployment-level settings (AI provider config etc.) — key/value, single-tenant.
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Organization = typeof organizations.$inferSelect;
export type Opportunity = typeof opportunities.$inferSelect;
export type SavedSearch = typeof savedSearches.$inferSelect;
export type Pursuit = typeof pursuits.$inferSelect;
export type ReadinessItem = typeof readinessItems.$inferSelect;
export type WorkPackage = typeof workPackages.$inferSelect;
export type Subcontractor = typeof subcontractors.$inferSelect;
export type OutreachRequest = typeof outreachRequests.$inferSelect;
export type SubResponse = typeof subResponses.$inferSelect;
export type Requirement = typeof requirements.$inferSelect;
export type ProposalSection = typeof proposalSections.$inferSelect;
export type SectionComment = typeof sectionComments.$inferSelect;
export type ContentItem = typeof contentItems.$inferSelect;
export type AttachmentItem = typeof attachmentItems.$inferSelect;
export type SubmissionStep = typeof submissionSteps.$inferSelect;
export type BudgetLine = typeof budgetLines.$inferSelect;
export type ReviewRun = typeof reviewRuns.$inferSelect;
export type AwardComparable = typeof awardComparables.$inferSelect;
export type SubcontractorQuote = typeof subcontractorQuotes.$inferSelect;
export type DiligenceCheck = typeof diligenceChecks.$inferSelect;
export type DealAssessment = typeof dealAssessments.$inferSelect;
export type ChangeItem = typeof changeItems.$inferSelect;
export type Award = typeof awards.$inferSelect;
export type AwardDeliverable = typeof awardDeliverables.$inferSelect;
export type SubcontractAgreement = typeof subcontractAgreements.$inferSelect;
export type AwardInvoice = typeof awardInvoices.$inferSelect;
export type ContractMod = typeof contractMods.$inferSelect;
