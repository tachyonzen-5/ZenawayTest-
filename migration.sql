CREATE TABLE "attempts" (
	"id" serial PRIMARY KEY,
	"topic_id" text NOT NULL,
	"topic_title" text NOT NULL,
	"name" text NOT NULL,
	"district" text DEFAULT '' NOT NULL,
	"mode" text DEFAULT 'exam' NOT NULL,
	"correct" integer NOT NULL,
	"wrong" integer NOT NULL,
	"skipped" integer NOT NULL,
	"blank" integer NOT NULL,
	"total" integer NOT NULL,
	"score" real NOT NULL,
	"pct" integer NOT NULL,
	"duration_sec" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topics" (
	"id" text PRIMARY KEY,
	"title_hi" text NOT NULL,
	"title_en" text DEFAULT '' NOT NULL,
	"sub_hi" text DEFAULT '' NOT NULL,
	"sub_en" text DEFAULT '' NOT NULL,
	"mins" integer DEFAULT 40 NOT NULL,
	"questions" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "attempts_topic_idx" ON "attempts" ("topic_id");--> statement-breakpoint
CREATE INDEX "attempts_created_idx" ON "attempts" ("created_at");