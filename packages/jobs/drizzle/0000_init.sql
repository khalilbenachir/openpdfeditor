CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tool" text NOT NULL,
	"queue" text NOT NULL,
	"state" text NOT NULL,
	"inputs" jsonb NOT NULL,
	"outputs" jsonb,
	"result" jsonb,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"ip_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"queued_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "jobs_state_check" CHECK (state in ('uploading', 'queued', 'running', 'done', 'failed', 'expired'))
);
--> statement-breakpoint
CREATE INDEX "jobs_state_expires_idx" ON "jobs" USING btree ("state","expires_at");