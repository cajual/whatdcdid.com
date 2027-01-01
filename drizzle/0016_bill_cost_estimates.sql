CREATE TABLE "bill_cost_estimates" (
	"bill_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"published_at" timestamp with time zone NOT NULL,
	"url" text NOT NULL,
	CONSTRAINT "bill_cost_estimates_bill_id_position_pk" PRIMARY KEY("bill_id","position")
);
--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "cost_estimates_loaded" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bill_cost_estimates" ADD CONSTRAINT "bill_cost_estimates_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;