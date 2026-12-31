CREATE TABLE "senate_lis_ids" (
	"lis_member_id" text PRIMARY KEY NOT NULL,
	"bioguide_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vote_positions" (
	"vote_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"bioguide_id" text,
	"name" text NOT NULL,
	"party" text NOT NULL,
	"state" text NOT NULL,
	"cast" text NOT NULL,
	"cast_text" text NOT NULL,
	CONSTRAINT "vote_positions_vote_id_position_pk" PRIMARY KEY("vote_id","position"),
	CONSTRAINT "vote_positions_cast_check" CHECK ("vote_positions"."cast" in ('yea', 'nay', 'present', 'not-voting'))
);
--> statement-breakpoint
CREATE TABLE "vote_party_totals" (
	"vote_id" bigint NOT NULL,
	"party" text NOT NULL,
	"yeas" integer NOT NULL,
	"nays" integer NOT NULL,
	"present" integer NOT NULL,
	"not_voting" integer NOT NULL,
	CONSTRAINT "vote_party_totals_vote_id_party_pk" PRIMARY KEY("vote_id","party")
);
--> statement-breakpoint
CREATE TABLE "votes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "votes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"congress" integer NOT NULL,
	"chamber" text NOT NULL,
	"session" integer NOT NULL,
	"number" integer NOT NULL,
	"voted_on" date NOT NULL,
	"voted_at" timestamp with time zone,
	"question" text NOT NULL,
	"kind" text NOT NULL,
	"rules_version" integer NOT NULL,
	"result_text" text NOT NULL,
	"outcome" text,
	"requirement" text,
	"bill_congress" integer,
	"bill_type" text,
	"bill_number" integer,
	"amendment" text,
	"subject" text,
	"yeas" integer NOT NULL,
	"nays" integer NOT NULL,
	"present" integer NOT NULL,
	"not_voting" integer NOT NULL,
	"source_url" text NOT NULL,
	"list_stamp" text NOT NULL,
	CONSTRAINT "votes_congress_chamber_session_number_unique" UNIQUE("congress","chamber","session","number"),
	CONSTRAINT "votes_chamber_check" CHECK ("votes"."chamber" in ('house', 'senate')),
	CONSTRAINT "votes_kind_check" CHECK ("votes"."kind" in ('passage', 'amendment', 'procedural', 'cloture', 'nomination', 'veto-override', 'quorum', 'other')),
	CONSTRAINT "votes_outcome_check" CHECK ("votes"."outcome" in ('passed', 'failed')),
	CONSTRAINT "votes_bill_type_check" CHECK ("votes"."bill_type" in ('hr', 's', 'hjres', 'sjres', 'hconres', 'sconres', 'hres', 'sres'))
);
--> statement-breakpoint
ALTER TABLE "vote_positions" ADD CONSTRAINT "vote_positions_vote_id_votes_id_fk" FOREIGN KEY ("vote_id") REFERENCES "public"."votes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vote_positions" ADD CONSTRAINT "vote_positions_bioguide_id_members_bioguide_id_fk" FOREIGN KEY ("bioguide_id") REFERENCES "public"."members"("bioguide_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vote_party_totals" ADD CONSTRAINT "vote_party_totals_vote_id_votes_id_fk" FOREIGN KEY ("vote_id") REFERENCES "public"."votes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vote_positions_bioguide_id_idx" ON "vote_positions" USING btree ("bioguide_id","vote_id");--> statement-breakpoint
CREATE INDEX "votes_voted_on_idx" ON "votes" USING btree ("voted_on" DESC NULLS LAST,"chamber","number" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "votes_bill_idx" ON "votes" USING btree ("bill_congress","bill_type","bill_number");