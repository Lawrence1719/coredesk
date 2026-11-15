CREATE TABLE "money_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"amount_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"source" text NOT NULL,
	"ref_type" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"customer_id" uuid,
	"memo" text,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "task_routing" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"reorders_assignee_id" uuid,
	"collections_assignee_id" uuid
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "charged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "till_discount_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_order" ADD COLUMN "deal_id" uuid;--> statement-breakpoint
ALTER TABLE "pos_settings" ADD COLUMN "require_clock_in" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "source_type" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "source_id" uuid;--> statement-breakpoint
ALTER TABLE "money_entry" ADD CONSTRAINT "money_entry_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_entry" ADD CONSTRAINT "money_entry_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_entry" ADD CONSTRAINT "money_entry_customer_fk" FOREIGN KEY ("customer_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_routing" ADD CONSTRAINT "task_routing_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_routing" ADD CONSTRAINT "task_routing_reorders_assignee_id_user_id_fk" FOREIGN KEY ("reorders_assignee_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_routing" ADD CONSTRAINT "task_routing_collections_assignee_id_user_id_fk" FOREIGN KEY ("collections_assignee_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "money_entry_org_time_idx" ON "money_entry" USING btree ("org_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "money_entry_customer_idx" ON "money_entry" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "money_entry_ref_idx" ON "money_entry" USING btree ("ref_type","ref_id");--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_invoice_fk" FOREIGN KEY ("invoice_id","org_id") REFERENCES "public"."invoice"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order" ADD CONSTRAINT "sales_order_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_deal_uq" ON "sales_order" USING btree ("deal_id") WHERE "sales_order"."deal_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "task_open_source_uq" ON "task" USING btree ("org_id","source_type","source_id") WHERE "task"."source_type" is not null and "task"."status" <> 'done';