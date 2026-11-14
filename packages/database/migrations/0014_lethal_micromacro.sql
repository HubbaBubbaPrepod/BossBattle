CREATE TABLE "account_access" (
	"streamer_id" uuid PRIMARY KEY NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"streamer_granted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_access_role_check" CHECK ("account_access"."role" in ('member', 'streamer', 'operator'))
);
--> statement-breakpoint
CREATE TABLE "streamer_invites" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code_hash" char(64) NOT NULL,
	"expires_at" timestamp with time zone,
	"redeemed_by_streamer_id" uuid,
	"redeemed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "account_access" (
	"streamer_id",
	"role",
	"streamer_granted_at",
	"created_at",
	"updated_at"
)
SELECT "id", 'streamer', now(), now(), now()
FROM "streamers";
--> statement-breakpoint
ALTER TABLE "account_access" ADD CONSTRAINT "account_access_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "streamer_invites" ADD CONSTRAINT "streamer_invites_redeemed_by_streamer_id_streamers_id_fk" FOREIGN KEY ("redeemed_by_streamer_id") REFERENCES "public"."streamers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "streamer_invites_code_hash_unique" ON "streamer_invites" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "streamer_invites_redeemed_by_idx" ON "streamer_invites" USING btree ("redeemed_by_streamer_id");--> statement-breakpoint
CREATE INDEX "streamer_invites_expires_idx" ON "streamer_invites" USING btree ("expires_at");
