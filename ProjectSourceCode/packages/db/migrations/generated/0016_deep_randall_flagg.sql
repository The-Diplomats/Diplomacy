DROP INDEX "phases_deadline_at_idx";--> statement-breakpoint
CREATE INDEX "phases_open_deadline_idx" ON "phases" USING btree ("deadline_at") WHERE "phases"."resolved_at" IS NULL;