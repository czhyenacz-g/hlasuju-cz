CREATE TABLE IF NOT EXISTS "support_requests" (
	"email" varchar(320) PRIMARY KEY NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
