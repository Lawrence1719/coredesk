CREATE TABLE "catalog_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"category" text,
	"barcode" text,
	"description" text,
	"currency" text NOT NULL,
	"price_cents" bigint NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	CONSTRAINT "catalog_item_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
ALTER TABLE "pos_register" ALTER COLUMN "location_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "pos_sale_line" ADD COLUMN "catalog_item_id" uuid;--> statement-breakpoint
ALTER TABLE "catalog_item" ADD CONSTRAINT "catalog_item_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_item_sku_uq" ON "catalog_item" USING btree ("org_id",lower("sku"));--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_item_barcode_uq" ON "catalog_item" USING btree ("org_id",lower("barcode"));--> statement-breakpoint
ALTER TABLE "pos_sale_line" ADD CONSTRAINT "pos_sale_line_catalog_fk" FOREIGN KEY ("catalog_item_id","org_id") REFERENCES "public"."catalog_item"("id","org_id") ON DELETE no action ON UPDATE no action;