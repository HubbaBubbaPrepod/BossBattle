CREATE TABLE "donation_quotes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"battle_id" uuid NOT NULL,
	"idempotency_key" text,
	"amount_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"expected_damage" bigint NOT NULL,
	"damage_rules_snapshot" jsonb NOT NULL,
	"commission_basis_points" integer NOT NULL,
	"commission_revision" integer NOT NULL,
	"platform_fee_minor" bigint NOT NULL,
	"streamer_amount_minor" bigint NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donation_quotes_amount_check" CHECK ("donation_quotes"."amount_minor" > 0),
	CONSTRAINT "donation_quotes_damage_check" CHECK ("donation_quotes"."expected_damage" >= 0),
	CONSTRAINT "donation_quotes_commission_check" CHECK ("donation_quotes"."commission_basis_points" >= 0 and "donation_quotes"."commission_basis_points" <= 10000 and "donation_quotes"."commission_revision" > 0),
	CONSTRAINT "donation_quotes_split_check" CHECK ("donation_quotes"."platform_fee_minor" >= 0 and "donation_quotes"."streamer_amount_minor" >= 0 and "donation_quotes"."platform_fee_minor" + "donation_quotes"."streamer_amount_minor" = "donation_quotes"."amount_minor"),
	CONSTRAINT "donation_quotes_status_check" CHECK ("donation_quotes"."status" in ('active', 'consumed', 'expired', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "streamers" ADD COLUMN "platform_commission_basis_points" integer DEFAULT 1000 NOT NULL;--> statement-breakpoint
ALTER TABLE "streamers" ADD COLUMN "commission_revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "donation_quotes" ADD CONSTRAINT "donation_quotes_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donation_quotes" ADD CONSTRAINT "donation_quotes_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "donation_quotes_streamer_idempotency_unique" ON "donation_quotes" USING btree ("streamer_id","idempotency_key") WHERE "donation_quotes"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "donation_quotes_battle_created_idx" ON "donation_quotes" USING btree ("battle_id","created_at");--> statement-breakpoint
ALTER TABLE "streamers" ADD CONSTRAINT "streamers_platform_commission_check" CHECK ("streamers"."platform_commission_basis_points" >= 0 and "streamers"."platform_commission_basis_points" <= 10000);--> statement-breakpoint
ALTER TABLE "streamers" ADD CONSTRAINT "streamers_commission_revision_check" CHECK ("streamers"."commission_revision" > 0);