CREATE TABLE "court_arguments" (
	"term" integer NOT NULL,
	"docket_number" text NOT NULL,
	"argued_on" date NOT NULL,
	"case_name" text NOT NULL,
	"transcript_url" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "court_arguments_term_docket_number_argued_on_pk" PRIMARY KEY("term","docket_number","argued_on")
);
--> statement-breakpoint
CREATE TABLE "court_opinion_revisions" (
	"term" integer NOT NULL,
	"r_number" integer NOT NULL,
	"diff_url" text NOT NULL,
	"revised_on" date NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "court_opinion_revisions_term_r_number_diff_url_pk" PRIMARY KEY("term","r_number","diff_url")
);
--> statement-breakpoint
CREATE TABLE "court_opinions" (
	"term" integer NOT NULL,
	"r_number" integer NOT NULL,
	"decided_on" date NOT NULL,
	"docket_number" text NOT NULL,
	"case_name" text NOT NULL,
	"author_code" text NOT NULL,
	"citation" text,
	"court_summary" text,
	"pdf_url" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "court_opinions_term_r_number_pk" PRIMARY KEY("term","r_number")
);
--> statement-breakpoint
CREATE TABLE "nomination_actions" (
	"nomination_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"action_code" text,
	"acted_on" date NOT NULL,
	"text" text NOT NULL,
	"type" text,
	CONSTRAINT "nomination_actions_nomination_id_position_pk" PRIMARY KEY("nomination_id","position")
);
--> statement-breakpoint
CREATE TABLE "nominations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "nominations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"congress" integer NOT NULL,
	"number" integer NOT NULL,
	"part_number" integer NOT NULL,
	"citation" text NOT NULL,
	"is_military" boolean NOT NULL,
	"is_list" boolean,
	"organization" text,
	"description" text,
	"position_title" text,
	"nominee_count" integer,
	"received_on" date NOT NULL,
	"latest_action_on" date NOT NULL,
	"latest_action_text" text NOT NULL,
	"outcome" text,
	"outcome_on" date,
	"outcome_vote_number" integer,
	"rules_version" integer,
	"list_update_date" timestamp with time zone NOT NULL,
	"needs_detail" boolean NOT NULL,
	"detail_failed_at" timestamp with time zone,
	CONSTRAINT "nominations_congress_number_part_key" UNIQUE("congress","number","part_number"),
	CONSTRAINT "nominations_outcome_check" CHECK ("nominations"."outcome" in ('confirmed', 'rejected', 'withdrawn', 'returned')),
	CONSTRAINT "nominations_outcome_on_check" CHECK (("nominations"."outcome" is null) = ("nominations"."outcome_on" is null))
);
--> statement-breakpoint
CREATE TABLE "treasury_debt" (
	"record_date" date PRIMARY KEY NOT NULL,
	"total" numeric(20, 2) NOT NULL,
	"held_by_public" numeric(20, 2),
	"intragovernmental" numeric(20, 2),
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "treasury_debt_parts_check" CHECK (("treasury_debt"."held_by_public" is null) = ("treasury_debt"."intragovernmental" is null))
);
--> statement-breakpoint
CREATE TABLE "treasury_months" (
	"month_end" date PRIMARY KEY NOT NULL,
	"fiscal_year" integer NOT NULL,
	"receipts" numeric(20, 2) NOT NULL,
	"outlays" numeric(20, 2) NOT NULL,
	"deficit" numeric(20, 2) NOT NULL,
	"statement_date" date NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "treasury_months_deficit_check" CHECK ("treasury_months"."deficit" = "treasury_months"."outlays" - "treasury_months"."receipts")
);
--> statement-breakpoint
CREATE TABLE "treasury_outlays_by_function" (
	"statement_date" date NOT NULL,
	"line" integer NOT NULL,
	"name" text NOT NULL,
	"is_total" boolean NOT NULL,
	"month_amount" numeric(20, 2) NOT NULL,
	"fytd_amount" numeric(20, 2) NOT NULL,
	"prior_fytd_amount" numeric(20, 2) NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "treasury_outlays_by_function_statement_date_line_pk" PRIMARY KEY("statement_date","line")
);
--> statement-breakpoint
ALTER TABLE "court_opinion_revisions" ADD CONSTRAINT "court_opinion_revisions_opinion_fk" FOREIGN KEY ("term","r_number") REFERENCES "public"."court_opinions"("term","r_number") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nomination_actions" ADD CONSTRAINT "nomination_actions_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "court_opinions_docket_idx" ON "court_opinions" USING btree ("docket_number");--> statement-breakpoint
CREATE INDEX "court_opinions_decided_idx" ON "court_opinions" USING btree ("decided_on");--> statement-breakpoint
CREATE INDEX "nominations_received_idx" ON "nominations" USING btree ("received_on");--> statement-breakpoint
CREATE INDEX "nominations_outcome_on_idx" ON "nominations" USING btree ("outcome_on");--> statement-breakpoint
CREATE INDEX "nominations_organization_idx" ON "nominations" USING btree ("organization");--> statement-breakpoint
CREATE INDEX "treasury_months_fiscal_year_idx" ON "treasury_months" USING btree ("fiscal_year");