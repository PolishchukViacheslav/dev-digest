ALTER TABLE "ci_runs" ALTER COLUMN "pr_number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ALTER COLUMN "ran_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ALTER COLUMN "status" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ALTER COLUMN "github_url" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ALTER COLUMN "source" SET DEFAULT 'gha';--> statement-breakpoint
ALTER TABLE "ci_runs" ALTER COLUMN "source" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "workspace_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "status" text DEFAULT 'pr_open' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "manifest_path" text NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "manifest_version" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "ci_file_version" text NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "setup_pr_url" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "setup_pr_number" integer;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "workspace_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "agent_run_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "github_run_id" bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "run_attempt" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "repo" text NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "pr_title" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "head_sha" text NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "error_kind" text;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "verdict" text;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "gate_triggered" boolean;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "critical" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "warning" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "suggestion" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD COLUMN "findings" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD CONSTRAINT "ci_installations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD CONSTRAINT "ci_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ci_runs" ADD CONSTRAINT "ci_runs_agent_run_id_agent_runs_id_fk" FOREIGN KEY ("agent_run_id") REFERENCES "public"."agent_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ci_installations_workspace_repo" ON "ci_installations" USING btree ("workspace_id","repo");--> statement-breakpoint
CREATE INDEX "ci_installations_agent_idx" ON "ci_installations" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ci_runs_workspace_github_run_id" ON "ci_runs" USING btree ("workspace_id","github_run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ci_runs_agent_run_id" ON "ci_runs" USING btree ("agent_run_id");--> statement-breakpoint
CREATE INDEX "ci_runs_workspace_ran_at" ON "ci_runs" USING btree ("workspace_id","ran_at");--> statement-breakpoint
CREATE INDEX "ci_runs_installation_ran_at" ON "ci_runs" USING btree ("ci_installation_id","ran_at");--> statement-breakpoint
ALTER TABLE "ci_runs" DROP COLUMN "findings_count";--> statement-breakpoint
ALTER TABLE "ci_runs" DROP COLUMN "cost_usd";