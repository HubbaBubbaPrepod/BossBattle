ALTER TABLE "inbound_events" ADD COLUMN "attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_events" ADD COLUMN "available_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_events" ADD COLUMN "locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inbound_events" ADD COLUMN "locked_by" text;--> statement-breakpoint
ALTER TABLE "inbound_events" ADD COLUMN "last_error" text;--> statement-breakpoint
CREATE INDEX "inbound_events_pending_available_idx" ON "inbound_events" USING btree ("available_at","received_at") WHERE "inbound_events"."processing_status" = 'pending';--> statement-breakpoint
ALTER TABLE "inbound_events" ADD CONSTRAINT "inbound_events_lock_pair_check" CHECK (("inbound_events"."locked_at" is null) = ("inbound_events"."locked_by" is null));