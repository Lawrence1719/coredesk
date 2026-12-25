-- POS accounting D1–D4: new receipts only, one balanced posting per source.
-- The server owns database access; checkout never accepts user-supplied account entries.
CREATE TABLE "pos_journal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"refund_id" uuid,
	"currency" text NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pos_journal_id_org_uq" UNIQUE("id","org_id"),
	CONSTRAINT "pos_journal_refund_uq" UNIQUE("refund_id")
);
--> statement-breakpoint
CREATE TABLE "pos_journal_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"journal_id" uuid NOT NULL,
	"sale_line_id" uuid,
	"account" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"unit_cost_cents" bigint,
	"missing_cost" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pos_journal_start" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos_journal" ADD CONSTRAINT "pos_journal_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_journal" ADD CONSTRAINT "pos_journal_sale_id_org_id_pos_sale_id_org_id_fk" FOREIGN KEY ("sale_id","org_id") REFERENCES "public"."pos_sale"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_journal" ADD CONSTRAINT "pos_journal_refund_id_org_id_pos_refund_id_org_id_fk" FOREIGN KEY ("refund_id","org_id") REFERENCES "public"."pos_refund"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_journal_line" ADD CONSTRAINT "pos_journal_line_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_journal_line" ADD CONSTRAINT "pos_journal_line_journal_id_org_id_pos_journal_id_org_id_fk" FOREIGN KEY ("journal_id","org_id") REFERENCES "public"."pos_journal"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_journal_line" ADD CONSTRAINT "pos_journal_line_sale_line_id_org_id_pos_sale_line_id_org_id_fk" FOREIGN KEY ("sale_line_id","org_id") REFERENCES "public"."pos_sale_line"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_journal_start" ADD CONSTRAINT "pos_journal_start_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pos_journal_sale_uq" ON "pos_journal" USING btree ("sale_id") WHERE "pos_journal"."refund_id" is null;--> statement-breakpoint
CREATE INDEX "pos_journal_period_idx" ON "pos_journal" USING btree ("org_id","posted_at");--> statement-breakpoint
CREATE INDEX "pos_journal_line_header_idx" ON "pos_journal_line" USING btree ("journal_id");
--> statement-breakpoint
ALTER TABLE pos_journal_line ADD CONSTRAINT pos_journal_accounts CHECK (
  account IN ('cash','card','other','sales','tax','cogs','inventory')
  AND (sale_line_id IS NULL) = (account IN ('cash','card','other'))
  AND (unit_cost_cents IS NULL OR (unit_cost_cents > 0 AND account = 'cogs'))
  AND (NOT missing_cost OR account = 'sales')
);
--> statement-breakpoint
CREATE INDEX pos_refund_line_sale_idx ON pos_refund_line(sale_line_id);
--> statement-breakpoint
-- Only nested inserts from posting/activation, or an organization cascade.
CREATE FUNCTION guard_pos_journal() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND pg_trigger_depth() = 2 THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' AND NOT pos_org_alive(OLD.org_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'POS journal is read-only' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER pos_journal_guard BEFORE INSERT OR UPDATE OR DELETE ON pos_journal
FOR EACH ROW EXECUTE FUNCTION guard_pos_journal();
--> statement-breakpoint
CREATE TRIGGER pos_journal_line_guard BEFORE INSERT OR UPDATE OR DELETE ON pos_journal_line
FOR EACH ROW EXECUTE FUNCTION guard_pos_journal();
--> statement-breakpoint
CREATE TRIGGER pos_journal_start_guard BEFORE INSERT OR UPDATE OR DELETE ON pos_journal_start
FOR EACH ROW EXECUTE FUNCTION guard_pos_journal();
--> statement-breakpoint
CREATE FUNCTION pos_journal_enabled(settings jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT settings @> '{"modules":{"pos":true},"automation":{"posJournal":true}}'::jsonb
$$;
--> statement-breakpoint
CREATE FUNCTION start_pos_journal() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO pos_journal_start(org_id) VALUES (NEW.org_id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER pos_journal_activate AFTER INSERT OR UPDATE OF settings ON org_features
FOR EACH ROW WHEN (pos_journal_enabled(NEW.settings)) EXECUTE FUNCTION start_pos_journal();
--> statement-breakpoint
-- Reverse only the incremental share. Integer cents and numeric multiplication
-- keep fractional quantities exact, even on the final cent of a split refund.
CREATE FUNCTION pos_reversal(total bigint, part bigint, cumulative bigint, basis bigint)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN basis = 0 THEN 0 ELSE
    round(total::numeric * cumulative / basis) - round(total::numeric * (cumulative-part) / basis)
  END::bigint
$$;
--> statement-breakpoint
-- Deferred until the receipt, payments, stock and refund details are complete.
-- A posting error aborts their transaction, not a later background job.
CREATE FUNCTION post_pos_journal() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  receipt pos_sale%ROWTYPE;
  original uuid;
  journal uuid;
  refund uuid;
  item record;
  unit_cost bigint;
  cost bigint;
  tax bigint;
  paid bigint;
  returned bigint;
  restocked bigint;
  refunded bigint;
  line_total numeric := 0;
  line_tax numeric := 0;
  expected bigint;
  later_amount bigint;
  later_stock bigint;
BEGIN
  IF NOT EXISTS (SELECT FROM org_features WHERE org_id = NEW.org_id AND pos_journal_enabled(settings))
    THEN RETURN NULL; END IF;

  IF TG_TABLE_NAME = 'pos_sale' THEN
    receipt := NEW;
    expected := receipt.total_cents;
  ELSE
    refund := NEW.id;
    SELECT * INTO STRICT receipt FROM pos_sale WHERE org_id = NEW.org_id AND id = NEW.sale_id FOR UPDATE;
    SELECT id INTO original FROM pos_journal
      WHERE org_id = NEW.org_id AND sale_id = receipt.id AND refund_id IS NULL;
    -- No historic cost reconstruction. The report flags this unposted refund.
    IF original IS NULL THEN RETURN NULL; END IF;
    expected := NEW.amount_cents;
  END IF;
  IF NOT EXISTS (SELECT FROM pos_settings WHERE org_id = NEW.org_id AND currency = receipt.currency)
    THEN RAISE EXCEPTION 'POS journal currency mismatch' USING ERRCODE = '23514'; END IF;

  INSERT INTO pos_journal(org_id, sale_id, refund_id, currency, posted_at)
    VALUES (NEW.org_id, receipt.id, refund, receipt.currency, NEW.created_at) RETURNING id INTO journal;

  IF refund IS NULL THEN
    INSERT INTO pos_journal_line(org_id,journal_id,account,amount_cents)
      SELECT org_id,journal,tender,amount_cents FROM pos_payment
      WHERE org_id = NEW.org_id AND sale_id = receipt.id;
  ELSE
    INSERT INTO pos_journal_line(org_id,journal_id,account,amount_cents)
      VALUES (NEW.org_id,journal,NEW.tender,-expected);
  END IF;

  FOR item IN
    SELECT l.*, r.amount_cents AS reversal, r.quantity_milli AS qty_back
    FROM pos_sale_line l
    LEFT JOIN (
      SELECT sale_line_id, sum(amount_cents)::bigint amount_cents, sum(quantity_milli)::bigint quantity_milli
      FROM pos_refund_line WHERE refund_id = refund AND org_id = NEW.org_id GROUP BY sale_line_id
    ) r ON r.sale_line_id = l.id
    WHERE l.sale_id = receipt.id AND l.org_id = NEW.org_id AND (refund IS NULL OR r.sale_line_id IS NOT NULL)
  LOOP
    unit_cost := NULL;
    cost := 0;
    IF refund IS NULL THEN
      paid := item.total_cents;
      tax := item.tax_cents;
      IF item.product_id IS NOT NULL THEN
        -- This branch is never executed in the standalone, catalog-only POS.
        SELECT nullif(cost_cents,0) INTO STRICT unit_cost FROM product
          WHERE id = item.product_id AND org_id = NEW.org_id AND currency = receipt.currency
          FOR NO KEY UPDATE;
        cost := coalesce(round(unit_cost::numeric * item.quantity_milli / 1000),0);
      END IF;
    ELSE
      -- The sale lock serializes refunds. Include even returns made during a
      -- pause in the cumulative basis, but never post those returns retroactively.
      -- When several returns are batched, only allocate through the current
      -- return, not the other, still-deferred postings in this transaction.
      SELECT sum(rl.amount_cents), sum(rl.quantity_milli),
             coalesce(sum(rl.quantity_milli) FILTER (WHERE r.restocked),0),
             coalesce(sum(rl.amount_cents) FILTER (WHERE pending),0),
             coalesce(sum(rl.quantity_milli) FILTER (WHERE pending AND r.restocked),0)
        INTO refunded, returned, restocked, later_amount, later_stock
        FROM pos_refund_line rl JOIN pos_refund r ON r.id = rl.refund_id
        CROSS JOIN LATERAL (SELECT r.id <> refund AND r.xmin = pg_current_xact_id()::xid
          AND NOT EXISTS (SELECT FROM pos_journal WHERE refund_id = r.id) AS pending) batch
        WHERE rl.sale_line_id = item.id AND rl.org_id = NEW.org_id AND r.sale_id = receipt.id;
      IF returned > item.quantity_milli OR refunded > item.total_cents
         OR returned <> item.refunded_qty_milli OR refunded <> item.refunded_cents THEN
        RAISE EXCEPTION 'POS refund exceeds or differs from receipt' USING ERRCODE = '23514';
      END IF;
      refunded := refunded - later_amount;
      restocked := restocked - later_stock;
      paid := -item.reversal;
      tax := -pos_reversal(item.tax_cents,item.reversal,refunded,item.total_cents);
      IF item.product_id IS NOT NULL THEN
        SELECT unit_cost_cents, amount_cents INTO unit_cost, cost FROM pos_journal_line
          WHERE journal_id = original AND sale_line_id = item.id AND account = 'cogs';
        cost := CASE WHEN NEW.restocked AND unit_cost IS NOT NULL
          THEN -pos_reversal(cost,item.qty_back,restocked,item.quantity_milli) ELSE 0 END;
      END IF;
    END IF;
    IF abs(tax) > abs(paid) THEN RAISE EXCEPTION 'Invalid POS tax' USING ERRCODE = '23514'; END IF;
    line_total := line_total + paid;
    line_tax := line_tax + tax;
    INSERT INTO pos_journal_line(org_id,journal_id,sale_line_id,account,amount_cents,missing_cost)
      VALUES (NEW.org_id,journal,item.id,'sales',tax-paid,item.product_id IS NOT NULL AND unit_cost IS NULL);
    IF tax <> 0 THEN
      INSERT INTO pos_journal_line(org_id,journal_id,sale_line_id,account,amount_cents)
        VALUES (NEW.org_id,journal,item.id,'tax',-tax);
    END IF;
    IF unit_cost IS NOT NULL AND (refund IS NULL OR cost <> 0) THEN
      INSERT INTO pos_journal_line(org_id,journal_id,sale_line_id,account,amount_cents,unit_cost_cents)
        VALUES (NEW.org_id,journal,item.id,'cogs',cost,unit_cost),
               (NEW.org_id,journal,item.id,'inventory',-cost,NULL);
    END IF;
  END LOOP;
  IF NOT FOUND OR (refund IS NULL AND (line_total <> expected OR line_tax <> receipt.tax_cents))
     OR (refund IS NOT NULL AND line_total <> -expected)
     OR (SELECT sum(amount_cents) FROM pos_journal_line WHERE journal_id = journal) <> 0 THEN
    RAISE EXCEPTION 'Unbalanced POS journal' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION post_pos_journal(), start_pos_journal() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON pos_journal, pos_journal_line, pos_journal_start FROM PUBLIC;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER post_pos_sale AFTER INSERT ON pos_sale
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_pos_journal();
--> statement-breakpoint
-- Run after reviewed_refund_complete so approval errors keep their specific message.
CREATE CONSTRAINT TRIGGER write_pos_refund_journal AFTER INSERT ON pos_refund
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_pos_journal();
--> statement-breakpoint
-- Existing POS guards forbid changing amounts; also seal the set of details.
CREATE FUNCTION guard_posted_pos_details() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'pos_refund_line' THEN
    IF NOT EXISTS (SELECT FROM pos_refund r JOIN pos_sale_line l ON l.sale_id = r.sale_id
       WHERE r.id = NEW.refund_id AND l.id = NEW.sale_line_id AND r.org_id = NEW.org_id
       FOR UPDATE OF r) OR EXISTS (SELECT FROM pos_journal WHERE refund_id = NEW.refund_id) THEN
      RAISE EXCEPTION 'Invalid or posted refund' USING ERRCODE = '23514';
    END IF;
  ELSE
    PERFORM FROM pos_sale WHERE id = NEW.sale_id FOR UPDATE;
    IF EXISTS (SELECT FROM pos_journal WHERE sale_id = NEW.sale_id AND refund_id IS NULL) THEN
      RAISE EXCEPTION 'Receipt already posted' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER seal_pos_payments BEFORE INSERT ON pos_payment
FOR EACH ROW EXECUTE FUNCTION guard_posted_pos_details();
--> statement-breakpoint
CREATE TRIGGER seal_pos_items BEFORE INSERT ON pos_sale_line
FOR EACH ROW EXECUTE FUNCTION guard_posted_pos_details();
--> statement-breakpoint
CREATE TRIGGER seal_pos_returns BEFORE INSERT ON pos_refund_line
FOR EACH ROW EXECUTE FUNCTION guard_posted_pos_details();
