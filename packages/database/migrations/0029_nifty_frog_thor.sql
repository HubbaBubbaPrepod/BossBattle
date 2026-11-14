CREATE TABLE "hidden_donor_messages" (
	"transaction_id" uuid PRIMARY KEY NOT NULL,
	"streamer_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"hidden_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "streamer_moderators" (
	"streamer_id" uuid NOT NULL,
	"moderator_id" uuid NOT NULL,
	"granted_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "streamer_moderators_streamer_id_moderator_id_pk" PRIMARY KEY("streamer_id","moderator_id"),
	CONSTRAINT "moderator_not_owner" CHECK ("streamer_moderators"."streamer_id" <> "streamer_moderators"."moderator_id")
);
--> statement-breakpoint
ALTER TABLE "hidden_donor_messages" ADD CONSTRAINT "hidden_donor_messages_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hidden_donor_messages" ADD CONSTRAINT "hidden_donor_messages_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hidden_donor_messages" ADD CONSTRAINT "hidden_donor_messages_actor_id_streamers_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."streamers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "streamer_moderators" ADD CONSTRAINT "streamer_moderators_streamer_id_streamers_id_fk" FOREIGN KEY ("streamer_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "streamer_moderators" ADD CONSTRAINT "streamer_moderators_moderator_id_streamers_id_fk" FOREIGN KEY ("moderator_id") REFERENCES "public"."streamers"("id") ON DELETE cascade ON UPDATE no action;