ALTER TABLE "job_settings" ADD CONSTRAINT "job_settings_values_check" CHECK (next_number >= 1);
--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_values_check"
  CHECK (
    status IN ('draft', 'in_progress', 'awaiting_signoff', 'completed', 'cancelled')
    AND pricing IN ('fixed', 'cost_plus')
    AND char_length(title) BETWEEN 1 AND 200
    AND jsonb_typeof(stages) = 'array' AND jsonb_array_length(stages) BETWEEN 1 AND 12
    AND stages_done BETWEEN 0 AND jsonb_array_length(stages)
    AND quoted_price_cents >= 0 AND markup_percent BETWEEN 0 AND 1000
    AND char_length(currency) = 3
    AND est_materials_cents >= 0 AND est_labour_minutes >= 0 AND est_other_cents >= 0
    AND labour_rate_cents >= 0
    AND deposit_percent BETWEEN 0 AND 100
    AND material_cost_cents >= 0 AND labour_minutes >= 0 AND labour_cost_cents >= 0 AND other_cost_cents >= 0
  );
--> statement-breakpoint
ALTER TABLE "job_cost" ADD CONSTRAINT "job_cost_values_check"
  CHECK (
    kind IN ('material', 'labour', 'other')
    AND char_length(description) BETWEEN 1 AND 300
    AND amount_cents >= 0 AND unit_cost_cents >= 0
    AND (kind <> 'material' OR (product_id IS NOT NULL AND quantity_milli > 0))
    AND (kind <> 'labour' OR minutes > 0)
  );
--> statement-breakpoint
-- Completed and cancelled jobs are final (their invoices can still be linked);
-- only drafts can be deleted.
CREATE OR REPLACE FUNCTION job_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
      RAISE EXCEPTION 'only draft jobs can be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('completed', 'cancelled') THEN
    IF (to_jsonb(NEW) - 'created_by' - 'assigned_to' - 'final_invoice_id' - 'updated_at')
       = (to_jsonb(OLD) - 'created_by' - 'assigned_to' - 'final_invoice_id' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'this job is % and can''t change', OLD.status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER job_protect BEFORE UPDATE OR DELETE ON "job"
  FOR EACH ROW EXECUTE FUNCTION job_protect();
--> statement-breakpoint
-- A finished job's costs are its record: no adding or removing.
CREATE OR REPLACE FUNCTION job_cost_protect() RETURNS trigger AS $$
DECLARE
  parent_status text;
BEGIN
  SELECT status INTO parent_status FROM "job" WHERE id = COALESCE(NEW.job_id, OLD.job_id);
  IF parent_status IS NULL OR parent_status NOT IN ('completed', 'cancelled') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'worker_id' - 'created_by') = (to_jsonb(OLD) - 'worker_id' - 'created_by') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'this job is % and its costs can''t change', parent_status;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER job_cost_protect BEFORE INSERT OR UPDATE OR DELETE ON "job_cost"
  FOR EACH ROW EXECUTE FUNCTION job_cost_protect();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION job_stage_log_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'done_by') = (to_jsonb(OLD) - 'done_by') AND NEW.done_by IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'the stage log is append-only';
  END IF;
  IF EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RAISE EXCEPTION 'the stage log is append-only';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER job_stage_log_protect BEFORE UPDATE OR DELETE ON "job_stage_log"
  FOR EACH ROW EXECUTE FUNCTION job_stage_log_protect();
