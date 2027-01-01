CREATE TABLE "presidential_documents" (
	"document_number" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"subtype" text,
	"title" text NOT NULL,
	"executive_order_number" integer,
	"signed_on" date,
	"published_on" date NOT NULL,
	"president_id" text,
	"president_name" text,
	"html_url" text NOT NULL,
	"pdf_url" text,
	"disposition_notes" text,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "presidential_documents_kind_check" CHECK ("presidential_documents"."kind" in ('executive-order', 'proclamation', 'memorandum', 'determination', 'notice', 'presidential-order', 'other'))
);
--> statement-breakpoint
CREATE INDEX "presidential_documents_kind_signed_idx" ON "presidential_documents" USING btree ("kind","signed_on");--> statement-breakpoint
CREATE INDEX "presidential_documents_published_idx" ON "presidential_documents" USING btree ("published_on");