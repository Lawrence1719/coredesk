ALTER TABLE "approval_request" ADD COLUMN "retail_payload" jsonb;--> statement-breakpoint
ALTER TABLE "approval_request" ADD COLUMN "executed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "catalog_item" ADD COLUMN "tracking_started_at" timestamp with time zone;
--> statement-breakpoint
-- Retail policy: a review freezes the values, not the money or stock.
-- Existing organizations with no matching rule keep direct execution.
ALTER TABLE approval_rule DROP CONSTRAINT approval_rule_values_check,
  ADD CONSTRAINT approval_rule_values_check CHECK (
    doc_type IN ('purchase_requisition','purchase_order','supplier_bill','expense','discount','pos_refund','stock_variance')
    AND char_length(name) BETWEEN 1 AND 120
    AND (min_amount_cents IS NULL OR min_amount_cents >= 0)
    AND (currency IS NULL OR char_length(currency) = 3)
    AND (min_amount_cents IS NULL OR currency IS NOT NULL)
    AND (doc_type NOT IN ('pos_refund','stock_variance') OR (department_id IS NULL AND category IS NULL))
  );
--> statement-breakpoint
CREATE UNIQUE INDEX approval_retail_unfinished ON approval_request(org_id,doc_type,doc_id)
  WHERE retail_payload IS NOT NULL AND status IN ('pending','approved') AND executed_at IS NULL;
--> statement-breakpoint
CREATE FUNCTION protect_retail_review() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF OLD.retail_payload IS NOT NULL AND
    ((to_jsonb(NEW) - ARRAY['requester_id','status','current_step','decided_at','executed_at'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['requester_id','status','current_step','decided_at','executed_at'])
      OR (NEW.requester_id IS DISTINCT FROM OLD.requester_id AND NEW.requester_id IS NOT NULL)
      OR (NEW.executed_at IS DISTINCT FROM OLD.executed_at AND pg_trigger_depth()=1)
      OR (OLD.executed_at IS NOT NULL AND (NEW.executed_at IS DISTINCT FROM OLD.executed_at OR NEW.status <> OLD.status))
      OR (OLD.status <> 'pending' AND NEW.status <> OLD.status AND NOT (OLD.status='approved' AND NEW.status='cancelled'))) THEN
    RAISE EXCEPTION 'Reviewed details cannot be changed' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER retail_review_snapshot BEFORE UPDATE ON approval_request
  FOR EACH ROW EXECUTE FUNCTION protect_retail_review();
--> statement-breakpoint
CREATE FUNCTION protect_retail_shutdown() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF EXISTS (SELECT FROM approval_request r WHERE r.org_id=NEW.org_id
    AND r.status IN ('pending','approved') AND r.executed_at IS NULL AND r.retail_payload IS NOT NULL
    AND ((r.doc_type='pos_refund' AND NEW.settings #> '{modules,pos}'='false'::jsonb)
      OR ((r.doc_type='stock_variance' OR r.retail_payload->>'restocked'='true')
        AND NEW.settings #> '{modules,inventory}'='false'::jsonb))) THEN
    RAISE EXCEPTION 'Resolve pending retail reviews before disabling this module' USING ERRCODE='check_violation', CONSTRAINT='retail_review_shutdown';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER retail_review_shutdown BEFORE UPDATE OF settings ON org_features
  FOR EACH ROW EXECUTE FUNCTION protect_retail_shutdown();
--> statement-breakpoint
-- The posting uses the approved request UUID as its primary key. A rollback
-- undoes consumption, and two executions cannot both acquire the same review.
CREATE FUNCTION guard_retail_post() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
  kind_name text := TG_ARGV[0];
  config jsonb;
  target uuid;
  amount bigint;
  cur text;
  req approval_request%ROWTYPE;
  snapshot jsonb;
  balance bigint;
  unit_cost bigint;
  revision bigint;
BEGIN
  config := locked_org_settings(NEW.org_id);
  IF kind_name='stock_variance' THEN
    IF NEW.kind <> 'count' OR NEW.quantity_milli=0 THEN RETURN NEW; END IF;
    target := NEW.product_id;
    SELECT round(abs(NEW.quantity_milli::numeric)*cost_cents/1000),currency,cost_cents INTO STRICT amount,cur,unit_cost
      FROM product WHERE id=target AND org_id=NEW.org_id;
  ELSE
    target := NEW.sale_id;
    amount := NEW.amount_cents;
    SELECT currency,refunded_cents INTO STRICT cur,balance FROM pos_sale WHERE id=target AND org_id=NEW.org_id FOR UPDATE;
  END IF;
  SELECT * INTO req FROM approval_request WHERE org_id=NEW.org_id AND doc_type=kind_name AND doc_id=target
    AND retail_payload IS NOT NULL AND status IN ('pending','approved') AND executed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    IF (config #> '{approvals,enabled}') IS DISTINCT FROM 'false'::jsonb AND EXISTS (
      SELECT FROM approval_rule r WHERE r.org_id=NEW.org_id AND r.doc_type=kind_name AND r.active
        AND (r.min_amount_cents IS NULL OR (r.currency=cur AND r.min_amount_cents<=amount))) THEN
      RAISE EXCEPTION 'A matching approval is required' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  snapshot := req.retail_payload;
  IF req.status <> 'approved' OR req.id <> NEW.id OR req.amount_cents <> amount OR req.currency <> cur
    OR req.requester_id IS NULL OR req.requester_id IS DISTINCT FROM NEW.created_by
    OR jsonb_array_length(req.steps)=0 OR EXISTS (
      SELECT FROM generate_series(0,jsonb_array_length(req.steps)-1) n WHERE NOT EXISTS (
        SELECT FROM approval_decision d WHERE d.org_id=NEW.org_id AND d.request_id=req.id AND d.step=n AND d.approved)) THEN
    RAISE EXCEPTION 'A matching approval is required' USING ERRCODE='check_violation';
  END IF;
  IF kind_name='stock_variance' THEN
    SELECT count(*) INTO revision FROM stock_movement
      WHERE org_id=NEW.org_id AND product_id=target AND location_id=NEW.location_id;
    IF NOT (snapshot @> jsonb_build_object('version',revision,'cost',unit_cost,'locationId',NEW.location_id,'counted',NEW.balance_after_milli,
          'current',NEW.balance_after_milli-NEW.quantity_milli,'note',NEW.note)) THEN
      RAISE EXCEPTION 'Count differs from approval' USING ERRCODE='check_violation';
    END IF;
  ELSE
    IF NOT (snapshot @> jsonb_build_object('shiftId',NEW.shift_id,'reason',NEW.reason,'tender',NEW.tender,
          'restocked',NEW.restocked,'refunded',balance)) THEN
      RAISE EXCEPTION 'Refund differs from approval' USING ERRCODE='check_violation';
    END IF;
  END IF;
  UPDATE approval_request SET executed_at=now() WHERE id=req.id;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- @inventory
CREATE TRIGGER reviewed_count BEFORE INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.kind='count') EXECUTE FUNCTION guard_retail_post('stock_variance');
--> statement-breakpoint
-- @pos
CREATE TRIGGER reviewed_refund BEFORE INSERT ON pos_refund FOR EACH ROW EXECUTE FUNCTION guard_retail_post('pos_refund');
--> statement-breakpoint
-- @pos
CREATE FUNCTION check_refund_details() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE payload jsonb;
BEGIN
  SELECT retail_payload INTO payload FROM approval_request WHERE id=NEW.refund_id AND org_id=NEW.org_id AND doc_type='pos_refund';
  IF FOUND AND NOT (payload->'lines' @> jsonb_build_array(jsonb_build_object('lineId',NEW.sale_line_id,'quantity',NEW.quantity_milli,'amount',NEW.amount_cents))) THEN
    RAISE EXCEPTION 'Refund line differs from approval' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- @pos
CREATE TRIGGER reviewed_refund_line BEFORE INSERT ON pos_refund_line FOR EACH ROW EXECUTE FUNCTION check_refund_details();
--> statement-breakpoint
-- @pos
CREATE FUNCTION guard_catalog_sale() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF NEW.catalog_item_id IS NOT NULL THEN
    PERFORM FROM catalog_item WHERE id=NEW.catalog_item_id AND org_id=NEW.org_id AND status='active'
      AND price_cents=NEW.unit_price_cents FOR SHARE;
    IF NOT FOUND OR NEW.product_id IS NOT NULL THEN
      RAISE EXCEPTION 'Catalog item has changed; refresh the till' USING ERRCODE='check_violation';
    END IF;
  ELSIF NEW.product_id IS NOT NULL AND (
     locked_org_settings(NEW.org_id) #> '{modules,inventory}'='false'::jsonb OR NOT EXISTS (
       SELECT FROM pos_sale s JOIN pos_register r ON r.id=s.register_id AND r.org_id=s.org_id
       WHERE s.id=NEW.sale_id AND s.org_id=NEW.org_id AND r.location_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'Tracked sale needs inventory and a stock location' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- @pos
CREATE TRIGGER catalog_sale_guard BEFORE INSERT ON pos_sale_line FOR EACH ROW EXECUTE FUNCTION guard_catalog_sale();
--> statement-breakpoint
-- Keep named and role-based retail decisions independent of HR. Match the
-- engine's owner fallback when a named approver left or cannot self-review.
CREATE FUNCTION check_retail_reviewer() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
  r approval_request%ROWTYPE;
  s jsonb;
  roles text[];
  designated uuid;
BEGIN
  SELECT * INTO r FROM approval_request WHERE id=NEW.request_id AND org_id=NEW.org_id FOR UPDATE;
  IF r.retail_payload IS NULL THEN RETURN NEW; END IF;
  s := r.steps->NEW.step;
  SELECT string_to_array(replace(role, ', ', ','), ',') INTO roles FROM member
    WHERE organization_id=NEW.org_id AND user_id=NEW.decider_id;
  IF NOT NEW.approved AND nullif(btrim(NEW.note),'') IS NULL THEN
    RAISE EXCEPTION 'A rejection needs a reason' USING ERRCODE='check_violation';
  END IF;
  IF s->>'approverType'='user' THEN
    designated := (s->>'approverUserId')::uuid;
    IF designated=NEW.decider_id THEN RETURN NEW; END IF;
    IF EXISTS (SELECT FROM member WHERE organization_id=NEW.org_id AND user_id=designated)
        AND (designated IS DISTINCT FROM r.requester_id
             OR locked_org_settings(NEW.org_id) #> '{approvals,allowSelfApproval}' IS NOT DISTINCT FROM 'true'::jsonb) THEN
      RAISE EXCEPTION 'Not the designated reviewer' USING ERRCODE='check_violation';
    END IF;
  ELSIF s->>'approverType'='role' AND s->>'approverRole'='admin' AND 'admin'=ANY(roles) THEN
    RETURN NEW;
  END IF;
  IF NOT coalesce('owner'=ANY(roles),false) THEN
    RAISE EXCEPTION 'Not eligible for this review' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER retail_reviewer BEFORE INSERT ON approval_decision FOR EACH ROW EXECUTE FUNCTION check_retail_reviewer();
--> statement-breakpoint
-- @pos
CREATE FUNCTION check_catalog_tracking() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.status='tracked' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Tracking cannot be reversed' USING ERRCODE='check_violation';
  END IF;
  IF (NEW.status='tracked') <> (NEW.tracking_started_at IS NOT NULL) OR
      (NEW.status='tracked' AND NEW.kind<>'good') THEN
    RAISE EXCEPTION 'Invalid tracking start' USING ERRCODE='check_violation';
  END IF;
  IF NEW.status='tracked' THEN
    IF to_regclass('public.product') IS NULL THEN
      RAISE EXCEPTION 'Inventory is needed for tracking' USING ERRCODE='check_violation';
    END IF;
    IF NOT EXISTS (SELECT FROM product p JOIN stock_movement m ON m.org_id=p.org_id AND m.product_id=p.id
       WHERE p.org_id=NEW.org_id AND p.id=NEW.id AND m.reference='Opening count') THEN
      RAISE EXCEPTION 'Missing opening count' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- @pos
CREATE TRIGGER catalog_tracking BEFORE INSERT OR UPDATE ON catalog_item FOR EACH ROW EXECUTE FUNCTION check_catalog_tracking();
--> statement-breakpoint
-- @pos
-- Check the entire set at commit, not just whether each inserted line was
-- present in the request. A partial header or duplicate line must roll back.
CREATE FUNCTION reconcile_reviewed_refund() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
  expected jsonb;
  posted uuid;
  line_count bigint;
  distinct_count bigint;
  total numeric;
  reviewed_amount bigint;
BEGIN
  IF TG_TABLE_NAME='pos_refund' THEN posted:=NEW.id; ELSE posted:=NEW.refund_id; END IF;
  SELECT retail_payload->'lines',amount_cents INTO expected,reviewed_amount FROM approval_request
    WHERE id=posted AND org_id=NEW.org_id AND doc_type='pos_refund' AND executed_at IS NOT NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT count(*),count(DISTINCT sale_line_id),sum(amount_cents)
    INTO line_count,distinct_count,total FROM pos_refund_line
    WHERE org_id=NEW.org_id AND refund_id=posted;
  IF line_count IS DISTINCT FROM jsonb_array_length(expected) OR line_count<>distinct_count
      OR total IS DISTINCT FROM reviewed_amount THEN
    RAISE EXCEPTION 'Incomplete or repeated reviewed refund lines' USING ERRCODE='check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
-- @pos
CREATE CONSTRAINT TRIGGER reviewed_refund_complete AFTER INSERT ON pos_refund
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reconcile_reviewed_refund();
--> statement-breakpoint
-- @pos
CREATE CONSTRAINT TRIGGER reviewed_lines_complete AFTER INSERT ON pos_refund_line
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reconcile_reviewed_refund();
