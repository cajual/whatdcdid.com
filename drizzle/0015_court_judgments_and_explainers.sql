CREATE TABLE "court_judgments" (
	"term" integer NOT NULL,
	"r_number" integer NOT NULL,
	"entry_on" date NOT NULL,
	"entry_text" text NOT NULL,
	"docket_url" text NOT NULL,
	"result" text,
	"is_remanded" boolean,
	"prevailing_party" text,
	"majority_count" integer,
	"dissent_count" integer,
	"rules_version" integer NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "court_judgments_term_r_number_pk" PRIMARY KEY("term","r_number"),
	CONSTRAINT "court_judgments_result_check" CHECK ("court_judgments"."result" in ('affirmed', 'reversed', 'vacated', 'dismissed', 'mixed')),
	CONSTRAINT "court_judgments_counts_check" CHECK (("court_judgments"."majority_count" is null) = ("court_judgments"."dissent_count" is null))
);
--> statement-breakpoint
CREATE TABLE "court_justice_positions" (
	"term" integer NOT NULL,
	"r_number" integer NOT NULL,
	"justice_code" text NOT NULL,
	"position" text NOT NULL,
	"is_author" boolean NOT NULL,
	CONSTRAINT "court_justice_positions_term_r_number_justice_code_pk" PRIMARY KEY("term","r_number","justice_code"),
	CONSTRAINT "court_justice_positions_position_check" CHECK ("court_justice_positions"."position" in ('majority', 'concurred-in-judgment', 'in-part', 'dissented', 'did-not-take-part'))
);
--> statement-breakpoint
CREATE TABLE "explainers" (
	"subject_kind" text NOT NULL,
	"subject_key" text NOT NULL,
	"body" jsonb NOT NULL,
	"model" text NOT NULL,
	"prompt_version" integer NOT NULL,
	"source_hash" text NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "explainers_subject_kind_subject_key_pk" PRIMARY KEY("subject_kind","subject_key")
);
--> statement-breakpoint
ALTER TABLE "court_judgments" ADD CONSTRAINT "court_judgments_opinion_fk" FOREIGN KEY ("term","r_number") REFERENCES "public"."court_opinions"("term","r_number") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_justice_positions" ADD CONSTRAINT "court_justice_positions_judgment_fk" FOREIGN KEY ("term","r_number") REFERENCES "public"."court_judgments"("term","r_number") ON DELETE cascade ON UPDATE no action;