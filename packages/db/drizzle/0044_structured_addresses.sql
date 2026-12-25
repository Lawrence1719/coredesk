ALTER TABLE "customer" ADD COLUMN "address_book" jsonb;--> statement-breakpoint
ALTER TABLE "employee" ADD COLUMN "address_book" jsonb;--> statement-breakpoint
ALTER TABLE "location" ADD COLUMN "address_book" jsonb;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "billing_address" text;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "issuer_details" text;--> statement-breakpoint
-- Older finalized documents originally read live addresses. Freeze what they
-- display at migration time, including missing addresses, without parsing them.
UPDATE invoice i SET billing_address = c.address,
  issuer_details = COALESCE(NULLIF(f.settings #>> '{documents,details}', ''), s.business_details)
FROM customer c
LEFT JOIN org_features f ON f.org_id = c.org_id
LEFT JOIN invoice_settings s ON s.org_id = c.org_id
WHERE i.status <> 'draft' AND c.id = i.customer_id AND c.org_id = i.org_id;
--> statement-breakpoint
CREATE FUNCTION protect_invoice_addresses() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' AND (NEW.billing_address IS DISTINCT FROM OLD.billing_address
      OR NEW.issuer_details IS DISTINCT FROM OLD.issuer_details) THEN
    RAISE EXCEPTION 'Cannot change addresses on a finalized invoice';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_address_lock BEFORE UPDATE OF billing_address, issuer_details ON invoice
  FOR EACH ROW EXECUTE FUNCTION protect_invoice_addresses();
