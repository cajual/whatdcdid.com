CREATE TABLE "nomination_positions" (
	"nomination_id" bigint NOT NULL,
	"ordinal" integer NOT NULL,
	"position_title" text,
	"organization" text,
	"intro_text" text,
	"nominee_count" integer,
	CONSTRAINT "nomination_positions_nomination_id_ordinal_pk" PRIMARY KEY("nomination_id","ordinal")
);
--> statement-breakpoint
ALTER TABLE "court_opinion_revisions" DROP CONSTRAINT "court_opinion_revisions_term_r_number_diff_url_pk";--> statement-breakpoint
ALTER TABLE "nomination_actions" ALTER COLUMN "text" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nominations" ALTER COLUMN "latest_action_on" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nominations" ALTER COLUMN "latest_action_text" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nominations" ALTER COLUMN "list_update_date" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "court_opinion_revisions" ADD CONSTRAINT "court_opinion_revisions_term_r_number_revised_on_pk" PRIMARY KEY("term","r_number","revised_on");--> statement-breakpoint
ALTER TABLE "nomination_positions" ADD CONSTRAINT "nomination_positions_nomination_id_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."nominations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nominations" DROP COLUMN "position_title";--> statement-breakpoint
ALTER TABLE "nominations" DROP COLUMN "nominee_count";