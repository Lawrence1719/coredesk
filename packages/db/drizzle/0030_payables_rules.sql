ALTER TABLE "payable_settings" ADD CONSTRAINT "payable_settings_values_check"
  CHECK (bill_next >= 1 AND payment_next >= 1 AND credit_next >= 1);
--> statement-breakpoint
-- What's owed never goes below zero: paid plus credited stays within the total.
ALTER TABLE "supplier_bill" ADD CONSTRAINT "supplier_bill_values_check"
  CHECK (
    status IN ('draft', 'on_hold', 'pending_approval', 'approved', 'partially_paid', 'paid', 'void')
    AND char_length(supplier_ref) BETWEEN 1 AND 80
    AND char_length(currency) = 3
    AND subtotal_cents >= 0 AND tax_cents >= 0 AND total_cents = subtotal_cents + tax_cents
    AND paid_cents >= 0 AND credited_cents >= 0
    AND paid_cents + credited_cents <= total_cents
    AND due_date >= bill_date
    AND jsonb_typeof(match_issues) = 'array'
  );
--> statement-breakpoint
ALTER TABLE "supplier_bill_line" ADD CONSTRAINT "supplier_bill_line_values_check"
  CHECK (quantity_milli > 0 AND unit_cost_cents >= 0 AND line_total_cents >= 0
    AND char_length(description) BETWEEN 1 AND 300);
--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_values_check"
  CHECK (amount_cents > 0 AND char_length(currency) = 3
    AND method IN ('bank_transfer', 'cash', 'check', 'card', 'other'));
--> statement-breakpoint
ALTER TABLE "supplier_credit" ADD CONSTRAINT "supplier_credit_values_check"
  CHECK (amount_cents > 0 AND char_length(currency) = 3 AND char_length(reason) BETWEEN 1 AND 500);
--> statement-breakpoint
ALTER TABLE "supplier_credit_application" ADD CONSTRAINT "supplier_credit_application_values_check"
  CHECK (amount_cents > 0);
--> statement-breakpoint
-- A bill's lines and amounts are fixed once it's approved; paid and void
-- bills are final; only drafts can be deleted. Payments and credits still
-- move paid_cents / credited_cents / status on approved bills.
CREATE OR REPLACE FUNCTION supplier_bill_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
      RAISE EXCEPTION 'only draft bills can be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'void' THEN
    IF (to_jsonb(NEW) - 'created_by' - 'hold_released_by' - 'updated_at')
       = (to_jsonb(OLD) - 'created_by' - 'hold_released_by' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'this bill is void and can''t change';
  END IF;
  IF OLD.status IN ('approved', 'partially_paid', 'paid') THEN
    IF NEW.supplier_id <> OLD.supplier_id OR NEW.supplier_ref <> OLD.supplier_ref
      OR NEW.total_cents <> OLD.total_cents OR NEW.subtotal_cents <> OLD.subtotal_cents
      OR NEW.tax_cents <> OLD.tax_cents OR NEW.currency <> OLD.currency
      OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
      OR NEW.bill_date <> OLD.bill_date OR NEW.due_date <> OLD.due_date THEN
      RAISE EXCEPTION 'an approved bill can''t be edited';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER supplier_bill_protect BEFORE UPDATE OR DELETE ON "supplier_bill"
  FOR EACH ROW EXECUTE FUNCTION supplier_bill_protect();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION supplier_bill_line_protect() RETURNS trigger AS $$
DECLARE
  parent_status text;
BEGIN
  SELECT status INTO parent_status FROM "supplier_bill" WHERE id = COALESCE(NEW.bill_id, OLD.bill_id);
  IF parent_status IS NULL OR parent_status IN ('draft', 'on_hold') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'bill lines are fixed once the bill is sent for approval';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER supplier_bill_line_protect BEFORE INSERT OR UPDATE OR DELETE ON "supplier_bill_line"
  FOR EACH ROW EXECUTE FUNCTION supplier_bill_line_protect();
--> statement-breakpoint
-- Credits and their applications are a record of what was agreed: append-only.
CREATE OR REPLACE FUNCTION payables_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'created_by') = (to_jsonb(OLD) - 'created_by') AND NEW.created_by IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
  END IF;
  IF EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER supplier_credit_append_only BEFORE UPDATE OR DELETE ON "supplier_credit"
  FOR EACH ROW EXECUTE FUNCTION payables_append_only();
--> statement-breakpoint
CREATE TRIGGER supplier_credit_application_append_only BEFORE UPDATE OR DELETE ON "supplier_credit_application"
  FOR EACH ROW EXECUTE FUNCTION payables_append_only();
