ALTER TABLE "votes" ALTER COLUMN "option_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "question_type" varchar(20) DEFAULT 'single' NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "settings" jsonb;--> statement-breakpoint
ALTER TABLE "votes" ADD COLUMN "answer_option_ids" integer[];--> statement-breakpoint
ALTER TABLE "votes" ADD COLUMN "answer_text" text;--> statement-breakpoint
ALTER TABLE "votes" ADD COLUMN "answer_value" integer;--> statement-breakpoint
ALTER TABLE "votes" ADD COLUMN "answer_points" jsonb;