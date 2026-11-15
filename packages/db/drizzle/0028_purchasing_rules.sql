-- A product's preferred supplier is one of the organization's contacts;
-- removing the contact clears it (and only it).
ALTER TABLE "product" ADD CONSTRAINT "product_preferred_supplier_fk"
  FOREIGN KEY ("preferred_supplier_id", "org_id") REFERENCES "customer"("id", "org_id")
  ON DELETE SET NULL ("preferred_supplier_id");
--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_replenishment_check"
  CHECK (replenishment IN ('buy', 'make_to_stock', 'make_to_order'));
--> statement-breakpoint
ALTER TABLE "purchase_settings" ADD CONSTRAINT "purchase_settings_values_check"
  CHECK (request_next >= 1 AND order_next >= 1 AND receipt_next >= 1 AND return_next >= 1);
--> statement-breakpoint
ALTER TABLE "supplier_profile" ADD CONSTRAINT "supplier_profile_values_check"
  CHECK (payment_terms_days BETWEEN 0 AND 365 AND lead_time_days BETWEEN 0 AND 365 AND char_length(currency) = 3);
--> statement-breakpoint
ALTER TABLE "supplier_price" ADD CONSTRAINT "supplier_price_values_check"
  CHECK (unit_cost_cents >= 0 AND min_qty_milli >= 0 AND char_length(currency) = 3
    AND (lead_time_days IS NULL OR lead_time_days BETWEEN 0 AND 365));
--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD CONSTRAINT "purchase_requisition_values_check"
  CHECK (
    status IN ('draft', 'submitted', 'approved', 'rejected', 'ordered', 'cancelled')
    AND source IN ('manual', 'low_stock')
    AND char_length(title) BETWEEN 1 AND 200
    AND estimated_total_cents >= 0
    AND char_length(currency) = 3
  );
--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_values_check"
  CHECK (quantity_milli > 0 AND est_unit_cost_cents >= 0 AND char_length(description) BETWEEN 1 AND 300);
--> statement-breakpoint
ALTER TABLE "supplier_quote" ADD CONSTRAINT "supplier_quote_values_check"
  CHECK (status IN ('received', 'chosen', 'declined') AND total_cents >= 0 AND char_length(currency) = 3
    AND (lead_time_days IS NULL OR lead_time_days BETWEEN 0 AND 365));
--> statement-breakpoint
ALTER TABLE "supplier_quote_line" ADD CONSTRAINT "supplier_quote_line_values_check"
  CHECK (unit_cost_cents >= 0);
--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_values_check"
  CHECK (
    status IN ('draft', 'pending_approval', 'approved', 'sent', 'partially_received', 'received', 'closed', 'cancelled')
    AND subtotal_cents >= 0 AND tax_cents >= 0 AND total_cents = subtotal_cents + tax_cents
    AND char_length(currency) = 3
    AND payment_terms_days BETWEEN 0 AND 365
  );
--> statement-breakpoint
-- Received never exceeds what can be accounted for: accepted plus rejected are
-- what arrived; returns come out of those.
ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_values_check"
  CHECK (
    quantity_milli > 0 AND unit_cost_cents >= 0 AND line_total_cents >= 0
    AND accepted_milli >= 0 AND rejected_milli >= 0
    AND returned_rejected_milli BETWEEN 0 AND rejected_milli
    AND returned_stock_milli BETWEEN 0 AND accepted_milli
    AND char_length(description) BETWEEN 1 AND 300
  );
--> statement-breakpoint
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_values_check"
  CHECK (accepted_milli >= 0 AND rejected_milli >= 0 AND accepted_milli + rejected_milli > 0 AND unit_cost_cents >= 0);
--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_values_check"
  CHECK (status IN ('sent', 'credited') AND total_cents >= 0 AND char_length(currency) = 3
    AND char_length(reason) BETWEEN 1 AND 500);
--> statement-breakpoint
ALTER TABLE "purchase_return_line" ADD CONSTRAINT "purchase_return_line_values_check"
  CHECK (quantity_milli > 0 AND unit_cost_cents >= 0);
--> statement-breakpoint
-- An order's lines are fixed once it leaves draft; only the received and
-- returned counters move (and a cancelled order lets go of its request lines).
CREATE OR REPLACE FUNCTION purchase_order_line_protect() RETURNS trigger AS $$
DECLARE
  parent_status text;
BEGIN
  SELECT status INTO parent_status FROM "purchase_order" WHERE id = COALESCE(NEW.purchase_order_id, OLD.purchase_order_id);
  IF parent_status IS NULL OR parent_status = 'draft' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'purchase order lines are fixed once the order leaves draft';
  END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'purchase order lines are fixed once the order leaves draft';
  END IF;
  IF NEW.product_id IS DISTINCT FROM OLD.product_id
    OR NEW.description IS DISTINCT FROM OLD.description
    OR NEW.quantity_milli <> OLD.quantity_milli
    OR NEW.unit_cost_cents <> OLD.unit_cost_cents
    OR NEW.line_total_cents <> OLD.line_total_cents
    OR NEW.purchase_order_id <> OLD.purchase_order_id
    OR (NEW.requisition_line_id IS DISTINCT FROM OLD.requisition_line_id AND parent_status <> 'cancelled') THEN
    RAISE EXCEPTION 'purchase order lines are fixed once the order leaves draft';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER purchase_order_line_protect BEFORE INSERT OR UPDATE OR DELETE ON "purchase_order_line"
  FOR EACH ROW EXECUTE FUNCTION purchase_order_line_protect();
--> statement-breakpoint
-- Closed and cancelled orders are final; only drafts can be deleted.
-- (The organization being deleted cascades through.)
CREATE OR REPLACE FUNCTION purchase_order_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
      RAISE EXCEPTION 'only draft purchase orders can be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('closed', 'cancelled') THEN
    IF (to_jsonb(NEW) - 'created_by' - 'updated_at') = (to_jsonb(OLD) - 'created_by' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'this purchase order is % and can''t change', OLD.status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER purchase_order_protect BEFORE UPDATE OR DELETE ON "purchase_order"
  FOR EACH ROW EXECUTE FUNCTION purchase_order_protect();
--> statement-breakpoint
-- Receipts and returns are records of goods moving: append-only.
CREATE OR REPLACE FUNCTION purchasing_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME IN ('goods_receipt', 'purchase_return')
      AND (to_jsonb(NEW) - 'received_by' - 'created_by') = (to_jsonb(OLD) - 'received_by' - 'created_by') THEN
      RETURN NEW;
    END IF;
    -- A return's status moves to credited when the supplier credits it.
    IF TG_TABLE_NAME = 'purchase_return'
      AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status')
      AND OLD.status = 'sent' AND NEW.status = 'credited' THEN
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
CREATE TRIGGER goods_receipt_append_only BEFORE UPDATE OR DELETE ON "goods_receipt"
  FOR EACH ROW EXECUTE FUNCTION purchasing_append_only();
--> statement-breakpoint
CREATE TRIGGER goods_receipt_line_append_only BEFORE UPDATE OR DELETE ON "goods_receipt_line"
  FOR EACH ROW EXECUTE FUNCTION purchasing_append_only();
--> statement-breakpoint
CREATE TRIGGER purchase_return_append_only BEFORE UPDATE OR DELETE ON "purchase_return"
  FOR EACH ROW EXECUTE FUNCTION purchasing_append_only();
--> statement-breakpoint
CREATE TRIGGER purchase_return_line_append_only BEFORE UPDATE OR DELETE ON "purchase_return_line"
  FOR EACH ROW EXECUTE FUNCTION purchasing_append_only();
