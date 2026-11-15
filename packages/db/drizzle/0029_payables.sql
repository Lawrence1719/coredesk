CREATE TABLE "payable_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"bill_prefix" text DEFAULT 'BL-' NOT NULL,
	"bill_next" integer DEFAULT 1 NOT NULL,
	"payment_prefix" text DEFAULT 'PAY-' NOT NULL,
	"payment_next" integer DEFAULT 1 NOT NULL,
	"credit_prefix" text DEFAULT 'CR-' NOT NULL,
	"credit_next" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_bill" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"supplier_ref" text NOT NULL,
	"purchase_order_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"bill_date" date NOT NULL,
	"due_date" date NOT NULL,
	"currency" text NOT NULL,
	"subtotal_cents" bigint DEFAULT 0 NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"total_cents" bigint DEFAULT 0 NOT NULL,
	"paid_cents" bigint DEFAULT 0 NOT NULL,
	"credited_cents" bigint DEFAULT 0 NOT NULL,
	"match_issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"hold_released_by" uuid,
	"hold_released_at" timestamp with time zone,
	"hold_note" text,
	"notes" text,
	"void_reason" text,
	"approved_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_bill_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_bill_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"purchase_order_line_id" uuid,
	"product_id" uuid,
	"description" text NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"unit_cost_cents" bigint NOT NULL,
	"line_total_cents" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_credit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"return_id" uuid,
	"supplier_ref" text,
	"amount_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"reason" text NOT NULL,
	"credited_on" date NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_credit_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_credit_application" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"credit_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_payment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"number" text NOT NULL,
	"bill_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"paid_on" date NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"idempotency_key" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payable_settings" ADD CONSTRAINT "payable_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_hold_released_by_user_id_fk" FOREIGN KEY ("hold_released_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_po_fk" FOREIGN KEY ("purchase_order_id","org_id") REFERENCES "public"."purchase_order"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill_line" ADD CONSTRAINT "supplier_bill_line_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill_line" ADD CONSTRAINT "supplier_bill_line_bill_fk" FOREIGN KEY ("bill_id","org_id") REFERENCES "public"."supplier_bill"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill_line" ADD CONSTRAINT "supplier_bill_line_po_line_fk" FOREIGN KEY ("purchase_order_line_id","org_id") REFERENCES "public"."purchase_order_line"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill_line" ADD CONSTRAINT "supplier_bill_line_product_fk" FOREIGN KEY ("product_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit" ADD CONSTRAINT "supplier_credit_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit" ADD CONSTRAINT "supplier_credit_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit" ADD CONSTRAINT "supplier_credit_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit" ADD CONSTRAINT "supplier_credit_return_fk" FOREIGN KEY ("return_id","org_id") REFERENCES "public"."purchase_return"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit_application" ADD CONSTRAINT "supplier_credit_application_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit_application" ADD CONSTRAINT "supplier_credit_application_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit_application" ADD CONSTRAINT "supplier_credit_application_credit_fk" FOREIGN KEY ("credit_id","org_id") REFERENCES "public"."supplier_credit"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_credit_application" ADD CONSTRAINT "supplier_credit_application_bill_fk" FOREIGN KEY ("bill_id","org_id") REFERENCES "public"."supplier_bill"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_bill_fk" FOREIGN KEY ("bill_id","org_id") REFERENCES "public"."supplier_bill"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_supplier_fk" FOREIGN KEY ("supplier_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_bill_number_uq" ON "supplier_bill" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_bill_ref_uq" ON "supplier_bill" USING btree ("org_id","supplier_id",lower("supplier_ref")) WHERE "supplier_bill"."status" <> 'void';--> statement-breakpoint
CREATE INDEX "supplier_bill_org_idx" ON "supplier_bill" USING btree ("org_id","status","due_date");--> statement-breakpoint
CREATE INDEX "supplier_bill_po_idx" ON "supplier_bill" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "supplier_bill_line_bill_idx" ON "supplier_bill_line" USING btree ("bill_id","position");--> statement-breakpoint
CREATE INDEX "supplier_bill_line_po_line_idx" ON "supplier_bill_line" USING btree ("purchase_order_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_credit_number_uq" ON "supplier_credit" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_credit_return_uq" ON "supplier_credit" USING btree ("return_id") WHERE "supplier_credit"."return_id" is not null;--> statement-breakpoint
CREATE INDEX "supplier_credit_supplier_idx" ON "supplier_credit" USING btree ("org_id","supplier_id");--> statement-breakpoint
CREATE INDEX "supplier_credit_application_credit_idx" ON "supplier_credit_application" USING btree ("credit_id");--> statement-breakpoint
CREATE INDEX "supplier_credit_application_bill_idx" ON "supplier_credit_application" USING btree ("bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payment_number_uq" ON "supplier_payment" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payment_idem_uq" ON "supplier_payment" USING btree ("org_id","idempotency_key") WHERE "supplier_payment"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "supplier_payment_bill_idx" ON "supplier_payment" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "supplier_payment_org_idx" ON "supplier_payment" USING btree ("org_id","paid_on" DESC NULLS LAST);