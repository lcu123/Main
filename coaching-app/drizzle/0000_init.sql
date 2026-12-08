CREATE TABLE "calls" (
	"id" serial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"step" integer DEFAULT 1 NOT NULL,
	"duration_min" integer,
	"feeling_score" integer,
	"review_per_task" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_notes" text DEFAULT '' NOT NULL,
	"wins" text DEFAULT '' NOT NULL,
	"roadblocks" text DEFAULT '' NOT NULL,
	"milestone_notes" text DEFAULT '' NOT NULL,
	"committed_task_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"committed_at" timestamp with time zone,
	"coach_notes" text DEFAULT '' NOT NULL,
	"next_call_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "check_ins" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"slot_key" text,
	"state" text NOT NULL,
	"sent_at" timestamp with time zone,
	"message_text" text DEFAULT '' NOT NULL,
	"quo_message_id" text,
	"error" text,
	"task_id" integer,
	"follow_up_of" integer,
	"follow_up_state" text,
	"reply_text" text,
	"replied_at" timestamp with time zone,
	"parsed_status" text,
	"seen_by_coach" boolean DEFAULT false NOT NULL,
	"coach_note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"added_by" integer,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inbound_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "login_failures" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "milestones" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"color" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"what_i_do" text DEFAULT '' NOT NULL,
	"big_goal_12mo" text DEFAULT '' NOT NULL,
	"opportunities" text DEFAULT '' NOT NULL,
	"blockers" text DEFAULT '' NOT NULL,
	"outside_ambitions" text DEFAULT '' NOT NULL,
	"call_day" integer DEFAULT 1 NOT NULL,
	"call_time" text DEFAULT '06:00' NOT NULL,
	"next_call_at" timestamp with time zone,
	"check_in_schedule" jsonb DEFAULT '[{"day":3,"time":"12:00"},{"day":5,"time":"12:00"}]'::jsonb NOT NULL,
	"reminder_time" text DEFAULT '18:00' NOT NULL,
	"texts_paused" boolean DEFAULT false NOT NULL,
	"coach_alert" text DEFAULT 'email' NOT NULL,
	"onboarding_step" integer DEFAULT 1 NOT NULL,
	"agreed_at" timestamp with time zone,
	"coach_notes" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"milestone_id" integer,
	"type" text DEFAULT 'unset' NOT NULL,
	"leverage_answers" jsonb,
	"leverage_pct" integer,
	"status" text DEFAULT 'uncommitted' NOT NULL,
	"committed_week" text,
	"committed_by" integer,
	"committed_at" timestamp with time zone,
	"when_planned" text DEFAULT '' NOT NULL,
	"planned_hours" real,
	"hours_spent" real,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"coach_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_milestone_id_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."milestones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_committed_by_users_id_fk" FOREIGN KEY ("committed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "check_ins_slot_key" ON "check_ins" USING btree ("slot_key");--> statement-breakpoint
CREATE INDEX "login_failures_email_at" ON "login_failures" USING btree ("email","at");--> statement-breakpoint
CREATE INDEX "tasks_status" ON "tasks" USING btree ("status");