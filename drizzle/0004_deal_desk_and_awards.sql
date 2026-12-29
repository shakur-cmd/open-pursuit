CREATE TABLE "award_comparables" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "opportunity_id" uuid NOT NULL REFERENCES "opportunities"("id") ON DELETE cascade,
  "source_award_id" text NOT NULL, "recipient_name" text, "agency" text, "description" text,
  "naics_code" text, "psc_code" text, "start_date" date, "end_date" date,
  "obligated_amount" integer DEFAULT 0 NOT NULL, "potential_amount" integer,
  "source_url" text, "raw" jsonb, "fetched_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "comparable_opp_award_unique" ON "award_comparables" USING btree ("opportunity_id","source_award_id");
--> statement-breakpoint
CREATE TABLE "subcontractor_quotes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "pursuit_id" uuid NOT NULL REFERENCES "pursuits"("id") ON DELETE cascade,
  "work_package_id" uuid REFERENCES "work_packages"("id") ON DELETE set null,
  "subcontractor_id" uuid NOT NULL REFERENCES "subcontractors"("id") ON DELETE cascade,
  "status" text DEFAULT 'requested' NOT NULL, "amount" integer DEFAULT 0 NOT NULL,
  "pricing_basis" text, "assumptions" text, "exclusions" text, "valid_until" date,
  "available" boolean DEFAULT false NOT NULL, "commitment_status" text DEFAULT 'none' NOT NULL,
  "source_note" text, "updated_at" timestamp DEFAULT now() NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diligence_checks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "pursuit_id" uuid NOT NULL REFERENCES "pursuits"("id") ON DELETE cascade,
  "subcontractor_id" uuid NOT NULL REFERENCES "subcontractors"("id") ON DELETE cascade,
  "kind" text NOT NULL, "status" text DEFAULT 'pending' NOT NULL, "evidence" text,
  "source_url" text, "expires_at" date, "checked_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "diligence_pursuit_sub_kind_unique" ON "diligence_checks" USING btree ("pursuit_id","subcontractor_id","kind");
--> statement-breakpoint
CREATE TABLE "deal_assessments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "pursuit_id" uuid NOT NULL REFERENCES "pursuits"("id") ON DELETE cascade,
  "acquisition_method" text, "evaluation_method" text,
  "contract_category" text DEFAULT 'services' NOT NULL,
  "set_aside_applies" boolean DEFAULT false NOT NULL,
  "los_clause_applies" boolean DEFAULT false NOT NULL,
  "subcontract_consent_required" boolean DEFAULT false NOT NULL,
  "self_performance_requirement" text, "primary_vital_work" text, "prime_value_add" text,
  "government_payment_days" integer DEFAULT 30 NOT NULL,
  "subcontractor_payment_days" integer DEFAULT 30 NOT NULL,
  "contingency_bps" integer DEFAULT 500 NOT NULL, "target_profit_bps" integer DEFAULT 1500 NOT NULL,
  "escalation_bps" integer DEFAULT 300 NOT NULL, "working_capital_available" integer DEFAULT 0 NOT NULL,
  "decision" text DEFAULT 'review' NOT NULL, "decision_rationale" text,
  "updated_at" timestamp DEFAULT now() NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "deal_assessment_pursuit_unique" ON "deal_assessments" USING btree ("pursuit_id");
--> statement-breakpoint
CREATE TABLE "change_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "pursuit_id" uuid NOT NULL REFERENCES "pursuits"("id") ON DELETE cascade,
  "kind" text DEFAULT 'amendment' NOT NULL, "reference" text, "title" text NOT NULL,
  "detail" text, "received_at" date, "response_due" date,
  "impact_scope" boolean DEFAULT false NOT NULL, "impact_price" boolean DEFAULT false NOT NULL,
  "impact_schedule" boolean DEFAULT false NOT NULL, "requote_required" boolean DEFAULT false NOT NULL,
  "status" text DEFAULT 'open' NOT NULL, "action" text, "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "awards" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "pursuit_id" uuid REFERENCES "pursuits"("id") ON DELETE set null,
  "contract_number" text NOT NULL, "title" text NOT NULL, "agency" text,
  "contracting_officer" text, "cor" text, "start_date" date, "end_date" date,
  "contract_type" text, "set_aside_type" text, "total_value" integer DEFAULT 0 NOT NULL,
  "funded_value" integer DEFAULT 0 NOT NULL, "billed_value" integer DEFAULT 0 NOT NULL,
  "status" text DEFAULT 'active' NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_deliverables" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "award_id" uuid NOT NULL REFERENCES "awards"("id") ON DELETE cascade,
  "subcontractor_id" uuid REFERENCES "subcontractors"("id") ON DELETE set null,
  "source_ref" text, "title" text NOT NULL, "description" text, "due_date" date,
  "status" text DEFAULT 'not_started' NOT NULL, "accepted_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subcontract_agreements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "award_id" uuid NOT NULL REFERENCES "awards"("id") ON DELETE cascade,
  "subcontractor_id" uuid NOT NULL REFERENCES "subcontractors"("id") ON DELETE cascade,
  "agreement_type" text DEFAULT 'fixed_price' NOT NULL, "value" integer DEFAULT 0 NOT NULL,
  "similarly_situated" boolean DEFAULT false NOT NULL, "flowdowns_verified" boolean DEFAULT false NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL, "notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_invoices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "award_id" uuid NOT NULL REFERENCES "awards"("id") ON DELETE cascade,
  "subcontractor_id" uuid REFERENCES "subcontractors"("id") ON DELETE set null,
  "invoice_number" text NOT NULL, "direction" text DEFAULT 'sub' NOT NULL,
  "amount" integer DEFAULT 0 NOT NULL, "due_date" date, "status" text DEFAULT 'received' NOT NULL,
  "notes" text, "paid_at" timestamp, "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contract_mods" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "award_id" uuid NOT NULL REFERENCES "awards"("id") ON DELETE cascade,
  "mod_number" text NOT NULL, "effective_date" date, "description" text,
  "value_delta" integer DEFAULT 0 NOT NULL, "end_date_delta" date,
  "authorized" boolean DEFAULT false NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL
);
