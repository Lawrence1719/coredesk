-- Serialize critical writes against a change to the same organization's switches.
-- A legacy organization may not have saved settings yet. Materialize the default
-- row only in that case, so even its first settings update has a row to lock.
CREATE FUNCTION locked_org_settings(tenant uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  config jsonb;
BEGIN
  SELECT settings INTO config FROM org_features WHERE org_id = tenant FOR SHARE;
  IF NOT FOUND THEN
    INSERT INTO org_features (org_id, settings) VALUES (tenant, '{}')
      ON CONFLICT (org_id) DO NOTHING;
    SELECT settings INTO STRICT config FROM org_features WHERE org_id = tenant FOR SHARE;
  END IF;
  RETURN config;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION guard_module_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  tenant uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    tenant := OLD.org_id;
    -- Preserve tenant deletion cascades.
    IF NOT EXISTS (SELECT FROM organization WHERE id = tenant) THEN RETURN OLD; END IF;
  ELSE
    tenant := NEW.org_id;
  END IF;
  -- Match the legacy all-on defaults; only an explicit false disables a module.
  IF locked_org_settings(tenant) -> 'modules' -> TG_ARGV[0] = 'false'::jsonb THEN
    RAISE EXCEPTION 'Module disabled: %', TG_ARGV[0] USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER inventory_product_enabled BEFORE INSERT OR UPDATE OR DELETE ON product
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('inventory');
--> statement-breakpoint
CREATE TRIGGER inventory_location_enabled BEFORE INSERT OR UPDATE OR DELETE ON location
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('inventory');
--> statement-breakpoint
CREATE TRIGGER inventory_balance_enabled BEFORE INSERT OR UPDATE OR DELETE ON stock_level
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('inventory');
--> statement-breakpoint
CREATE TRIGGER inventory_movement_enabled BEFORE INSERT ON stock_movement
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('inventory');
--> statement-breakpoint
CREATE TRIGGER pos_register_enabled BEFORE INSERT OR UPDATE OR DELETE ON pos_register
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE TRIGGER pos_settings_enabled BEFORE INSERT OR UPDATE ON pos_settings
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
-- Restrict update columns so clearing a deleted user's identity remains possible.
CREATE TRIGGER pos_shift_enabled BEFORE INSERT OR UPDATE OF status ON pos_shift
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE TRIGGER pos_sale_enabled BEFORE INSERT OR UPDATE OF refunded_cents ON pos_sale
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE TRIGGER pos_line_enabled BEFORE INSERT OR UPDATE OF refunded_qty_milli, refunded_cents ON pos_sale_line
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE TRIGGER pos_cash_enabled BEFORE INSERT ON pos_cash_movement
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE TRIGGER pos_payment_enabled BEFORE INSERT ON pos_payment
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE TRIGGER pos_refund_enabled BEFORE INSERT ON pos_refund
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE TRIGGER pos_refund_line_enabled BEFORE INSERT ON pos_refund_line
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('pos');
--> statement-breakpoint
CREATE FUNCTION guard_pos_shutdown() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.settings #> '{modules,pos}' = 'false'::jsonb
    AND EXISTS (SELECT FROM pos_shift WHERE org_id = NEW.org_id AND status = 'open') THEN
    RAISE EXCEPTION 'Close all open shifts before disabling POS.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'pos_open_shift_shutdown';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pos_shutdown BEFORE INSERT OR UPDATE OF settings ON org_features
  FOR EACH ROW EXECUTE FUNCTION guard_pos_shutdown();
--> statement-breakpoint
-- Keep decision insertion consistent with the locked request and live policy,
-- including when the requester is the only owner.
CREATE FUNCTION guard_approval_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  requester uuid;
BEGIN
  SELECT requester_id INTO requester FROM approval_request
    WHERE id = NEW.request_id AND org_id = NEW.org_id
      AND status = 'pending' AND current_step = NEW.step FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT FROM member WHERE organization_id = NEW.org_id AND user_id = NEW.decider_id
  ) THEN
    RAISE EXCEPTION 'Invalid approval step or member.' USING ERRCODE = 'check_violation';
  END IF;
  IF requester = NEW.decider_id AND
     (locked_org_settings(NEW.org_id) #> '{approvals,allowSelfApproval}') IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'Self-approval is disabled.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER approval_decision_guard BEFORE INSERT ON approval_decision
  FOR EACH ROW EXECUTE FUNCTION guard_approval_decision();
