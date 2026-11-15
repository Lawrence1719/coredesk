CREATE TABLE "bom" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"output_qty_milli" bigint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bom_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "bom_component" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bom_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"component_id" uuid NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"scrap_percent" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bom_operation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bom_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"minutes" integer NOT NULL,
	"labour_rate_cents" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "production_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"work_order_prefix" text DEFAULT 'WO-' NOT NULL,
	"work_order_next" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"product_id" uuid NOT NULL,
	"bom_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"sales_order_id" uuid,
	"sales_order_line_id" uuid,
	"location_id" uuid NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"produced_milli" bigint DEFAULT 0 NOT NULL,
	"scrap_milli" bigint DEFAULT 0 NOT NULL,
	"due_on" date,
	"currency" text NOT NULL,
	"standard_minutes" integer DEFAULT 0 NOT NULL,
	"labour_rate_cents" bigint DEFAULT 0 NOT NULL,
	"material_cost_cents" bigint DEFAULT 0 NOT NULL,
	"absorbed_material_cents" bigint DEFAULT 0 NOT NULL,
	"labour_minutes" integer DEFAULT 0 NOT NULL,
	"labour_cost_cents" bigint DEFAULT 0 NOT NULL,
	"overhead_cost_cents" bigint DEFAULT 0 NOT NULL,
	"notes" text,
	"cancel_reason" text,
	"released_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_order_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "work_order_completion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"scrap_milli" bigint DEFAULT 0 NOT NULL,
	"labour_minutes" integer DEFAULT 0 NOT NULL,
	"material_cost_cents" bigint NOT NULL,
	"labour_cost_cents" bigint NOT NULL,
	"overhead_cost_cents" bigint NOT NULL,
	"unit_cost_cents" bigint NOT NULL,
	"idempotency_key" text,
	"completed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_order_material" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"component_id" uuid NOT NULL,
	"required_milli" bigint NOT NULL,
	"issued_milli" bigint DEFAULT 0 NOT NULL,
	"issued_cost_cents" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "work_order_material_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
ALTER TABLE "bom" ADD CONSTRAINT "bom_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom" ADD CONSTRAINT "bom_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom" ADD CONSTRAINT "bom_product_fk" FOREIGN KEY ("product_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_component" ADD CONSTRAINT "bom_component_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_component" ADD CONSTRAINT "bom_component_bom_fk" FOREIGN KEY ("bom_id","org_id") REFERENCES "public"."bom"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_component" ADD CONSTRAINT "bom_component_product_fk" FOREIGN KEY ("component_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_operation" ADD CONSTRAINT "bom_operation_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_operation" ADD CONSTRAINT "bom_operation_bom_fk" FOREIGN KEY ("bom_id","org_id") REFERENCES "public"."bom"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_settings" ADD CONSTRAINT "production_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_product_fk" FOREIGN KEY ("product_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_bom_fk" FOREIGN KEY ("bom_id","org_id") REFERENCES "public"."bom"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_location_fk" FOREIGN KEY ("location_id","org_id") REFERENCES "public"."location"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_sales_order_fk" FOREIGN KEY ("sales_order_id","org_id") REFERENCES "public"."sales_order"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order_completion" ADD CONSTRAINT "work_order_completion_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order_completion" ADD CONSTRAINT "work_order_completion_completed_by_user_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order_completion" ADD CONSTRAINT "work_order_completion_wo_fk" FOREIGN KEY ("work_order_id","org_id") REFERENCES "public"."work_order"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order_material" ADD CONSTRAINT "work_order_material_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order_material" ADD CONSTRAINT "work_order_material_wo_fk" FOREIGN KEY ("work_order_id","org_id") REFERENCES "public"."work_order"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order_material" ADD CONSTRAINT "work_order_material_product_fk" FOREIGN KEY ("component_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bom_version_uq" ON "bom" USING btree ("product_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "bom_active_uq" ON "bom" USING btree ("product_id") WHERE "bom"."active";--> statement-breakpoint
CREATE INDEX "bom_org_idx" ON "bom" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bom_component_uq" ON "bom_component" USING btree ("bom_id","component_id");--> statement-breakpoint
CREATE INDEX "bom_operation_bom_idx" ON "bom_operation" USING btree ("bom_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "work_order_number_uq" ON "work_order" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "work_order_org_idx" ON "work_order" USING btree ("org_id","status","due_on");--> statement-breakpoint
CREATE INDEX "work_order_product_idx" ON "work_order" USING btree ("org_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_order_sales_line_uq" ON "work_order" USING btree ("sales_order_line_id") WHERE "work_order"."sales_order_line_id" is not null and "work_order"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "work_order_completion_wo_idx" ON "work_order_completion" USING btree ("work_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_order_completion_idem_uq" ON "work_order_completion" USING btree ("org_id","idempotency_key") WHERE "work_order_completion"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "work_order_material_uq" ON "work_order_material" USING btree ("work_order_id","component_id");