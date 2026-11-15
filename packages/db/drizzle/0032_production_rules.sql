ALTER TABLE "production_settings" ADD CONSTRAINT "production_settings_values_check"
  CHECK (work_order_next >= 1);
--> statement-breakpoint
ALTER TABLE "bom" ADD CONSTRAINT "bom_values_check"
  CHECK (version >= 1 AND output_qty_milli > 0);
--> statement-breakpoint
-- Loops (a product in its own recipe, at any depth) are refused in code.
ALTER TABLE "bom_component" ADD CONSTRAINT "bom_component_values_check"
  CHECK (quantity_milli > 0 AND scrap_percent BETWEEN 0 AND 100);
--> statement-breakpoint
ALTER TABLE "bom_operation" ADD CONSTRAINT "bom_operation_values_check"
  CHECK (char_length(name) BETWEEN 1 AND 120 AND minutes BETWEEN 0 AND 100000 AND labour_rate_cents >= 0);
--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_values_check"
  CHECK (
    status IN ('draft', 'released', 'in_progress', 'completed', 'cancelled')
    AND source IN ('manual', 'low_stock', 'sales_order', 'planning')
    AND quantity_milli > 0 AND produced_milli >= 0 AND scrap_milli >= 0
    AND char_length(currency) = 3
    AND standard_minutes >= 0 AND labour_rate_cents >= 0
    AND material_cost_cents >= 0 AND absorbed_material_cents BETWEEN 0 AND material_cost_cents
    AND labour_minutes >= 0 AND labour_cost_cents >= 0 AND overhead_cost_cents >= 0
  );
--> statement-breakpoint
ALTER TABLE "work_order_material" ADD CONSTRAINT "work_order_material_values_check"
  CHECK (required_milli >= 0 AND issued_milli >= 0 AND issued_cost_cents >= 0);
--> statement-breakpoint
ALTER TABLE "work_order_completion" ADD CONSTRAINT "work_order_completion_values_check"
  CHECK (quantity_milli >= 0 AND scrap_milli >= 0 AND quantity_milli + scrap_milli > 0
    AND labour_minutes >= 0 AND material_cost_cents >= 0 AND labour_cost_cents >= 0
    AND overhead_cost_cents >= 0 AND unit_cost_cents >= 0);
--> statement-breakpoint
-- Completed and cancelled work orders are final; only drafts can be deleted.
CREATE OR REPLACE FUNCTION work_order_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
      RAISE EXCEPTION 'only draft work orders can be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('completed', 'cancelled') THEN
    IF (to_jsonb(NEW) - 'created_by' - 'updated_at') = (to_jsonb(OLD) - 'created_by' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'this work order is % and can''t change', OLD.status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER work_order_protect BEFORE UPDATE OR DELETE ON "work_order"
  FOR EACH ROW EXECUTE FUNCTION work_order_protect();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION work_order_completion_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'completed_by') = (to_jsonb(OLD) - 'completed_by') AND NEW.completed_by IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'work order output is append-only';
  END IF;
  IF EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RAISE EXCEPTION 'work order output is append-only';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER work_order_completion_protect BEFORE UPDATE OR DELETE ON "work_order_completion"
  FOR EACH ROW EXECUTE FUNCTION work_order_completion_protect();
