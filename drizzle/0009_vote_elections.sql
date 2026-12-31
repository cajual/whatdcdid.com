ALTER TABLE "vote_positions" DROP CONSTRAINT "vote_positions_cast_check";--> statement-breakpoint
ALTER TABLE "votes" DROP CONSTRAINT "votes_kind_check";--> statement-breakpoint
ALTER TABLE "vote_positions" DROP CONSTRAINT "vote_positions_bioguide_id_members_bioguide_id_fk";
--> statement-breakpoint
ALTER TABLE "vote_positions" ADD CONSTRAINT "vote_positions_cast_check" CHECK ("vote_positions"."cast" in ('yea', 'nay', 'present', 'not-voting', 'other'));--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_kind_check" CHECK ("votes"."kind" in ('passage', 'amendment', 'procedural', 'cloture', 'nomination', 'veto-override', 'quorum', 'election', 'other'));