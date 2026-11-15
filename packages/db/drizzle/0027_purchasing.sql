CREATE TABLE "goods_receipt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"received_on" date NOT NULL,
	"delivery_note" text,
	"note" text,
	"idempotency_key" text,
	"received_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goods_receipt_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "goods_receipt_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"purchase_order_line_id" uuid NOT NULL,
	"product_id" uuid,
	"accepted_milli" bigint NOT NULL,
	"rejected_milli" bigint DEFAULT 0 NOT NULL,
	"reject_reason" text,
	"unit_cost_cents" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"supplier_id" uuid NOT NULL,
	"requisition_id" uuid,
	"quote_id" uuid,
	"location_id" uuid,
	"order_date" date NOT NULL,
	"expected_on" date,
	"currency" text NOT NULL,
	"subtotal_cents" bigint DEFAULT 0 NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"total_cents" bigint DEFAULT 0 NOT NULL,
	"payment_terms_days" integer DEFAULT 30 NOT NULL,
	"notes" text,
	"cancel_reason" text,
	"approved_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_order_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "purchase_order_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid,
	"description" text NOT NULL,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"unit_cost_cents" bigint NOT NULL,
	"line_total_cents" bigint NOT NULL,
	"accepted_milli" bigint DEFAULT 0 NOT NULL,
	"rejected_milli" bigint DEFAULT 0 NOT NULL,
	"returned_rejected_milli" bigint DEFAULT 0 NOT NULL,
	"returned_stock_milli" bigint DEFAULT 0 NOT NULL,
	"requisition_line_id" uuid,
	CONSTRAINT "purchase_order_line_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "purchase_requisition" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"title" text NOT NULL,
	"reason" text,
	"department_id" uuid,
	"needed_by" date,
	"currency" text NOT NULL,
	"estimated_total_cents" bigint DEFAULT 0 NOT NULL,
	"requested_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_requisition_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "purchase_requisition_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"requisition_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid,
	"description" text NOT NULL,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"est_unit_cost_cents" bigint DEFAULT 0 NOT NULL,
	"supplier_id" uuid,
	CONSTRAINT "purchase_requisition_line_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "purchase_return" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"location_id" uuid,
	"status" text DEFAULT 'sent' NOT NULL,
	"reason" text NOT NULL,
	"currency" text NOT NULL,
	"total_cents" bigint NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_return_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "purchase_return_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"return_id" uuid NOT NULL,
	"purchase_order_line_id" uuid NOT NULL,
	"product_id" uuid,
	"quantity_milli" bigint NOT NULL,
	"from_stock" boolean NOT NULL,
	"unit_cost_cents" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"request_prefix" text DEFAULT 'PR-' NOT NULL,
	"request_next" integer DEFAULT 1 NOT NULL,
	"order_prefix" text DEFAULT 'PO-' NOT NULL,
	"order_next" integer DEFAULT 1 NOT NULL,
	"receipt_prefix" text DEFAULT 'GR-' NOT NULL,
	"receipt_next" integer DEFAULT 1 NOT NULL,
	"return_prefix" text DEFAULT 'RT-' NOT NULL,
	"return_next" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_price" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"unit_cost_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"min_qty_milli" bigint DEFAULT 0 NOT NULL,
	"lead_time_days" integer,
	"supplier_sku" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_profile" (
	"supplier_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"payment_terms_days" integer DEFAULT 30 NOT NULL,
	"lead_time_days" integer DEFAULT 7 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"tax_id" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_quote" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"requisition_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"reference" text,
	"valid_until" date,
	"lead_time_days" integer,
	"currency" text NOT NULL,
	"total_cents" bigint NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_quote_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_quote_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"requisition_line_id" uuid NOT NULL,
	"unit_cost_cents" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "is_customer" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "is_supplier" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "replenishment" text DEFAULT 'buy' NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "preferred_supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "goods_receipt" ADD CONSTRAINT "goods_receipt_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt" ADD CONSTRAINT "goods_receipt_received_by_user_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt" ADD CONSTRAINT "goods_receipt_po_fk" FOREIGN KEY ("purchase_order_id","org_id") REFERENCES "public"."purchase_order"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt" ADD CONSTRAINT "goods_receipt_location_fk" FOREIGN KEY ("location_id","org_id") REFERENCES "public"."location"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_receipt_fk" FOREIGN KEY ("receipt_id","org_id") REFERENCES "public"."goods_receipt"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_po_line_fk" FOREIGN KEY ("purchase_order_line_id","org_id") REFERENCES "public"."purchase_order_line"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_req_fk" FOREIGN KEY ("requisition_id","org_id") REFERENCES "public"."purchase_requisition"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_quote_fk" FOREIGN KEY ("quote_id","org_id") REFERENCES "public"."supplier_quote"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_location_fk" FOREIGN KEY ("location_id","org_id") REFERENCES "public"."location"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_po_fk" FOREIGN KEY ("purchase_order_id","org_id") REFERENCES "public"."purchase_order"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_product_fk" FOREIGN KEY ("product_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_req_line_fk" FOREIGN KEY ("requisition_line_id","org_id") REFERENCES "public"."purchase_requisition_line"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD CONSTRAINT "purchase_requisition_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD CONSTRAINT "purchase_requisition_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD CONSTRAINT "purchase_requisition_department_fk" FOREIGN KEY ("department_id","org_id") REFERENCES "public"."hr_department"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_req_fk" FOREIGN KEY ("requisition_id","org_id") REFERENCES "public"."purchase_requisition"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_product_fk" FOREIGN KEY ("product_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_po_fk" FOREIGN KEY ("purchase_order_id","org_id") REFERENCES "public"."purchase_order"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return_line" ADD CONSTRAINT "purchase_return_line_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return_line" ADD CONSTRAINT "purchase_return_line_return_fk" FOREIGN KEY ("return_id","org_id") REFERENCES "public"."purchase_return"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return_line" ADD CONSTRAINT "purchase_return_line_po_line_fk" FOREIGN KEY ("purchase_order_line_id","org_id") REFERENCES "public"."purchase_order_line"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_settings" ADD CONSTRAINT "purchase_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_price" ADD CONSTRAINT "supplier_price_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_price" ADD CONSTRAINT "supplier_price_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_price" ADD CONSTRAINT "supplier_price_product_fk" FOREIGN KEY ("product_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_profile" ADD CONSTRAINT "supplier_profile_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_profile" ADD CONSTRAINT "supplier_profile_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote" ADD CONSTRAINT "supplier_quote_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote" ADD CONSTRAINT "supplier_quote_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote" ADD CONSTRAINT "supplier_quote_req_fk" FOREIGN KEY ("requisition_id","org_id") REFERENCES "public"."purchase_requisition"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote" ADD CONSTRAINT "supplier_quote_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote_line" ADD CONSTRAINT "supplier_quote_line_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote_line" ADD CONSTRAINT "supplier_quote_line_quote_fk" FOREIGN KEY ("quote_id","org_id") REFERENCES "public"."supplier_quote"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_quote_line" ADD CONSTRAINT "supplier_quote_line_req_line_fk" FOREIGN KEY ("requisition_line_id","org_id") REFERENCES "public"."purchase_requisition_line"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goods_receipt_number_uq" ON "goods_receipt" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "goods_receipt_idem_uq" ON "goods_receipt" USING btree ("org_id","idempotency_key") WHERE "goods_receipt"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "goods_receipt_po_idx" ON "goods_receipt" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "goods_receipt_line_receipt_idx" ON "goods_receipt_line" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "goods_receipt_line_po_line_idx" ON "goods_receipt_line" USING btree ("purchase_order_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_number_uq" ON "purchase_order" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "purchase_order_org_idx" ON "purchase_order" USING btree ("org_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "purchase_order_supplier_idx" ON "purchase_order" USING btree ("org_id","supplier_id");--> statement-breakpoint
CREATE INDEX "purchase_order_line_po_idx" ON "purchase_order_line" USING btree ("purchase_order_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_line_req_line_uq" ON "purchase_order_line" USING btree ("requisition_line_id") WHERE "purchase_order_line"."requisition_line_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_requisition_number_uq" ON "purchase_requisition" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "purchase_requisition_org_idx" ON "purchase_requisition" USING btree ("org_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_requisition_auto_draft_uq" ON "purchase_requisition" USING btree ("org_id") WHERE "purchase_requisition"."source" = 'low_stock' and "purchase_requisition"."status" = 'draft';--> statement-breakpoint
CREATE INDEX "purchase_requisition_line_req_idx" ON "purchase_requisition_line" USING btree ("requisition_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_requisition_line_product_uq" ON "purchase_requisition_line" USING btree ("requisition_id","product_id") WHERE "purchase_requisition_line"."product_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_return_number_uq" ON "purchase_return" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "purchase_return_po_idx" ON "purchase_return" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "purchase_return_line_return_idx" ON "purchase_return_line" USING btree ("return_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_price_uq" ON "supplier_price" USING btree ("supplier_id","product_id");--> statement-breakpoint
CREATE INDEX "supplier_price_product_idx" ON "supplier_price" USING btree ("org_id","product_id");--> statement-breakpoint
CREATE INDEX "supplier_profile_org_idx" ON "supplier_profile" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_quote_supplier_uq" ON "supplier_quote" USING btree ("requisition_id","supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_quote_chosen_uq" ON "supplier_quote" USING btree ("requisition_id") WHERE "supplier_quote"."status" = 'chosen';--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_quote_line_uq" ON "supplier_quote_line" USING btree ("quote_id","requisition_line_id");--> statement-breakpoint
CREATE INDEX "customer_supplier_idx" ON "customer" USING btree ("org_id") WHERE "customer"."is_supplier";