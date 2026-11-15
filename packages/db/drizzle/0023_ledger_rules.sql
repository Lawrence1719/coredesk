-- The money ledger is append-only: corrections are new (negative) rows.
-- Rows may still go through the cascade when their organization is deleted,
-- and a deleted user's link may be cleared.
ALTER TABLE "money_entry" ADD CONSTRAINT "money_entry_values_check"
  CHECK (amount_cents <> 0 AND char_length(currency) = 3);
--> statement-breakpoint
ALTER TABLE "membership_plan" ADD CONSTRAINT "membership_plan_till_discount_check"
  CHECK (till_discount_bp BETWEEN 0 AND 10000);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION money_entry_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'created_by') = (to_jsonb(OLD) - 'created_by') AND NEW.created_by IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'the money ledger is append-only: add a correcting entry';
  END IF;
  IF EXISTS (SELECT 1 FROM "organization" WHERE id = OLD.org_id) THEN
    RAISE EXCEPTION 'the money ledger is append-only: add a correcting entry';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER money_entry_protect BEFORE UPDATE OR DELETE ON "money_entry"
  FOR EACH ROW EXECUTE FUNCTION money_entry_protect();
