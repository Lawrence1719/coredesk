CREATE TABLE "job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"title" text NOT NULL,
	"specs" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"stages" jsonb NOT NULL,
	"stages_done" integer DEFAULT 0 NOT NULL,
	"pricing" text DEFAULT 'fixed' NOT NULL,
	"quoted_price_cents" bigint DEFAULT 0 NOT NULL,
	"markup_percent" integer DEFAULT 0 NOT NULL,
	"currency" text NOT NULL,
	"est_materials_cents" bigint DEFAULT 0 NOT NULL,
	"est_labour_minutes" integer DEFAULT 0 NOT NULL,
	"est_other_cents" bigint DEFAULT 0 NOT NULL,
	"labour_rate_cents" bigint DEFAULT 0 NOT NULL,
	"material_cost_cents" bigint DEFAULT 0 NOT NULL,
	"labour_minutes" integer DEFAULT 0 NOT NULL,
	"labour_cost_cents" bigint DEFAULT 0 NOT NULL,
	"other_cost_cents" bigint DEFAULT 0 NOT NULL,
	"due_on" date,
	"location_id" uuid,
	"assigned_to" uuid,
	"quote_id" uuid,
	"deposit_percent" integer DEFAULT 0 NOT NULL,
	"deposit_invoice_id" uuid,
	"final_invoice_id" uuid,
	"signed_off_by" text,
	"signed_off_at" timestamp with time zone,
	"sign_off_note" text,
	"cancel_reason" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "job_cost" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"description" text NOT NULL,
	"product_id" uuid,
	"quantity_milli" bigint,
	"minutes" integer,
	"worker_id" uuid,
	"unit_cost_cents" bigint DEFAULT 0 NOT NULL,
	"amount_cents" bigint NOT NULL,
	"incurred_on" date NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"prefix" text DEFAULT 'JB-' NOT NULL,
	"next_number" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_stage_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"stage_index" integer NOT NULL,
	"stage" text NOT NULL,
	"note" text,
	"done_by" uuid,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_assigned_to_user_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_customer_fk" FOREIGN KEY ("customer_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_location_fk" FOREIGN KEY ("location_id","org_id") REFERENCES "public"."location"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_quote_fk" FOREIGN KEY ("quote_id","org_id") REFERENCES "public"."invoice"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_deposit_invoice_fk" FOREIGN KEY ("deposit_invoice_id","org_id") REFERENCES "public"."invoice"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_final_invoice_fk" FOREIGN KEY ("final_invoice_id","org_id") REFERENCES "public"."invoice"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cost" ADD CONSTRAINT "job_cost_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cost" ADD CONSTRAINT "job_cost_worker_id_user_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cost" ADD CONSTRAINT "job_cost_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cost" ADD CONSTRAINT "job_cost_job_fk" FOREIGN KEY ("job_id","org_id") REFERENCES "public"."job"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cost" ADD CONSTRAINT "job_cost_product_fk" FOREIGN KEY ("product_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_settings" ADD CONSTRAINT "job_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stage_log" ADD CONSTRAINT "job_stage_log_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stage_log" ADD CONSTRAINT "job_stage_log_done_by_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stage_log" ADD CONSTRAINT "job_stage_log_job_fk" FOREIGN KEY ("job_id","org_id") REFERENCES "public"."job"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "job_number_uq" ON "job" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "job_org_idx" ON "job" USING btree ("org_id","status","due_on");--> statement-breakpoint
CREATE INDEX "job_customer_idx" ON "job" USING btree ("org_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_quote_uq" ON "job" USING btree ("quote_id") WHERE "job"."quote_id" is not null and "job"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "job_cost_job_idx" ON "job_cost" USING btree ("job_id","incurred_on");--> statement-breakpoint
CREATE UNIQUE INDEX "job_stage_log_uq" ON "job_stage_log" USING btree ("job_id","stage_index");