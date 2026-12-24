-- R1–R3: bind each retail permission to one tenant, member and site.
-- Profiles are opt-in; an empty profile means no access, not legacy access.
-- Shared objects must also run in the two single-module installations.
CREATE TABLE retail_branch (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
 UNIQUE(org_id,id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX retail_branch_name ON retail_branch(org_id,lower(name));
--> statement-breakpoint
CREATE TABLE retail_site (
 org_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('register','location')),
 id uuid NOT NULL,
 name text NOT NULL,
 branch_id uuid,
 PRIMARY KEY(org_id,kind,id),
 FOREIGN KEY(org_id,branch_id) REFERENCES retail_branch(org_id,id)
);
--> statement-breakpoint
CREATE FUNCTION sync_retail_site() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   DELETE FROM retail_site WHERE org_id=OLD.org_id AND kind=TG_ARGV[0] AND id=OLD.id;
   RETURN OLD;
 END IF;
 INSERT INTO retail_site(org_id,kind,id,name) VALUES(NEW.org_id,TG_ARGV[0],NEW.id,NEW.name)
 ON CONFLICT(org_id,kind,id) DO UPDATE SET name=EXCLUDED.name;
 RETURN NEW;
END $$;
--> statement-breakpoint
-- @pos
INSERT INTO retail_site(org_id,kind,id,name) SELECT org_id,'register',id,name FROM pos_register;
--> statement-breakpoint
-- @pos
CREATE TRIGGER sync_register_site AFTER INSERT OR UPDATE OF name OR DELETE ON pos_register
 FOR EACH ROW EXECUTE FUNCTION sync_retail_site('register');
--> statement-breakpoint
-- @inventory
INSERT INTO retail_site(org_id,kind,id,name) SELECT org_id,'location',id,name FROM location;
--> statement-breakpoint
-- @inventory
CREATE TRIGGER sync_location_site AFTER INSERT OR UPDATE OF name OR DELETE ON location
 FOR EACH ROW EXECUTE FUNCTION sync_retail_site('location');
--> statement-breakpoint
CREATE TABLE retail_profile (
 member_id uuid PRIMARY KEY REFERENCES member(id) ON DELETE CASCADE,
 org_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
 grants jsonb NOT NULL CHECK(jsonb_typeof(grants)='array'),
 revision integer NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE FUNCTION validate_retail_profile() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE g jsonb;
BEGIN
 IF NOT EXISTS (SELECT FROM member WHERE id=NEW.member_id AND organization_id=NEW.org_id
    AND NOT 'owner'=ANY(string_to_array(replace(role,' ',''),','))) THEN
   RAISE EXCEPTION 'Invalid scoped member' USING ERRCODE='check_violation';
 END IF;
 FOR g IN SELECT * FROM jsonb_array_elements(NEW.grants) LOOP
   IF NOT coalesce(CASE g->>'kind'
     WHEN 'organization' THEN (g->>'target')::uuid=NEW.org_id
     WHEN 'branch' THEN EXISTS(SELECT FROM retail_branch WHERE org_id=NEW.org_id AND id=(g->>'target')::uuid)
     ELSE EXISTS(SELECT FROM retail_site WHERE org_id=NEW.org_id AND kind=g->>'kind' AND id=(g->>'target')::uuid)
   END,false) OR jsonb_typeof(g->'rights') IS DISTINCT FROM 'array' THEN
     RAISE EXCEPTION 'Invalid retail scope' USING ERRCODE='check_violation';
   END IF;
   IF jsonb_array_length(g->'rights')=0 OR EXISTS(
     SELECT FROM jsonb_array_elements_text(g->'rights') a
     WHERE a NOT IN ('inventory.read','inventory.move','inventory.request','inventory.approve','inventory.execute','inventory.direct',
       'pos.read','pos.sell','pos.request','pos.approve','pos.execute','pos.direct')
       OR (g->>'kind'='register' AND a LIKE 'inventory.%') OR (g->>'kind'='location' AND a LIKE 'pos.%')
       OR NOT (g->'rights' ? (split_part(a,'.',1)||'.read'))
       OR (a LIKE '%.direct' AND NOT (g->'rights' ? (split_part(a,'.',1)||'.request')))
   ) THEN RAISE EXCEPTION 'Invalid retail permissions' USING ERRCODE='check_violation'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER validate_retail_profile BEFORE INSERT OR UPDATE ON retail_profile
 FOR EACH ROW EXECUTE FUNCTION validate_retail_profile();
--> statement-breakpoint
CREATE FUNCTION retail_scoped(tenant uuid,actor uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT EXISTS(SELECT FROM retail_profile p JOIN member m ON m.id=p.member_id
   WHERE m.organization_id=tenant AND m.user_id=actor AND p.org_id=tenant)
$$;
--> statement-breakpoint
-- This is a scope check, not authentication: unprofiled members still require
-- the original role permission at the service boundary.
CREATE FUNCTION retail_has(tenant uuid,actor uuid,ability text,site uuid) RETURNS boolean
 LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT EXISTS (
   SELECT FROM member m LEFT JOIN retail_profile p ON p.member_id=m.id AND p.org_id=tenant
   WHERE m.organization_id=tenant AND m.user_id=actor AND (p.member_id IS NULL OR EXISTS (
    SELECT FROM jsonb_array_elements(p.grants) g JOIN retail_site s ON s.org_id=tenant
      AND s.kind=CASE WHEN ability LIKE 'pos.%' THEN 'register' ELSE 'location' END
      AND (site IS NULL OR s.id=site)
    WHERE g->'rights' ? ability AND CASE g->>'kind'
      WHEN 'organization' THEN tenant=(g->>'target')::uuid
      WHEN 'branch' THEN s.branch_id=(g->>'target')::uuid
      ELSE s.kind=g->>'kind' AND s.id=(g->>'target')::uuid END
   ))
 )
$$;
--> statement-breakpoint
ALTER TABLE approval_rule_step DROP CONSTRAINT approval_rule_step_values_check,
 ADD CONSTRAINT approval_rule_step_values_check CHECK(position>=0 AND approver_type IN ('role','user','manager','department_head')
 AND (approver_type<>'role' OR approver_role IN ('owner','admin','assigned')));
--> statement-breakpoint
-- Each shelf can be counted independently, even for the same SKU.
DROP INDEX approval_request_open_uq;
--> statement-breakpoint
CREATE UNIQUE INDEX approval_request_open_uq ON approval_request(org_id,doc_type,doc_id)
 WHERE status='pending' AND doc_type<>'stock_variance';
--> statement-breakpoint
DROP INDEX approval_retail_unfinished;
--> statement-breakpoint
CREATE UNIQUE INDEX approval_retail_unfinished ON approval_request(org_id,doc_type,doc_id,
 (CASE WHEN doc_type='stock_variance' THEN retail_payload->>'locationId' ELSE '' END))
 WHERE retail_payload IS NOT NULL AND status IN ('pending','approved') AND executed_at IS NULL;
--> statement-breakpoint
CREATE FUNCTION retail_permitted(tenant uuid,actor uuid,kind text,payload jsonb,action_name text)
 RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=public AS $$
DECLARE origin uuid;
BEGIN
 IF kind='stock_variance' THEN
   RETURN payload->>'locationId' IS NOT NULL AND retail_has(tenant,actor,'inventory.'||action_name,(payload->>'locationId')::uuid);
 END IF;
 IF kind<>'pos_refund' OR payload->>'registerId' IS NULL THEN RETURN false; END IF;
 origin:=(payload->>'saleRegisterId')::uuid;
 RETURN retail_has(tenant,actor,'pos.'||action_name,(payload->>'registerId')::uuid)
   AND (origin IS NULL OR retail_has(tenant,actor,'pos.'||action_name,origin));
END $$;
--> statement-breakpoint
CREATE FUNCTION guard_scope_request() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.doc_type IN ('pos_refund','stock_variance') THEN
  PERFORM locked_org_settings(NEW.org_id);
  IF NEW.doc_type='pos_refund' THEN
   IF NOT EXISTS (
    SELECT FROM pos_sale sa JOIN pos_shift sh ON sa.org_id=sh.org_id
     WHERE sa.org_id=NEW.org_id AND sa.id=NEW.doc_id
      AND sa.register_id=(NEW.retail_payload->>'saleRegisterId')::uuid
      AND sh.id=(NEW.retail_payload->>'shiftId')::uuid AND sh.register_id=(NEW.retail_payload->>'registerId')::uuid
  ) THEN RAISE EXCEPTION 'Wrong refund scope' USING ERRCODE='check_violation'; END IF;
  END IF;
  IF NEW.retail_payload IS NULL OR NOT retail_permitted(NEW.org_id,NEW.requester_id,NEW.doc_type,NEW.retail_payload,'request') THEN
    RAISE EXCEPTION 'Request outside assigned scope' USING ERRCODE='check_violation';
  END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER scope_request BEFORE INSERT ON approval_request FOR EACH ROW EXECUTE FUNCTION guard_scope_request();
--> statement-breakpoint
CREATE FUNCTION scope_pos_operation() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE actor uuid; target uuid; opener uuid;
BEGIN
 IF TG_TABLE_NAME='pos_shift' THEN
   target:=NEW.register_id; opener:=NEW.opened_by;
   actor:=CASE WHEN TG_OP='INSERT' THEN NEW.opened_by ELSE NEW.closed_by END;
 ELSE
   SELECT register_id,opened_by INTO STRICT target,opener FROM pos_shift WHERE id=NEW.shift_id AND org_id=NEW.org_id;
   IF TG_TABLE_NAME='pos_sale' THEN
    actor:=NEW.cashier_id;
    IF target<>NEW.register_id THEN RAISE EXCEPTION 'Wrong register' USING ERRCODE='check_violation'; END IF;
   ELSE actor:=NEW.created_by; END IF;
 END IF;
 IF actor IS NOT NULL AND (NOT retail_has(NEW.org_id,actor,'pos.sell',target)
    OR (retail_scoped(NEW.org_id,actor) AND actor IS DISTINCT FROM opener)) THEN
   RAISE EXCEPTION 'Register operation outside assigned scope' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
-- @pos
CREATE TRIGGER scope_shift BEFORE INSERT OR UPDATE OF status ON pos_shift FOR EACH ROW EXECUTE FUNCTION scope_pos_operation();
--> statement-breakpoint
-- @pos
CREATE TRIGGER scope_sale BEFORE INSERT ON pos_sale FOR EACH ROW EXECUTE FUNCTION scope_pos_operation();
--> statement-breakpoint
-- @pos
CREATE TRIGGER scope_cash BEFORE INSERT ON pos_cash_movement FOR EACH ROW EXECUTE FUNCTION scope_pos_operation();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_retail_reviewer() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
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
  PERFORM locked_org_settings(NEW.org_id);
  IF NOT retail_permitted(r.org_id,NEW.decider_id,r.doc_type,r.retail_payload,'approve') THEN
    RAISE EXCEPTION 'Review outside assigned scope' USING ERRCODE='check_violation';
  END IF;
  IF s->>'approverType'='role' AND s->>'approverRole'='assigned' THEN
    IF NOT retail_scoped(r.org_id,NEW.decider_id) THEN
      RAISE EXCEPTION 'An assigned reviewer is required' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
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
CREATE OR REPLACE FUNCTION guard_retail_post() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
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
  sites jsonb;
BEGIN
  config := locked_org_settings(NEW.org_id);
  IF kind_name='stock_variance' THEN
    sites:=jsonb_build_object('locationId',NEW.location_id);
    IF NEW.quantity_milli=0 THEN
      IF retail_scoped(NEW.org_id,NEW.created_by) AND NOT retail_permitted(NEW.org_id,NEW.created_by,kind_name,sites,'request') THEN
        RAISE EXCEPTION 'Count outside assigned scope' USING ERRCODE='check_violation';
      END IF;
      RETURN NEW;
    END IF;
    target := NEW.product_id;
    SELECT round(abs(NEW.quantity_milli::numeric)*cost_cents/1000),currency,cost_cents INTO STRICT amount,cur,unit_cost
      FROM product WHERE id=target AND org_id=NEW.org_id;
  ELSE
    SELECT jsonb_build_object('registerId',sh.register_id,'saleRegisterId',sa.register_id)
     INTO STRICT sites FROM pos_shift sh JOIN pos_sale sa ON sa.org_id=sh.org_id
     WHERE sh.org_id=NEW.org_id AND sh.id=NEW.shift_id AND sa.id=NEW.sale_id;
    target := NEW.sale_id;
    amount := NEW.amount_cents;
    SELECT currency,refunded_cents INTO STRICT cur,balance FROM pos_sale WHERE id=target AND org_id=NEW.org_id FOR UPDATE;
  END IF;
  SELECT * INTO req FROM approval_request WHERE org_id=NEW.org_id AND doc_type=kind_name AND doc_id=target
    AND retail_payload IS NOT NULL AND status IN ('pending','approved') AND executed_at IS NULL
    AND (kind_name<>'stock_variance' OR retail_payload->>'locationId'=sites->>'locationId') FOR UPDATE;
  IF NOT FOUND THEN
    IF retail_scoped(NEW.org_id,NEW.created_by) AND NOT retail_permitted(NEW.org_id,NEW.created_by,kind_name,sites,'direct') THEN
      RAISE EXCEPTION 'Direct posting outside assigned scope' USING ERRCODE='check_violation';
    END IF;
    IF (config #> '{approvals,enabled}') IS DISTINCT FROM 'false'::jsonb AND EXISTS (
      SELECT FROM approval_rule r WHERE r.org_id=NEW.org_id AND r.doc_type=kind_name AND r.active
        AND (r.min_amount_cents IS NULL OR (r.currency=cur AND r.min_amount_cents<=amount))) THEN
      RAISE EXCEPTION 'A matching approval is required' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  snapshot := req.retail_payload;
  IF req.status <> 'approved' OR req.id <> NEW.id OR req.amount_cents <> amount OR req.currency <> cur
    OR req.requester_id IS NULL
    OR NOT retail_permitted(NEW.org_id,req.requester_id,kind_name,sites,'request')
    OR NOT retail_permitted(NEW.org_id,NEW.created_by,kind_name,sites,'execute')
    OR (req.requester_id IS DISTINCT FROM NEW.created_by AND NOT retail_scoped(NEW.org_id,NEW.created_by))
    OR (kind_name='pos_refund' AND (snapshot->>'registerId')::uuid IS DISTINCT FROM (sites->>'registerId')::uuid)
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
-- A receipt/return posted by the till may move its own linked stock without
-- granting the cashier general warehouse access. A past receipt is not proof.
CREATE FUNCTION scope_stock_move() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.created_by IS NULL OR retail_has(NEW.org_id,NEW.created_by,'inventory.move',NEW.location_id) THEN RETURN NEW; END IF;
 IF to_regclass('public.pos_sale') IS NOT NULL AND NEW.reference IS NOT NULL THEN
   IF NEW.kind='issue' AND NEW.reason='sold' AND EXISTS (
     SELECT FROM pos_sale sa JOIN pos_register r ON sa.register_id=r.id AND sa.org_id=r.org_id
      WHERE sa.org_id=NEW.org_id AND sa.number=NEW.reference AND sa.cashier_id=NEW.created_by
        AND r.location_id=NEW.location_id AND sa.xmin=pg_current_xact_id()::xid
   ) THEN RETURN NEW; END IF;
   IF NEW.kind='receive' AND NEW.reason='customer_return' AND EXISTS (
     SELECT FROM pos_refund f JOIN pos_sale sa ON f.sale_id=sa.id AND f.org_id=sa.org_id
      JOIN pos_shift sh ON sh.id=f.shift_id AND sh.org_id=f.org_id
      JOIN pos_register r ON r.id=sh.register_id AND r.org_id=sh.org_id
      WHERE sa.org_id=NEW.org_id AND sa.number=NEW.reference AND f.created_by=NEW.created_by
       AND f.restocked AND r.location_id=NEW.location_id AND f.xmin=pg_current_xact_id()::xid
   ) THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Stock movement outside assigned scope' USING ERRCODE='check_violation';
END $$;
--> statement-breakpoint
-- @inventory
CREATE TRIGGER scope_movement BEFORE INSERT ON stock_movement FOR EACH ROW WHEN (NEW.kind<>'count')
 EXECUTE FUNCTION scope_stock_move();
