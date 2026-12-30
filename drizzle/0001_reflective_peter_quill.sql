CREATE TABLE "bill_actions" (
	"bill_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"action_date" date NOT NULL,
	"action_time" text,
	"text" text NOT NULL,
	"type" text,
	"action_code" text,
	"source_system_code" integer,
	"source_system_name" text,
	"recorded_votes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "bill_actions_bill_id_position_pk" PRIMARY KEY("bill_id","position")
);
--> statement-breakpoint
CREATE TABLE "bill_cosponsors" (
	"bill_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"bioguide_id" text NOT NULL,
	"sponsorship_date" date NOT NULL,
	"is_original_cosponsor" boolean NOT NULL,
	"withdrawn_date" date,
	CONSTRAINT "bill_cosponsors_bill_id_position_pk" PRIMARY KEY("bill_id","position")
);
--> statement-breakpoint
CREATE TABLE "bill_summaries" (
	"bill_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"version_code" text NOT NULL,
	"action_date" date NOT NULL,
	"action_desc" text NOT NULL,
	"text_html" text NOT NULL,
	"update_date" text NOT NULL,
	CONSTRAINT "bill_summaries_bill_id_position_pk" PRIMARY KEY("bill_id","position")
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "bills_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"congress" integer NOT NULL,
	"type" text NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"origin_chamber" text NOT NULL,
	"introduced_date" date NOT NULL,
	"latest_action_date" date,
	"latest_action_text" text,
	"list_update_date" text NOT NULL,
	"sponsor_bioguide_id" text,
	"policy_area" text,
	"laws" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stage" text,
	"source_url" text,
	"needs_detail" boolean DEFAULT true NOT NULL,
	"detail_version" text,
	CONSTRAINT "bills_congress_type_number_unique" UNIQUE("congress","type","number"),
	CONSTRAINT "bills_type_check" CHECK ("bills"."type" in ('hr', 's', 'hjres', 'sjres', 'hconres', 'sconres', 'hres', 'sres')),
	CONSTRAINT "bills_origin_chamber_check" CHECK ("bills"."origin_chamber" in ('house', 'senate')),
	CONSTRAINT "bills_stage_check" CHECK ("bills"."stage" in ('introduced', 'in-committee', 'passed-house', 'passed-senate', 'failed-house', 'failed-senate', 'chambers-disagree', 'passed-both', 'to-president', 'law', 'vetoed', 'veto-overridden', 'pocket-vetoed', 'sent-to-states', 'agreed-to', 'died'))
);
--> statement-breakpoint
CREATE TABLE "member_parties" (
	"bioguide_id" text NOT NULL,
	"position" integer NOT NULL,
	"party_abbreviation" text NOT NULL,
	"party_name" text NOT NULL,
	"start_year" integer NOT NULL,
	CONSTRAINT "member_parties_bioguide_id_position_pk" PRIMARY KEY("bioguide_id","position")
);
--> statement-breakpoint
CREATE TABLE "member_terms" (
	"bioguide_id" text NOT NULL,
	"position" integer NOT NULL,
	"congress" integer NOT NULL,
	"chamber" text NOT NULL,
	"member_type" text NOT NULL,
	"state_code" text NOT NULL,
	"district" integer,
	"start_year" integer NOT NULL,
	"end_year" integer,
	CONSTRAINT "member_terms_bioguide_id_position_pk" PRIMARY KEY("bioguide_id","position"),
	CONSTRAINT "member_terms_chamber_check" CHECK ("member_terms"."chamber" in ('house', 'senate'))
);
--> statement-breakpoint
CREATE TABLE "members" (
	"bioguide_id" text PRIMARY KEY NOT NULL,
	"inverted_order_name" text NOT NULL,
	"source_url" text NOT NULL,
	"list_update_date" text NOT NULL,
	"detail_synced_update_date" text,
	"first_name" text,
	"last_name" text,
	"direct_order_name" text,
	"current_member" boolean
);
--> statement-breakpoint
ALTER TABLE "bill_actions" ADD CONSTRAINT "bill_actions_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_cosponsors" ADD CONSTRAINT "bill_cosponsors_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_cosponsors" ADD CONSTRAINT "bill_cosponsors_bioguide_id_members_bioguide_id_fk" FOREIGN KEY ("bioguide_id") REFERENCES "public"."members"("bioguide_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_summaries" ADD CONSTRAINT "bill_summaries_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_sponsor_bioguide_id_members_bioguide_id_fk" FOREIGN KEY ("sponsor_bioguide_id") REFERENCES "public"."members"("bioguide_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_parties" ADD CONSTRAINT "member_parties_bioguide_id_members_bioguide_id_fk" FOREIGN KEY ("bioguide_id") REFERENCES "public"."members"("bioguide_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_terms" ADD CONSTRAINT "member_terms_bioguide_id_members_bioguide_id_fk" FOREIGN KEY ("bioguide_id") REFERENCES "public"."members"("bioguide_id") ON DELETE cascade ON UPDATE no action;