CREATE INDEX "bill_cosponsors_bioguide_id_idx" ON "bill_cosponsors" USING btree ("bioguide_id");--> statement-breakpoint
CREATE INDEX "bills_congress_latest_action_idx" ON "bills" USING btree ("congress","latest_action_date" DESC NULLS LAST,"type","number");--> statement-breakpoint
CREATE INDEX "bills_sponsor_bioguide_id_idx" ON "bills" USING btree ("sponsor_bioguide_id");