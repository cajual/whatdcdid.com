ALTER TABLE "bills" ADD COLUMN "passed_house_on" date;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "passed_senate_on" date;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "became_law_on" date;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "failed_house_on" date;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "failed_senate_on" date;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "milestones_version" integer;