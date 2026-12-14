ALTER TABLE "eval_cases" ALTER COLUMN "agent_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "skill_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "skill_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "kind" text DEFAULT 'suite' NOT NULL;--> statement-breakpoint
CREATE INDEX "eval_cases_ws_skill_idx" ON "eval_cases" USING btree ("workspace_id","skill_id");--> statement-breakpoint
CREATE INDEX "eval_runs_ws_skill_started_idx" ON "eval_runs" USING btree ("workspace_id","skill_id","started_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_one_owner_ck" CHECK (("eval_cases"."agent_id" is null) <> ("eval_cases"."skill_id" is null));