-- A department head is one of the organization's own employees; removing the
-- employee clears the head (and only the head column).
ALTER TABLE "hr_department" ADD CONSTRAINT "hr_department_head_fk"
  FOREIGN KEY ("head_employee_id", "org_id") REFERENCES "employee"("id", "org_id")
  ON DELETE SET NULL ("head_employee_id");
--> statement-breakpoint
ALTER TABLE "org_features" ADD CONSTRAINT "org_features_settings_check"
  CHECK (jsonb_typeof(settings) = 'object');
--> statement-breakpoint
ALTER TABLE "business_event" ADD CONSTRAINT "business_event_values_check"
  CHECK (type ~ '^[a-z_]+\.[a-z_]+$' AND jsonb_typeof(payload) = 'object');
--> statement-breakpoint
ALTER TABLE "business_event_delivery" ADD CONSTRAINT "business_event_delivery_values_check"
  CHECK (status IN ('running', 'done', 'failed') AND attempts >= 1);
--> statement-breakpoint
ALTER TABLE "approval_rule" ADD CONSTRAINT "approval_rule_values_check"
  CHECK (
    doc_type IN ('purchase_requisition', 'purchase_order', 'supplier_bill', 'expense', 'discount')
    AND char_length(name) BETWEEN 1 AND 120
    AND (min_amount_cents IS NULL OR min_amount_cents >= 0)
    AND (currency IS NULL OR char_length(currency) = 3)
    AND (min_amount_cents IS NULL OR currency IS NOT NULL)
  );
--> statement-breakpoint
ALTER TABLE "approval_rule_step" ADD CONSTRAINT "approval_rule_step_values_check"
  CHECK (
    position >= 0
    AND approver_type IN ('role', 'user', 'manager', 'department_head')
    AND (approver_type <> 'role' OR approver_role IN ('owner', 'admin'))
  );
--> statement-breakpoint
ALTER TABLE "approval_request" ADD CONSTRAINT "approval_request_values_check"
  CHECK (
    status IN ('pending', 'approved', 'rejected', 'cancelled')
    AND amount_cents >= 0
    AND char_length(currency) = 3
    AND jsonb_typeof(steps) = 'array'
    AND current_step >= 0
    AND (status = 'pending') = (decided_at IS NULL)
  );
--> statement-breakpoint
-- Decisions are the audit trail: never edited or removed while the
-- organization exists. A deleted user's link may be cleared.
CREATE OR REPLACE FUNCTION approval_decision_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'decider_id') = (to_jsonb(OLD) - 'decider_id') AND NEW.decider_id IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'approval decisions are final';
  END IF;
  IF EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RAISE EXCEPTION 'approval decisions are final';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER approval_decision_protect BEFORE UPDATE OR DELETE ON "approval_decision"
  FOR EACH ROW EXECUTE FUNCTION approval_decision_protect();
--> statement-breakpoint
-- Events are a record of what happened: never edited or removed while the
-- organization exists. A deleted user's link may be cleared.
CREATE OR REPLACE FUNCTION business_event_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'actor_id') = (to_jsonb(OLD) - 'actor_id') AND NEW.actor_id IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'business events are append-only';
  END IF;
  IF EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RAISE EXCEPTION 'business events are append-only';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER business_event_protect BEFORE UPDATE OR DELETE ON "business_event"
  FOR EACH ROW EXECUTE FUNCTION business_event_protect();
--> statement-breakpoint
ALTER TABLE "money_entry" ADD CONSTRAINT "money_entry_source_check"
  CHECK (source IN ('pos', 'invoice', 'booking', 'membership', 'purchase', 'expense', 'payroll'));
