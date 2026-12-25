ALTER TABLE "booking" ADD COLUMN "charge_cents" bigint;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "charge_currency" text;--> statement-breakpoint
ALTER TABLE "money_entry" ADD COLUMN "collection_method" text;--> statement-breakpoint
ALTER TABLE "money_entry" ADD COLUMN "prior_cents" bigint;--> statement-breakpoint
CREATE UNIQUE INDEX "money_entry_collection_step" ON "money_entry" USING btree ("org_id","source","ref_id","prior_cents") WHERE "money_entry"."prior_cents" is not null;
--> statement-breakpoint
-- Null snapshots are pre-upgrade bookings. Never turn them into new debt.
ALTER TABLE booking ADD CONSTRAINT booking_charge_valid CHECK (
  (charge_cents IS NULL AND charge_currency IS NULL) OR
  (status='completed' AND charge_cents IS NOT NULL AND charge_cents>=0
    AND charge_currency IS NOT NULL AND length(charge_currency)=3)
);
--> statement-breakpoint
CREATE FUNCTION freeze_booking_charge() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF NOT EXISTS (SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
  ELSIF (NEW.id,NEW.org_id,NEW.customer_id,NEW.status,NEW.charge_cents,NEW.charge_currency,NEW.invoice_id,NEW.charged_at)
    IS NOT DISTINCT FROM
    (OLD.id,OLD.org_id,OLD.customer_id,OLD.status,OLD.charge_cents,OLD.charge_currency,OLD.invoice_id,OLD.charged_at)
    THEN RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Completed booking charges are final' USING ERRCODE='23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER freeze_booking_charge BEFORE UPDATE OR DELETE ON booking
  FOR EACH ROW WHEN (OLD.status='completed') EXECUTE FUNCTION freeze_booking_charge();
--> statement-breakpoint
-- The invoice ledger owns all invoiced amounts. Never join those to direct receipts.
CREATE VIEW service_balance WITH (security_invoker=true) AS
SELECT bill.*, receipts.paid_cents FROM (
  SELECT org_id, 'booking'::text AS source, id AS ref_id, id AS parent_id,
    customer_id, customer_name, charge_cents AS total_cents, charge_currency AS currency,
    starts_at AS created_at, NULL::text AS period_start, 'later'::text AS paid_via, 'booking'::text AS ref_type
  FROM booking WHERE status='completed' AND charge_cents>0 AND invoice_id IS NULL
  UNION ALL
  SELECT p.org_id, 'membership', p.id, m.id, m.customer_id, c.name, p.price_cents, p.currency,
    p.created_at, to_char(p.start_day,'YYYY-MM-DD'), p.paid_via, 'membership_period'
  FROM membership_period p JOIN membership m ON (m.org_id,m.id)=(p.org_id,p.membership_id)
    JOIN customer c ON (c.org_id,c.id)=(m.org_id,m.customer_id)
  WHERE p.paid_via IN ('later','cash','card','other') AND p.price_cents>0 AND p.invoice_id IS NULL
) bill CROSS JOIN LATERAL (
  SELECT coalesce(sum(e.amount_cents),0)::bigint AS paid_cents FROM money_entry e
  WHERE (e.org_id,e.source,e.ref_type,e.ref_id)=(bill.org_id,bill.source,bill.ref_type,bill.ref_id)
) receipts;
--> statement-breakpoint
CREATE FUNCTION guard_service_receipt() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE bill service_balance%ROWTYPE; roles text[]; required_action text;
BEGIN
  IF NEW.source NOT IN ('booking','membership') THEN
    IF NEW.collection_method IS NOT NULL OR NEW.prior_cents IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid collection source' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  required_action := CASE NEW.source WHEN 'booking' THEN 'write' ELSE 'sell' END;
  SELECT regexp_split_to_array(role,'\s*,\s*') INTO roles FROM member
    WHERE organization_id=NEW.org_id AND user_id=NEW.created_by FOR SHARE;
  IF roles IS NULL OR locked_org_settings(NEW.org_id)->'modules'->(NEW.source || 's')='false'::jsonb
    OR NOT (roles && ARRAY['owner','admin','member'] OR EXISTS (
      SELECT FROM organization_role WHERE organization_id=NEW.org_id AND role=ANY(roles)
        AND permission::jsonb->NEW.source @> jsonb_build_array(required_action) FOR SHARE
    )) THEN
    RAISE EXCEPTION 'Not allowed to record this payment' USING ERRCODE='42501';
  END IF;

  -- Serialize collectors before reading the sum. The unique step also catches
  -- a replay under a transaction snapshot that can't see a concurrent receipt.
  IF NEW.source='booking' THEN
    PERFORM FROM booking WHERE org_id=NEW.org_id AND id=NEW.ref_id FOR UPDATE;
  ELSE
    PERFORM FROM membership_period WHERE org_id=NEW.org_id AND id=NEW.ref_id FOR UPDATE;
  END IF;
  SELECT * INTO bill FROM service_balance
    WHERE org_id=NEW.org_id AND source=NEW.source AND ref_id=NEW.ref_id;
  IF NOT FOUND OR bill.customer_id IS DISTINCT FROM NEW.customer_id OR bill.currency<>NEW.currency
    OR NEW.ref_type<>bill.ref_type OR NEW.prior_cents IS DISTINCT FROM bill.paid_cents
    OR NEW.amount_cents<=0 OR NEW.amount_cents>bill.total_cents-bill.paid_cents
    OR (NEW.currency='JPY' AND NEW.amount_cents%100<>0)
    OR coalesce(NEW.collection_method,'') NOT IN ('cash','card','other')
    OR (bill.paid_via<>'later' AND (NEW.collection_method<>bill.paid_via OR NEW.amount_cents<>bill.total_cents))
  THEN
    RAISE EXCEPTION 'Invalid or stale service payment' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_service_receipt BEFORE INSERT ON money_entry
  FOR EACH ROW EXECUTE FUNCTION guard_service_receipt();
