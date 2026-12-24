CREATE TABLE "catalog_item_fields" (
	"org_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"contents" jsonb NOT NULL,
	CONSTRAINT "catalog_item_fields_org_id_record_id_pk" PRIMARY KEY("org_id","record_id"),
	CONSTRAINT "catalog_item_fields_shape" CHECK ("catalog_item_fields"."revision">0 and jsonb_typeof("catalog_item_fields"."contents")='object' and octet_length("catalog_item_fields"."contents"::text)<=131072)
);
--> statement-breakpoint
CREATE TABLE "custom_field_set" (
	"org_id" uuid NOT NULL,
	"target" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"fields" jsonb NOT NULL,
	CONSTRAINT "custom_field_set_org_id_target_pk" PRIMARY KEY("org_id","target"),
	CONSTRAINT "field_set_target" CHECK ("custom_field_set"."target" in ('customer','product','catalog_item')),
	CONSTRAINT "field_set_shape" CHECK ("custom_field_set"."revision">0 and jsonb_typeof("custom_field_set"."fields")='array' and jsonb_array_length("custom_field_set"."fields")<=50 and octet_length("custom_field_set"."fields"::text)<=262144)
);
--> statement-breakpoint
CREATE TABLE "customer_fields" (
	"org_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"contents" jsonb NOT NULL,
	CONSTRAINT "customer_fields_org_id_record_id_pk" PRIMARY KEY("org_id","record_id"),
	CONSTRAINT "customer_fields_shape" CHECK ("customer_fields"."revision">0 and jsonb_typeof("customer_fields"."contents")='object' and octet_length("customer_fields"."contents"::text)<=131072)
);
--> statement-breakpoint
CREATE TABLE "product_fields" (
	"org_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"contents" jsonb NOT NULL,
	CONSTRAINT "product_fields_org_id_record_id_pk" PRIMARY KEY("org_id","record_id"),
	CONSTRAINT "product_fields_shape" CHECK ("product_fields"."revision">0 and jsonb_typeof("product_fields"."contents")='object' and octet_length("product_fields"."contents"::text)<=131072)
);
--> statement-breakpoint
ALTER TABLE "catalog_item_fields" ADD CONSTRAINT "catalog_item_fields_parent" FOREIGN KEY ("record_id","org_id") REFERENCES "public"."catalog_item"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_field_set" ADD CONSTRAINT "custom_field_set_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_fields" ADD CONSTRAINT "customer_fields_parent" FOREIGN KEY ("record_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_fields" ADD CONSTRAINT "product_fields_parent" FOREIGN KEY ("record_id","org_id") REFERENCES "public"."product"("id","org_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Match the existing module guards and forbid writes to another record type's
-- fields. Archived entries survive parent edits but cannot be changed.
CREATE FUNCTION guard_custom_fields() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  kind text;
  feature text;
  definitions jsonb;
  previous jsonb := '{}';
  k text;
BEGIN
  IF TG_TABLE_NAME = 'custom_field_set' THEN
    kind := NEW.target;
  ELSE
    kind := TG_ARGV[0];
  END IF;
  feature := CASE kind WHEN 'customer' THEN 'crm' WHEN 'product' THEN 'inventory' WHEN 'catalog_item' THEN 'pos' END;
  IF locked_org_settings(NEW.org_id) -> 'modules' -> feature = 'false'::jsonb THEN
    RAISE EXCEPTION 'Module disabled: %', feature USING ERRCODE = 'check_violation';
  END IF;
  IF TG_TABLE_NAME = 'custom_field_set' THEN RETURN NEW; END IF;
  SELECT fields INTO definitions FROM custom_field_set
    WHERE org_id=NEW.org_id AND target=kind FOR SHARE;
  IF TG_OP='UPDATE' THEN previous := OLD.contents; END IF;
  IF jsonb_typeof(NEW.contents) <> 'object' THEN
    RAISE EXCEPTION 'Expected a custom field object' USING ERRCODE='check_violation';
  END IF;
  FOR k IN SELECT jsonb_object_keys(previous || NEW.contents) LOOP
    IF NEW.contents->k IS DISTINCT FROM previous->k AND (
      (NEW.contents ? k AND jsonb_typeof(NEW.contents->k)<>'string')
      OR NOT EXISTS (SELECT FROM jsonb_array_elements(definitions) f WHERE f->>'id'=k AND f->>'archived'='false')
    ) THEN
      RAISE EXCEPTION 'Unknown or archived custom field' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER custom_field_set_enabled BEFORE INSERT OR UPDATE ON "custom_field_set"
  FOR EACH ROW EXECUTE FUNCTION guard_custom_fields();
--> statement-breakpoint
CREATE TRIGGER customer_fields_enabled BEFORE INSERT OR UPDATE ON "customer_fields"
  FOR EACH ROW EXECUTE FUNCTION guard_custom_fields('customer');
--> statement-breakpoint
CREATE TRIGGER product_fields_enabled BEFORE INSERT OR UPDATE ON "product_fields"
  FOR EACH ROW EXECUTE FUNCTION guard_custom_fields('product');
--> statement-breakpoint
CREATE TRIGGER catalog_item_fields_enabled BEFORE INSERT OR UPDATE ON "catalog_item_fields"
  FOR EACH ROW EXECUTE FUNCTION guard_custom_fields('catalog_item');
