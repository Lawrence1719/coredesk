CREATE TABLE "production_quality_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"completion_id" uuid NOT NULL,
	"source_id" uuid,
	"kind" text NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"cost_cents" bigint DEFAULT 0 NOT NULL,
	"extra_cents" bigint DEFAULT 0 NOT NULL,
	"minutes" integer DEFAULT 0 NOT NULL,
	"note" text,
	"actor_id" uuid NOT NULL,
	"command_key" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"movement_id" uuid,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "production_policy" ADD COLUMN "standard" text;--> statement-breakpoint
ALTER TABLE "work_order" ADD COLUMN "held_milli" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "work_order" ADD COLUMN "short_reason" text;--> statement-breakpoint
ALTER TABLE "production_quality_event" ADD CONSTRAINT "production_quality_event_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_quality_event" ADD CONSTRAINT "production_quality_event_completion_id_work_order_completion_id_fk" FOREIGN KEY ("completion_id") REFERENCES "public"."work_order_completion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_quality_event" ADD CONSTRAINT "production_quality_event_movement_id_stock_movement_id_fk" FOREIGN KEY ("movement_id") REFERENCES "public"."stock_movement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_quality_event" ADD CONSTRAINT "quality_source_fk" FOREIGN KEY ("source_id") REFERENCES "public"."production_quality_event"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quality_command" ON "production_quality_event" USING btree ("org_id","command_key");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_receipt" ON "production_quality_event" USING btree ("movement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_report" ON "production_quality_event" USING btree ("completion_id") WHERE "production_quality_event"."source_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "quality_split" ON "production_quality_event" USING btree ("source_id","revision");--> statement-breakpoint
CREATE INDEX "quality_history" ON "production_quality_event" USING btree ("completion_id","created_at");
--> statement-breakpoint
-- P4: a reported quantity is held, not sellable. Independent inspection,
-- repair, disposal and receipt split the original batch without duplicating it.
ALTER TABLE production_policy ADD CONSTRAINT quality_requires_tracking CHECK
 (standard IS NULL OR (materials AND length(trim(standard)) BETWEEN 1 AND 500));
ALTER TABLE work_order ADD CONSTRAINT quality_hold_positive CHECK(held_milli>=0);
CREATE VIEW quality_balance AS
 SELECT e.*,e.quantity_milli-coalesce(sum(c.quantity_milli),0)::bigint available,
 e.cost_cents-coalesce(sum(c.cost_cents-c.extra_cents),0)::bigint balance_cents,
 count(c.id)::int next_revision
 FROM production_quality_event e LEFT JOIN production_quality_event c ON c.source_id=e.id GROUP BY e.id;
CREATE FUNCTION quality_staffed(tenant uuid, site uuid, reporter uuid, repairer uuid)
 RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT FROM member m WHERE m.organization_id=tenant AND m.user_id<>reporter
 AND m.user_id IS DISTINCT FROM repairer AND production_can(tenant,m.user_id,'inspect',site))
$$;
--> statement-breakpoint
CREATE FUNCTION guard_quality_split() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w work_order; batch work_order_completion; src quality_balance; ability text; settings jsonb;
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Quality history is immutable' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO STRICT batch FROM work_order_completion WHERE id=NEW.completion_id AND org_id=NEW.org_id;
 SELECT o.* INTO w FROM work_order o JOIN production_policy p ON p.org_id=o.org_id AND p.version=o.policy_version
 WHERE o.id=batch.work_order_id AND p.standard IS NOT NULL FOR UPDATE OF o;
 IF NOT FOUND OR w.status NOT IN ('released','in_progress') THEN
   RAISE EXCEPTION 'No active quality order' USING ERRCODE='check_violation'; END IF;
 settings:=locked_org_settings(w.org_id);
 ability:=CASE NEW.kind WHEN 'hold' THEN 'complete' WHEN 'receive' THEN 'receive'
   WHEN 'dispose' THEN 'dispose' WHEN 'repair' THEN 'work' ELSE 'inspect' END;
 IF NOT production_can(w.org_id,NEW.actor_id,ability,w.location_id)
   OR settings#>>'{modules,production}'='false' OR settings#>>'{modules,inventory}'='false' THEN
   RAISE EXCEPTION 'Quality action not authorized' USING ERRCODE='check_violation'; END IF;
 IF NEW.quantity_milli<=0 OR (NEW.kind='receive')<>(NEW.movement_id IS NOT NULL) OR
    NEW.minutes NOT BETWEEN 0 AND 100000 OR (NEW.kind<>'repair' AND NEW.minutes<>0) THEN
    RAISE EXCEPTION 'Invalid quality details' USING ERRCODE='check_violation'; END IF;
 NEW.extra_cents:=0;
 IF NEW.kind='hold' THEN
   IF pg_trigger_depth()=1 OR NEW.source_id IS NOT NULL OR NEW.actor_id IS DISTINCT FROM batch.completed_by
      OR NEW.quantity_milli<>batch.quantity_milli OR batch.scrap_milli<>0 OR
      NOT quality_staffed(w.org_id,w.location_id,NEW.actor_id,NULL) THEN
     RAISE EXCEPTION 'Report requires independent inspection' USING ERRCODE='check_violation'; END IF;
   NEW.cost_cents:=batch.material_cost_cents+batch.labour_cost_cents+batch.overhead_cost_cents;
   RETURN NEW;
 END IF;
 SELECT * INTO src FROM quality_balance WHERE id=NEW.source_id AND completion_id=batch.id;
 IF NOT FOUND OR NEW.command_key IS NULL OR NEW.revision<>src.next_revision OR NEW.quantity_milli>src.available THEN
   RAISE EXCEPTION 'Quality quantity changed' USING ERRCODE='check_violation'; END IF;
 IF NOT ((src.kind IN ('hold','repair') AND NEW.kind IN ('pass','rework','reject'))
   OR (src.kind='rework' AND NEW.kind='repair') OR (src.kind='reject' AND NEW.kind='dispose')
   OR (src.kind='pass' AND NEW.kind='receive')) THEN
   RAISE EXCEPTION 'Invalid quality transition' USING ERRCODE='check_violation'; END IF;
 IF ability='inspect' AND NEW.actor_id IN (src.actor_id,batch.completed_by) THEN
   RAISE EXCEPTION 'Independent inspector required' USING ERRCODE='check_violation'; END IF;
 IF NEW.kind<>'receive' AND coalesce(length(trim(NEW.note)),0) NOT BETWEEN 1 AND 500 THEN
   RAISE EXCEPTION 'Record quality findings' USING ERRCODE='check_violation'; END IF;
 IF NEW.kind='repair' THEN
   IF NOT quality_staffed(w.org_id,w.location_id,batch.completed_by,NEW.actor_id) THEN
     RAISE EXCEPTION 'Independent inspector required' USING ERRCODE='check_violation'; END IF;
   IF coalesce(settings#>>'{production,costing}','materials_labour')<>'materials' THEN
     NEW.extra_cents:=round(w.labour_rate_cents::numeric*NEW.minutes/60);
   END IF;
 END IF;
 NEW.cost_cents:=round(src.balance_cents::numeric*NEW.quantity_milli/src.available)+NEW.extra_cents;
 IF NEW.kind='receive' AND NOT EXISTS(SELECT FROM stock_movement m WHERE m.id=NEW.movement_id
    AND m.org_id=w.org_id AND m.location_id=w.location_id AND m.product_id=w.product_id AND m.created_by=NEW.actor_id
    AND m.kind='receive' AND m.quantity_milli=NEW.quantity_milli AND m.reference=w.number
    AND m.note='Quality receipt '||NEW.command_key::text
    AND m.unit_cost_cents=round(NEW.cost_cents::numeric*1000/NEW.quantity_milli)) THEN
   RAISE EXCEPTION 'Approved receipt must match inventory' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_quality_split BEFORE INSERT OR UPDATE OR DELETE ON production_quality_event
 FOR EACH ROW EXECUTE FUNCTION guard_quality_split();
--> statement-breakpoint
CREATE FUNCTION quality_report() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS (SELECT FROM work_order w JOIN production_policy p ON p.org_id=w.org_id AND p.version=w.policy_version
   WHERE w.id=NEW.work_order_id AND p.standard IS NOT NULL) THEN
   INSERT INTO production_quality_event(org_id,completion_id,actor_id,quantity_milli,kind)
    VALUES(NEW.org_id,NEW.id,NEW.completed_by,NEW.quantity_milli,'hold');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER quality_report AFTER INSERT ON work_order_completion FOR EACH ROW EXECUTE FUNCTION quality_report();
CREATE FUNCTION apply_quality_split() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.kind IN ('hold','receive','dispose','repair') THEN
  UPDATE work_order SET
    held_milli=held_milli+CASE NEW.kind WHEN 'hold' THEN NEW.quantity_milli WHEN 'repair' THEN 0 ELSE -NEW.quantity_milli END,
    produced_milli=produced_milli+CASE WHEN NEW.kind='receive' THEN NEW.quantity_milli ELSE 0 END,
    scrap_milli=scrap_milli+CASE WHEN NEW.kind='dispose' THEN NEW.quantity_milli ELSE 0 END,
    labour_minutes=labour_minutes+NEW.minutes,labour_cost_cents=labour_cost_cents+NEW.extra_cents,updated_at=now()
    WHERE id=(SELECT work_order_id FROM work_order_completion WHERE id=NEW.completion_id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER apply_quality_split AFTER INSERT ON production_quality_event FOR EACH ROW EXECUTE FUNCTION apply_quality_split();
--> statement-breakpoint
CREATE FUNCTION quality_order_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE policy production_policy;
BEGIN
 IF TG_OP='INSERT' AND NEW.held_milli<>0 THEN RAISE EXCEPTION 'Invalid opening hold' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO policy FROM production_policy WHERE org_id=NEW.org_id AND version=NEW.policy_version;
 IF policy.standard IS NULL THEN
   IF NEW.held_milli<>0 THEN RAISE EXCEPTION 'Inspection is off' USING ERRCODE='check_violation'; END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND pg_trigger_depth()=1 AND
  (NEW.held_milli,NEW.produced_milli,NEW.scrap_milli) IS DISTINCT FROM (OLD.held_milli,OLD.produced_milli,OLD.scrap_milli) THEN
  RAISE EXCEPTION 'Only quality decisions change output' USING ERRCODE='check_violation'; END IF;
 IF NEW.held_milli>0 AND NEW.status IN ('completed','cancelled') THEN
  RAISE EXCEPTION 'Resolve held output first' USING ERRCODE='check_violation'; END IF;
 IF NEW.status='completed' AND NEW.produced_milli<NEW.quantity_milli AND coalesce(length(trim(NEW.short_reason)),0) NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'Explain the short closure' USING ERRCODE='check_violation'; END IF;
 IF policy.cards AND NEW.held_milli>0 AND NEW.held_milli+NEW.produced_milli+NEW.scrap_milli>
    coalesce((SELECT done FROM production_card WHERE work_order_id=NEW.id ORDER BY step DESC LIMIT 1),0) THEN
   RAISE EXCEPTION 'Exceeds final handoff' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER quality_order_guard BEFORE INSERT OR UPDATE ON work_order FOR EACH ROW EXECUTE FUNCTION quality_order_guard();
