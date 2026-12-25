CREATE TABLE "business_maintenance" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"changed_by" uuid NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"minutes" integer NOT NULL,
	"reason" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"until" timestamp with time zone,
	CONSTRAINT "maintenance_window" CHECK ("business_maintenance"."minutes" in (0,15,30,60,120) and (("business_maintenance"."minutes"=0 and "business_maintenance"."until" is null and "business_maintenance"."reason"='') or ("business_maintenance"."minutes">0 and "business_maintenance"."until" is not null and length(trim("business_maintenance"."reason")) between 1 and 160)))
);
--> statement-breakpoint
CREATE TABLE "scheduler_step" (
	"step" text PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_maintenance" ADD CONSTRAINT "business_maintenance_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- D4. A timed freeze belongs to just one business. Shared advisory locks let
-- ordinary transactions run concurrently; a transition waits for those writers.
CREATE FUNCTION business_paused(tenant uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT EXISTS (SELECT FROM business_maintenance WHERE org_id=tenant AND until>statement_timestamp())
$$;
--> statement-breakpoint
CREATE FUNCTION maintenance_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   IF NOT EXISTS (SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
   RAISE EXCEPTION 'Resume maintenance instead of deleting its state' USING ERRCODE='check_violation';
 END IF;
 IF TG_OP='UPDATE' AND NEW.org_id<>OLD.org_id THEN
   RAISE EXCEPTION 'Cannot move maintenance between businesses' USING ERRCODE='check_violation';
 END IF;
 IF NOT EXISTS (SELECT FROM member WHERE organization_id=NEW.org_id AND user_id=NEW.changed_by
   AND 'owner'=ANY(string_to_array(replace(role,' ',''),',')) FOR SHARE) THEN
   RAISE EXCEPTION 'A business owner is required for maintenance' USING ERRCODE='check_violation';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.org_id::text, 58));
 NEW.changed_at:=clock_timestamp();
 IF (TG_OP='UPDATE' AND COALESCE(OLD.until>NEW.changed_at,false)) = (NEW.minutes>0) THEN
   RAISE EXCEPTION 'The maintenance window changed' USING ERRCODE='check_violation';
 END IF;
 NEW.revision:=gen_random_uuid();
 NEW.until:=CASE WHEN NEW.minutes>0 THEN NEW.changed_at+make_interval(mins=>NEW.minutes) END;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER maintenance_transition BEFORE INSERT OR UPDATE OR DELETE ON business_maintenance
FOR EACH ROW EXECUTE FUNCTION maintenance_transition();
--> statement-breakpoint
CREATE FUNCTION maintenance_audit() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 INSERT INTO audit_log(org_id,actor_id,actor_name,actor_email,action,target_type,target_id,summary,metadata)
 SELECT NEW.org_id,id,name,email,
   CASE WHEN NEW.minutes=0 THEN 'maintenance.resumed' ELSE 'maintenance.paused' END,
   'organization',NEW.org_id::text,
   CASE WHEN NEW.minutes=0 THEN 'Resumed business operations'
     ELSE format('Paused operations for %s minutes: %s',NEW.minutes,NEW.reason) END,
   jsonb_build_object('until',NEW.until,'revision',NEW.revision)
 FROM "user" WHERE id=NEW.changed_by;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER maintenance_audit AFTER INSERT OR UPDATE ON business_maintenance
FOR EACH ROW EXECUTE FUNCTION maintenance_audit();
--> statement-breakpoint
CREATE FUNCTION check_business_write(tenant uuid) RETURNS void
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended(tenant::text, 58));
 IF business_paused(tenant) THEN
   RAISE EXCEPTION 'Business operations paused for maintenance' USING ERRCODE='check_violation';
 END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION maintenance_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   IF EXISTS (SELECT FROM organization WHERE id=OLD.org_id) THEN PERFORM check_business_write(OLD.org_id); END IF;
   RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND OLD.org_id IS DISTINCT FROM NEW.org_id THEN PERFORM check_business_write(OLD.org_id); END IF;
 PERFORM check_business_write(NEW.org_id);
 RETURN NEW;
END $$;
--> statement-breakpoint
-- Deliberate allowlist. Do not attach to unrelated public-schema tables or to
-- security, recovery, scheduler, audit, notification and provider bookkeeping.
DO $install$
DECLARE relation_name text;
BEGIN
 FOREACH relation_name IN ARRAY ARRAY[
   'approval_decision','approval_request','approval_rule','approval_rule_step','bom',
   'bom_component','bom_operation','booking','booking_hours','booking_resource',
   'booking_service','booking_settings','booking_time_off','business_event','catalog_item',
   'catalog_item_fields','contact_link','creation_receipt','crm_activity','custom_field_set',
   'customer','customer_contact','customer_fields','deal','employee',
   'expense','file','form','form_submission','goods_receipt',
   'goods_receipt_line','hr_department','hr_holiday','hr_settings','invoice',
   'invoice_line','invoice_settings','item_claim','job','job_cost',
   'job_settings','job_stage_log','leave_adjustment','leave_request','leave_type',
   'location','membership','membership_check_in','membership_event','membership_period',
   'membership_plan','membership_settings','money_entry','order_settings','payable_settings',
   'payment','payroll_adjustment','payroll_run','pos_cash_movement','pos_journal',
   'pos_journal_line','pos_journal_start','pos_payment','pos_refund','pos_refund_line',
   'pos_register','pos_sale','pos_sale_line','pos_settings','pos_shift',
   'product','product_fields','production_card','production_machine','production_material_event',
   'production_policy','production_quality_event','production_route','production_service','production_settings',
   'production_shift','production_slot','production_station','production_time','project',
   'purchase_order','purchase_order_line','purchase_requisition','purchase_requisition_line','purchase_return',
   'purchase_return_line','purchase_settings','reference_counter','sales_order','sales_order_event',
   'sales_order_line','stock_level','stock_movement','supplier_bill','supplier_bill_line',
   'supplier_credit','supplier_credit_application','supplier_payment','supplier_price','supplier_profile',
   'supplier_quote','supplier_quote_line','task','task_checklist_item','task_comment',
   'task_routing','time_entry','work_order','work_order_completion','work_order_material'
 ] LOOP
   IF to_regclass(format('public.%I', relation_name)) IS NOT NULL THEN
     EXECUTE format('CREATE TRIGGER aa_maintenance_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION maintenance_guard()',relation_name);
   END IF;
 END LOOP;
END $install$;
--> statement-breakpoint
-- A pause can start after a dispatcher lists eligible events. Skip new leases
-- at claim time too, without losing an attempt or blocking completion receipts.
CREATE FUNCTION maintenance_claim_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
DECLARE tenant uuid;
BEGIN
 SELECT org_id INTO tenant FROM business_event WHERE id=NEW.event_id;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended(tenant::text, 58));
 IF business_paused(tenant) THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER maintenance_claim BEFORE INSERT OR UPDATE OF status ON business_event_delivery
FOR EACH ROW WHEN (NEW.status='running') EXECUTE FUNCTION maintenance_claim_guard();
--> statement-breakpoint
DO $install$
BEGIN
 IF to_regclass('public.integration_delivery') IS NOT NULL THEN
   CREATE TRIGGER maintenance_claim BEFORE UPDATE OF status ON integration_delivery
   FOR EACH ROW WHEN (NEW.status='running') EXECUTE FUNCTION maintenance_claim_guard();
 END IF;
END $install$;
