ALTER TABLE "memory" ADD COLUMN "state" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "memory" ADD COLUMN "history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "memory" ADD COLUMN "finding_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "multi_run_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_multi_run_id_multi_agent_runs_id_fk" FOREIGN KEY ("multi_run_id") REFERENCES "public"."multi_agent_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memory_ws_finding_idx" ON "memory" USING btree ("workspace_id","finding_id");--> statement-breakpoint
CREATE INDEX "agent_runs_multi_run_idx" ON "agent_runs" USING btree ("multi_run_id");--> statement-breakpoint
CREATE INDEX "multi_agent_runs_ws_ran_idx" ON "multi_agent_runs" USING btree ("workspace_id","ran_at");