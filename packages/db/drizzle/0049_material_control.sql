CREATE TABLE "production_material_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"cost_cents" bigint DEFAULT 0 NOT NULL,
	"issue_id" uuid,
	"movement_id" uuid,
	"command_key" uuid,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stock_level" ADD COLUMN "reserved_milli" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "production_policy" ADD COLUMN "materials" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "production_material_event" ADD CONSTRAINT "production_material_event_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_material_event" ADD CONSTRAINT "production_material_event_movement_id_stock_movement_id_fk" FOREIGN KEY ("movement_id") REFERENCES "public"."stock_movement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_material_event" ADD CONSTRAINT "material_event_line_fk" FOREIGN KEY ("material_id","org_id") REFERENCES "public"."work_order_material"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_material_event" ADD CONSTRAINT "material_event_issue_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."production_material_event"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "material_event_command" ON "production_material_event" USING btree ("org_id","command_key");--> statement-breakpoint
CREATE UNIQUE INDEX "material_event_move" ON "production_material_event" USING btree ("movement_id");--> statement-breakpoint
CREATE INDEX "material_event_line" ON "production_material_event" USING btree ("material_id","created_at");--> statement-breakpoint
CREATE INDEX "material_event_source" ON "production_material_event" USING btree ("issue_id");
--> statement-breakpoint
-- P3: reservations protect physical balances regardless of which module spends stock.
ALTER TABLE stock_level ADD CONSTRAINT stock_covers_holds CHECK(reserved_milli BETWEEN 0 AND quantity_milli);
CREATE FUNCTION protect_stock_holds() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   IF OLD.reserved_milli=0 OR NOT EXISTS(SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
 ELSIF TG_OP='INSERT' THEN
   IF NEW.reserved_milli=0 THEN RETURN NEW; END IF;
 ELSIF (OLD.reserved_milli=NEW.reserved_milli OR pg_trigger_depth()>1)
   AND (OLD.reserved_milli=0 OR (NEW.org_id,NEW.location_id,NEW.product_id)=(OLD.org_id,OLD.location_id,OLD.product_id))
 THEN RETURN NEW;
 END IF;
 RAISE EXCEPTION 'Only material allocations can change reservations' USING ERRCODE='check_violation';
END $$;
CREATE TRIGGER protect_stock_holds BEFORE INSERT OR UPDATE OR DELETE ON stock_level
 FOR EACH ROW EXECUTE FUNCTION protect_stock_holds();
--> statement-breakpoint
-- Pin the policy for materials-only drafts after production_plan has applied card and review settings.
CREATE FUNCTION material_plan() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE p production_policy;
BEGIN
 IF TG_OP='INSERT' THEN
   SELECT * INTO p FROM production_policy WHERE org_id=NEW.org_id ORDER BY version DESC LIMIT 1;
   IF p.materials THEN
     IF NEW.status<>'draft' OR NEW.produced_milli<>0 OR NEW.scrap_milli<>0
       OR locked_org_settings(NEW.org_id)#>>'{modules,production}'='false' THEN
       RAISE EXCEPTION 'Material control requires a new draft' USING ERRCODE='check_violation';
     END IF;
     NEW.policy_version:=p.version;
   END IF;
 ELSIF NEW.status IN ('completed','cancelled') AND OLD.status<>NEW.status AND EXISTS(
   SELECT FROM work_order_material m JOIN production_material_event e ON e.material_id=m.id
    WHERE m.work_order_id=OLD.id GROUP BY m.id HAVING
      sum(CASE WHEN e.kind='reserve' THEN e.quantity_milli WHEN e.kind='release' THEN -e.quantity_milli ELSE 0 END)<>0
      OR sum(CASE WHEN e.kind='issue' THEN e.quantity_milli WHEN e.kind IN ('return','use') THEN -e.quantity_milli ELSE 0 END)<>0
 ) THEN RAISE EXCEPTION 'Release reservations and return unused inputs first' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER production_plan_materials BEFORE INSERT OR UPDATE OF status ON work_order
 FOR EACH ROW EXECUTE FUNCTION material_plan();
--> statement-breakpoint
-- The issue movement is the source of quantity and value. Allocate the last cent to the last slice.
CREATE VIEW production_lot_balance AS
 SELECT i.org_id,i.material_id,i.id,i.created_at,m.unit_cost_cents,
   i.quantity_milli-coalesce(sum(a.quantity_milli),0)::bigint AS available,
   i.cost_cents-coalesce(sum(a.cost_cents),0)::bigint AS cents
 FROM production_material_event i JOIN stock_movement m ON m.id=i.movement_id
 LEFT JOIN production_material_event a ON a.issue_id=i.id
 WHERE i.kind='issue' GROUP BY i.id,m.unit_cost_cents;
CREATE VIEW production_line_balance AS
 SELECT material_id,count(*)::int revision,
   sum(CASE kind WHEN 'reserve' THEN quantity_milli WHEN 'release' THEN -quantity_milli ELSE 0 END)::bigint held,
   sum(CASE kind WHEN 'issue' THEN quantity_milli WHEN 'use' THEN -quantity_milli WHEN 'return' THEN -quantity_milli ELSE 0 END)::bigint wip,
   sum(CASE WHEN kind='issue' THEN cost_cents ELSE -cost_cents END)::bigint cents,
   coalesce(sum(quantity_milli) FILTER(WHERE kind='use'),0)::bigint used,
   coalesce(sum(quantity_milli) FILTER(WHERE kind='return'),0)::bigint returned
 FROM production_material_event GROUP BY material_id;
--> statement-breakpoint
CREATE FUNCTION material_allocation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w work_order; line work_order_material; lot production_lot_balance; movement stock_movement; held bigint; change bigint; prior_qty numeric;
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Material history is immutable' USING ERRCODE='check_violation'; END IF;
 SELECT wo.* INTO w FROM work_order wo JOIN work_order_material m ON m.work_order_id=wo.id
 JOIN production_policy p ON p.org_id=wo.org_id AND p.version=wo.policy_version
 WHERE m.id=NEW.material_id AND wo.org_id=NEW.org_id AND p.materials FOR UPDATE OF wo;
 IF NOT FOUND OR w.status NOT IN ('released','in_progress') OR NOT production_can(w.org_id,NEW.actor_id,
     CASE WHEN NEW.kind='return' THEN 'return' ELSE 'complete' END,w.location_id)
    OR locked_org_settings(w.org_id)#>>'{modules,production}'='false'
    OR locked_org_settings(w.org_id)#>>'{modules,inventory}'='false' THEN
   RAISE EXCEPTION 'Material action not allowed' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO STRICT line FROM work_order_material WHERE id=NEW.material_id FOR UPDATE;
 IF NEW.quantity_milli<=0 OR NEW.kind NOT IN ('reserve','release','issue','use','return')
    OR (NEW.kind IN ('use','return'))<>(NEW.issue_id IS NOT NULL)
    OR (NEW.kind IN ('issue','return'))<>(NEW.movement_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Invalid material allocation' USING ERRCODE='check_violation';
 END IF;
 IF NEW.kind IN ('reserve','release') THEN
   SELECT coalesce((SELECT b.held FROM production_line_balance b WHERE material_id=line.id),0) INTO held;
   change:=CASE WHEN NEW.kind='reserve' THEN NEW.quantity_milli ELSE -NEW.quantity_milli END;
   IF held+change<0 OR (change>0 AND held+change+line.issued_milli >
       ceil(line.required_milli::numeric*(w.quantity_milli+w.scrap_milli)/w.quantity_milli)) THEN
     RAISE EXCEPTION 'Invalid reservation quantity' USING ERRCODE='check_violation';
   END IF;
   UPDATE stock_level SET reserved_milli=reserved_milli+change
    WHERE org_id=w.org_id AND product_id=line.component_id AND location_id=w.location_id
    AND reserved_milli+change BETWEEN 0 AND quantity_milli;
   IF NOT FOUND THEN RAISE EXCEPTION 'Not enough free stock' USING ERRCODE='check_violation'; END IF;
   NEW.cost_cents:=0;
   RETURN NEW;
 END IF;
 IF NEW.movement_id IS NOT NULL THEN
   SELECT * INTO movement FROM stock_movement WHERE id=NEW.movement_id AND product_id=line.component_id
    AND org_id=w.org_id AND location_id=w.location_id AND reference=w.number AND created_by=NEW.actor_id
    AND kind=CASE WHEN NEW.kind='issue' THEN 'issue' ELSE 'receive' END AND unit_cost_cents IS NOT NULL
    AND quantity_milli=CASE WHEN NEW.kind='issue' THEN -NEW.quantity_milli ELSE NEW.quantity_milli END;
   IF NOT FOUND THEN RAISE EXCEPTION 'Material movement does not match order' USING ERRCODE='check_violation'; END IF;
 END IF;
 IF NEW.kind='issue' THEN
   -- Keep split-issue rounding within one price, independent of earlier price changes.
   SELECT coalesce(sum(e.quantity_milli),0) INTO prior_qty FROM production_material_event e
    JOIN stock_movement s ON s.id=e.movement_id
    WHERE e.material_id=line.id AND e.kind='issue' AND s.unit_cost_cents=movement.unit_cost_cents;
   NEW.cost_cents:=round((prior_qty+NEW.quantity_milli)*movement.unit_cost_cents/1000)
                   - round(prior_qty*movement.unit_cost_cents/1000);
 ELSE
   SELECT * INTO lot FROM production_lot_balance WHERE id=NEW.issue_id AND material_id=line.id;
   IF NOT FOUND OR lot.available<NEW.quantity_milli OR (NEW.kind='return' AND movement.unit_cost_cents<>lot.unit_cost_cents) THEN
     RAISE EXCEPTION 'Exceeds unused issue balance' USING ERRCODE='check_violation';
   END IF;
   NEW.cost_cents:=round(lot.cents::numeric*NEW.quantity_milli/lot.available);
 END IF;
 IF NEW.kind IN ('issue','return') THEN
   change:=CASE WHEN NEW.kind='issue' THEN 1 ELSE -1 END;
   UPDATE work_order_material SET issued_milli=issued_milli+change*NEW.quantity_milli,
    issued_cost_cents=issued_cost_cents+change*NEW.cost_cents WHERE id=line.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER material_allocation BEFORE INSERT OR UPDATE OR DELETE ON production_material_event
 FOR EACH ROW EXECUTE FUNCTION material_allocation();
--> statement-breakpoint
-- On controlled lines the issue ledger owns both counters. Basic orders keep their original writer.
CREATE FUNCTION protect_material_totals() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF pg_trigger_depth()=1 AND EXISTS (
   SELECT FROM work_order w JOIN production_policy p ON p.org_id=w.org_id AND p.version=w.policy_version
   WHERE w.id=NEW.work_order_id AND p.materials
 ) AND ((TG_OP='INSERT' AND (NEW.issued_milli<>0 OR NEW.issued_cost_cents<>0))
    OR (TG_OP='UPDATE' AND (NEW.issued_milli,NEW.issued_cost_cents) IS DISTINCT FROM (OLD.issued_milli,OLD.issued_cost_cents))) THEN
   RAISE EXCEPTION 'Use the material ledger to update issued totals' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_material_totals BEFORE INSERT OR UPDATE OF issued_milli,issued_cost_cents ON work_order_material
 FOR EACH ROW EXECUTE FUNCTION protect_material_totals();
