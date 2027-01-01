-- Custom SQL migration file, put your code below! --
-- Bills loaded before cost estimates were stored have none, and a bill that Congress.gov never
-- lists as changed again would never get them. Mark each such bill to have its details
-- loaded once more. Nothing is deleted: the stored details stay until the new ones replace them.
UPDATE "bills" SET "needs_detail" = true WHERE "cost_estimates_loaded" = false AND "needs_detail" = false;
