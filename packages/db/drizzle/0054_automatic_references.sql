CREATE TABLE "creation_receipt" (
	"org_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"result" jsonb NOT NULL,
	CONSTRAINT "creation_receipt_org_id_actor_id_request_id_pk" PRIMARY KEY("org_id","actor_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "item_claim" (
	"org_id" uuid NOT NULL,
	"code" text NOT NULL,
	"item_id" uuid,
	CONSTRAINT "item_claim_org_id_code_pk" PRIMARY KEY("org_id","code")
);
--> statement-breakpoint
CREATE TABLE "reference_counter" (
	"org_id" uuid NOT NULL,
	"series" text NOT NULL,
	"last_value" bigint NOT NULL,
	CONSTRAINT "reference_counter_org_id_series_pk" PRIMARY KEY("org_id","series")
);
--> statement-breakpoint
-- @suite
ALTER TABLE "booking" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "customer" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "deal" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "file" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "form" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "form_submission" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "employee" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "leave_request" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @inventory
ALTER TABLE "location" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "expense" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "membership" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "payroll_run" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @pos
ALTER TABLE "pos_shift" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "bom" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "production_machine" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "project" ADD COLUMN "business_ref" text;
--> statement-breakpoint
-- @suite
ALTER TABLE "task" ADD COLUMN "business_ref" text;
--> statement-breakpoint
ALTER TABLE "creation_receipt" ADD CONSTRAINT "creation_receipt_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "item_claim" ADD CONSTRAINT "item_claim_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "reference_counter" ADD CONSTRAINT "reference_counter_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "booking_business_ref_uq" ON "booking" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "customer_business_ref_uq" ON "customer" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "deal_business_ref_uq" ON "deal" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "file_business_ref_uq" ON "file" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "form_business_ref_uq" ON "form" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "form_submission_business_ref_uq" ON "form_submission" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "employee_business_ref_uq" ON "employee" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "leave_request_business_ref_uq" ON "leave_request" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @inventory
CREATE UNIQUE INDEX "location_business_ref_uq" ON "location" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "expense_business_ref_uq" ON "expense" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "membership_business_ref_uq" ON "membership" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "payroll_run_business_ref_uq" ON "payroll_run" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @pos
CREATE UNIQUE INDEX "pos_shift_business_ref_uq" ON "pos_shift" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "bom_business_ref_uq" ON "bom" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "production_machine_business_ref_uq" ON "production_machine" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "project_business_ref_uq" ON "project" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- @suite
CREATE UNIQUE INDEX "task_business_ref_uq" ON "task" USING btree ("org_id","business_ref");
--> statement-breakpoint
-- No reset at year boundaries. Upsert locks exactly this business and series
-- until commit. Unlike nextval(), a failed write rolls back the increment.
CREATE FUNCTION next_business_ref(business uuid, prefix text) RETURNS text
LANGUAGE sql AS $$
  INSERT INTO reference_counter (org_id, series, last_value) VALUES (business, prefix, 1)
  ON CONFLICT (org_id, series) DO UPDATE SET last_value = reference_counter.last_value + 1
  RETURNING prefix || '-' || lpad(last_value::text, greatest(6,length(last_value::text)), '0')
$$;
--> statement-breakpoint
CREATE FUNCTION assign_business_ref() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.business_ref IS NOT NULL THEN
      RAISE EXCEPTION 'Reference is assigned automatically' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME <> 'file' OR (to_jsonb(NEW)->>'attached_to_id') IS NULL THEN
      NEW.business_ref := next_business_ref(NEW.org_id, TG_ARGV[0]);
    END IF;
  ELSIF (NEW.business_ref, NEW.org_id, NEW.id) IS DISTINCT FROM (OLD.business_ref, OLD.org_id, OLD.id) THEN
    RAISE EXCEPTION 'Record identity is permanent' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- @suite
CREATE TRIGGER booking_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "booking"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('BK');
--> statement-breakpoint
-- @suite
CREATE TRIGGER customer_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "customer"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('CON');
--> statement-breakpoint
-- @suite
CREATE TRIGGER deal_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "deal"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('DEAL');
--> statement-breakpoint
-- @suite
CREATE TRIGGER file_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "file"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('FILE');
--> statement-breakpoint
-- @suite
CREATE TRIGGER form_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "form"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('FRM');
--> statement-breakpoint
-- @suite
CREATE TRIGGER form_submission_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "form_submission"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('SUB');
--> statement-breakpoint
-- @suite
CREATE TRIGGER employee_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "employee"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('EMP');
--> statement-breakpoint
-- @suite
CREATE TRIGGER leave_request_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "leave_request"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('LV');
--> statement-breakpoint
-- @inventory
CREATE TRIGGER location_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "location"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('LOC');
--> statement-breakpoint
-- @suite
CREATE TRIGGER expense_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "expense"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('EXP');
--> statement-breakpoint
-- @suite
CREATE TRIGGER membership_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "membership"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('MEM');
--> statement-breakpoint
-- @suite
CREATE TRIGGER payroll_run_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "payroll_run"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('RUN');
--> statement-breakpoint
-- @pos
CREATE TRIGGER pos_shift_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "pos_shift"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('SHIFT');
--> statement-breakpoint
-- @suite
CREATE TRIGGER bom_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "bom"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('BOM');
--> statement-breakpoint
-- @suite
CREATE TRIGGER production_machine_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "production_machine"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('MCH');
--> statement-breakpoint
-- @suite
CREATE TRIGGER project_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "project"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('PRJ');
--> statement-breakpoint
-- @suite
CREATE TRIGGER task_reference BEFORE INSERT OR UPDATE OF business_ref, org_id, id ON "task"
  FOR EACH ROW EXECUTE FUNCTION assign_business_ref('TSK');
--> statement-breakpoint
-- @inventory
-- Quarantine ambiguous historical scans without editing the source.
INSERT INTO item_claim (org_id, code, item_id)
SELECT org_id, lower(trim(value)), CASE WHEN count(DISTINCT id) = 1 THEN min(id::text)::uuid END
FROM product CROSS JOIN LATERAL (VALUES (sku), (barcode)) AS codes(value)
WHERE nullif(trim(value),'') IS NOT NULL GROUP BY org_id, lower(trim(value))
ON CONFLICT (org_id, code) DO UPDATE SET item_id = NULL
WHERE item_claim.item_id IS DISTINCT FROM excluded.item_id;
--> statement-breakpoint
-- @pos
-- Quarantine ambiguous historical scans without editing the source.
INSERT INTO item_claim (org_id, code, item_id)
SELECT org_id, lower(trim(value)), CASE WHEN count(DISTINCT id) = 1 THEN min(id::text)::uuid END
FROM catalog_item CROSS JOIN LATERAL (VALUES (sku), (barcode)) AS codes(value)
WHERE nullif(trim(value),'') IS NOT NULL GROUP BY org_id, lower(trim(value))
ON CONFLICT (org_id, code) DO UPDATE SET item_id = NULL
WHERE item_claim.item_id IS DISTINCT FROM excluded.item_id;
--> statement-breakpoint
-- One scan namespace for SKU and barcode. Claims survive correction or deletion.
CREATE FUNCTION claim_item_code(business uuid, owner_id uuid, value text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF nullif(trim(value),'') IS NULL THEN RETURN; END IF;
  INSERT INTO item_claim (org_id, code, item_id) VALUES (business, lower(trim(value)), owner_id)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND AND NOT EXISTS (
    SELECT FROM item_claim WHERE org_id = business AND code = lower(trim(value)) AND item_id = owner_id
  ) THEN
    RAISE EXCEPTION 'SKU or barcode already reserved' USING ERRCODE = '23505';
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION assign_item_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.org_id, NEW.id) IS DISTINCT FROM (OLD.org_id, OLD.id) THEN
    RAISE EXCEPTION 'Item identity is permanent' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.barcode IS DISTINCT FROM OLD.barcode THEN
    PERFORM claim_item_code(NEW.org_id, NEW.id, NEW.barcode);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.sku IS NOT DISTINCT FROM OLD.sku THEN RETURN NEW; END IF;
  NEW.sku := nullif(trim(NEW.sku),'');
  IF NEW.sku IS NULL THEN
    IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'SKU required on edit' USING ERRCODE = '23514'; END IF;
    LOOP
      NEW.sku := next_business_ref(NEW.org_id, 'SKU');
      INSERT INTO item_claim (org_id, code, item_id) VALUES (NEW.org_id, lower(NEW.sku), NEW.id)
      ON CONFLICT DO NOTHING;
      EXIT WHEN FOUND;
    END LOOP;
  ELSE
    PERFORM claim_item_code(NEW.org_id, NEW.id, NEW.sku);
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- @inventory
CREATE TRIGGER product_code BEFORE INSERT OR UPDATE OF sku, barcode, org_id, id ON product
  FOR EACH ROW EXECUTE FUNCTION assign_item_code();
--> statement-breakpoint
-- @pos
CREATE TRIGGER catalog_item_code BEFORE INSERT OR UPDATE OF sku, barcode, org_id, id ON catalog_item
  FOR EACH ROW EXECUTE FUNCTION assign_item_code();
--> statement-breakpoint
-- @combined
-- The stock cutover writes the product before marking its old catalog row tracked.
CREATE FUNCTION check_item_cutover() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT FROM catalog_item c JOIN product p USING (org_id,id)
    WHERE c.id = NEW.id AND c.org_id = NEW.org_id
      AND (c.status <> 'tracked' OR c.kind <> 'good' OR c.sku <> p.sku OR c.barcode IS DISTINCT FROM p.barcode)
  ) THEN
    RAISE EXCEPTION 'Only stock tracking can share item identity' USING ERRCODE = '23505';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
-- @combined
CREATE CONSTRAINT TRIGGER product_cutover AFTER INSERT ON product
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_item_cutover();
--> statement-breakpoint
-- @combined
CREATE CONSTRAINT TRIGGER catalog_item_cutover AFTER INSERT ON catalog_item
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_item_cutover();
