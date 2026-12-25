CREATE TABLE "production_machine" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"station_id" uuid NOT NULL,
	"name" text NOT NULL,
	"setup" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_machine_id_org_id_unique" UNIQUE("id","org_id")
);
--> statement-breakpoint
CREATE TABLE "production_service" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"starts" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends" timestamp with time zone,
	"reason" text NOT NULL,
	"command_key" uuid,
	"cleared" timestamp with time zone,
	"cleared_by" uuid,
	"resolution" text,
	CONSTRAINT "production_service_machine_id_starts_unique" UNIQUE("machine_id","starts"),
	CONSTRAINT "production_service_org_id_command_key_unique" UNIQUE("org_id","command_key")
);
--> statement-breakpoint
CREATE TABLE "production_shift" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"starts" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "production_slot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"starts" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends" timestamp with time zone NOT NULL,
	"card_id" uuid NOT NULL,
	"booking" uuid NOT NULL,
	"released" timestamp with time zone,
	"reason" text,
	"service_id" uuid
);
--> statement-breakpoint
ALTER TABLE "production_policy" ADD COLUMN "equipment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "production_machine" ADD CONSTRAINT "production_machine_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_machine" ADD CONSTRAINT "production_machine_station_id_org_id_location_id_production_station_id_org_id_location_id_fk" FOREIGN KEY ("station_id","org_id","location_id") REFERENCES "public"."production_station"("id","org_id","location_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_service" ADD CONSTRAINT "production_service_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_service" ADD CONSTRAINT "production_service_machine_id_org_id_production_machine_id_org_id_fk" FOREIGN KEY ("machine_id","org_id") REFERENCES "public"."production_machine"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_shift" ADD CONSTRAINT "production_shift_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_shift" ADD CONSTRAINT "production_shift_machine_id_org_id_production_machine_id_org_id_fk" FOREIGN KEY ("machine_id","org_id") REFERENCES "public"."production_machine"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_slot" ADD CONSTRAINT "production_slot_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_slot" ADD CONSTRAINT "production_slot_service_id_production_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."production_service"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_slot" ADD CONSTRAINT "production_slot_machine_id_org_id_production_machine_id_org_id_fk" FOREIGN KEY ("machine_id","org_id") REFERENCES "public"."production_machine"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_slot" ADD CONSTRAINT "production_slot_card_id_org_id_production_card_id_org_id_fk" FOREIGN KEY ("card_id","org_id") REFERENCES "public"."production_card"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "production_machine_name" ON "production_machine" USING btree ("location_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "production_one_breakdown" ON "production_service" USING btree ("machine_id") WHERE "production_service"."ends" is null and "production_service"."cleared" is null;--> statement-breakpoint
CREATE INDEX "production_booking" ON "production_slot" USING btree ("booking");--> statement-breakpoint
CREATE INDEX "production_card_slots" ON "production_slot" USING btree ("card_id","created_at");
--> statement-breakpoint
-- P5 / R6. Dated shifts and capacity reservations use half-open intervals.
-- Existing routes stay unscheduled. One machine is one capacity lane.
ALTER TABLE production_policy ADD CHECK (NOT equipment OR cards);
ALTER TABLE production_machine ADD CHECK(setup BETWEEN 0 AND 1440 AND length(trim(name)) BETWEEN 1 AND 100);
CREATE TRIGGER production_machine_setup BEFORE INSERT OR UPDATE OR DELETE ON production_machine
 FOR EACH ROW EXECUTE FUNCTION guard_production_setup();
ALTER TABLE production_shift ADD CHECK(ends>starts AND ends<=starts+interval '24 hours'),
 ADD EXCLUDE USING gist(machine_id WITH =,tstzrange(starts,ends,'[)') WITH &&);
ALTER TABLE production_slot ADD CHECK(ends>starts),
 ADD EXCLUDE USING gist(machine_id WITH =,tstzrange(starts,ends,'[)') WITH &&) WHERE (released IS NULL),
 ADD EXCLUDE USING gist(card_id WITH =,tstzrange(starts,ends,'[)') WITH &&) WHERE (released IS NULL);
ALTER TABLE production_service ADD CHECK((ends IS NULL)=(command_key IS NOT NULL)
 AND (ends IS NULL OR ends>starts) AND length(trim(reason)) BETWEEN 1 AND 500),
 ADD EXCLUDE USING gist(machine_id WITH =,tstzrange(starts,ends,'[)') WITH &&) WHERE(ends IS NOT NULL AND cleared IS NULL);
--> statement-breakpoint
CREATE FUNCTION equipment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor uuid:=nullif(current_setting('coredesk.actor',true),'')::uuid;
 m production_machine; c production_card; w work_order; right_name text;
BEGIN
 IF TG_OP='DELETE' THEN
   IF NOT EXISTS(SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
   RAISE EXCEPTION 'Equipment history is permanent' USING ERRCODE='check_violation';
 END IF;
 IF TG_OP='UPDATE' AND TG_TABLE_NAME='production_slot' AND pg_trigger_depth()>1 THEN RETURN NEW; END IF;
 SELECT * INTO m FROM production_machine WHERE id=NEW.machine_id AND org_id=NEW.org_id FOR UPDATE;
 right_name:=CASE WHEN TG_TABLE_NAME='production_service' THEN 'maintain' ELSE 'schedule' END;
 IF NOT FOUND OR NOT production_can(NEW.org_id,actor,right_name,m.location_id)
  OR locked_org_settings(NEW.org_id)#>>'{modules,production}'='false' THEN
   RAISE EXCEPTION 'Equipment access denied' USING ERRCODE='check_violation';
 END IF;
 IF TG_OP='INSERT' AND NEW.created_by IS DISTINCT FROM actor THEN
   RAISE EXCEPTION 'Equipment actor mismatch' USING ERRCODE='check_violation'; END IF;
 IF TG_TABLE_NAME='production_shift' THEN
   IF TG_OP<>'INSERT' OR NEW.ends<=clock_timestamp() THEN
     RAISE EXCEPTION 'Publish a current or future shift' USING ERRCODE='check_violation'; END IF;
 ELSIF TG_TABLE_NAME='production_service' THEN
   IF TG_OP='INSERT' THEN
     IF NEW.cleared IS NOT NULL OR NEW.cleared_by IS NOT NULL OR NEW.resolution IS NOT NULL THEN
       RAISE EXCEPTION 'Open the ticket first' USING ERRCODE='check_violation'; END IF;
     IF NEW.ends IS NULL THEN NEW.starts:=clock_timestamp();
     ELSIF NEW.ends<=clock_timestamp() THEN RAISE EXCEPTION 'Service has already ended' USING ERRCODE='check_violation';
     END IF;
   ELSE
     IF OLD.cleared IS NOT NULL OR OLD.starts>clock_timestamp() OR NEW.cleared_by IS DISTINCT FROM actor
       OR coalesce(length(trim(NEW.resolution)),0) NOT BETWEEN 1 AND 500 OR
       (to_jsonb(NEW)-ARRAY['cleared','cleared_by','resolution']) IS DISTINCT FROM
       (to_jsonb(OLD)-ARRAY['cleared','cleared_by','resolution']) THEN
       RAISE EXCEPTION 'Only active service can be cleared with a resolution' USING ERRCODE='check_violation';
     END IF;
     NEW.cleared:=clock_timestamp();
   END IF;
 ELSE
   SELECT * INTO c FROM production_card WHERE id=NEW.card_id AND org_id=NEW.org_id;
   SELECT * INTO w FROM work_order WHERE id=c.work_order_id;
   IF c.station_id IS DISTINCT FROM m.station_id OR w.status NOT IN ('released','in_progress') OR
     NOT EXISTS(SELECT FROM production_policy WHERE org_id=w.org_id AND version=w.policy_version AND equipment) THEN
     RAISE EXCEPTION 'Machine does not match this card' USING ERRCODE='check_violation'; END IF;
   IF TG_OP='UPDATE' THEN
     IF OLD.released IS NOT NULL OR coalesce(length(trim(NEW.reason)),0) NOT BETWEEN 1 AND 500 OR
      (to_jsonb(NEW)-ARRAY['released','reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['released','reason'])
      OR EXISTS(SELECT FROM production_time WHERE card_id=c.id AND stopped IS NULL) THEN
       RAISE EXCEPTION 'Pause before releasing a booking with a reason' USING ERRCODE='check_violation'; END IF;
     NEW.released:=clock_timestamp();
     RETURN NEW;
   END IF;
   IF NEW.released IS NOT NULL OR NEW.reason IS NOT NULL OR NEW.service_id IS NOT NULL
     OR NEW.ends<=clock_timestamp() OR c.done>=w.quantity_milli+w.scrap_milli
     OR NOT EXISTS(SELECT FROM production_shift WHERE machine_id=m.id AND starts<=NEW.starts AND ends>=NEW.ends)
     OR EXISTS(SELECT FROM production_service WHERE machine_id=m.id AND cleared IS NULL
       AND (ends<=clock_timestamp() OR tstzrange(starts,ends,'[)') && tstzrange(NEW.starts,NEW.ends,'[)')))
     OR EXISTS(SELECT FROM production_slot WHERE card_id=c.id AND released IS NULL AND (booking<>NEW.booking OR machine_id<>m.id))
     OR EXISTS(SELECT FROM production_slot WHERE booking=NEW.booking AND (card_id<>c.id OR released IS NOT NULL)) THEN
     RAISE EXCEPTION 'Capacity unavailable for this booking' USING ERRCODE='check_violation'; END IF;
   IF EXISTS(SELECT FROM production_card prev WHERE prev.work_order_id=w.id AND prev.step=c.step-1
      AND prev.done<w.quantity_milli+w.scrap_milli AND NOT EXISTS(
       SELECT FROM production_slot s WHERE s.card_id=prev.id AND s.released IS NULL
       GROUP BY s.booking HAVING max(s.ends)<=NEW.starts AND max(s.ends)>clock_timestamp())) THEN
     RAISE EXCEPTION 'Schedule the preceding operation first' USING ERRCODE='check_violation'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER equipment_guard BEFORE INSERT OR UPDATE OR DELETE ON production_shift FOR EACH ROW EXECUTE FUNCTION equipment_guard();
CREATE TRIGGER equipment_guard BEFORE INSERT OR UPDATE OR DELETE ON production_slot FOR EACH ROW EXECUTE FUNCTION equipment_guard();
CREATE TRIGGER equipment_guard BEFORE INSERT OR UPDATE OR DELETE ON production_service FOR EACH ROW EXECUTE FUNCTION equipment_guard();
--> statement-breakpoint
-- Invalidate the whole affected booking and downstream reservations. Clearing a
-- ticket never resurrects a plan. Stop time without assigning any output.
CREATE FUNCTION equipment_interrupt() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE affected uuid[];
BEGIN
 SELECT array_agg(DISTINCT c.id) INTO affected
 FROM production_slot s JOIN production_card hit ON hit.id=s.card_id
 JOIN production_card c ON c.work_order_id=hit.work_order_id AND c.step>=hit.step
 WHERE s.machine_id=NEW.machine_id AND s.released IS NULL AND
 tstzrange(s.starts,s.ends,'[)') && tstzrange(NEW.starts,NEW.ends,'[)');
 IF NEW.starts>clock_timestamp() AND EXISTS(SELECT FROM production_time WHERE card_id=ANY(affected) AND stopped IS NULL) THEN
   RAISE EXCEPTION 'Pause affected work before planning service' USING ERRCODE='check_violation'; END IF;
 UPDATE production_time SET stopped=clock_timestamp() WHERE card_id=ANY(affected) AND stopped IS NULL;
 UPDATE production_slot SET released=clock_timestamp(),reason=NEW.reason,service_id=NEW.id
 WHERE card_id=ANY(affected) AND released IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER equipment_interrupt AFTER INSERT ON production_service FOR EACH ROW EXECUTE FUNCTION equipment_interrupt();
--> statement-breakpoint
-- Guard the existing timer writer, including direct SQL and stale browser starts.
CREATE FUNCTION equipment_timer() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE slot production_slot; started_at timestamptz:=NEW.started;
BEGIN
 IF NOT EXISTS(SELECT FROM production_card c JOIN work_order w ON w.id=c.work_order_id
   JOIN production_policy p ON p.org_id=w.org_id AND p.version=w.policy_version WHERE c.id=NEW.card_id AND p.equipment)
   THEN RETURN NEW; END IF;
 SELECT s.* INTO slot FROM production_slot s JOIN production_machine m ON m.id=s.machine_id
 WHERE s.card_id=NEW.card_id AND s.released IS NULL AND s.starts<=started_at AND s.ends>started_at FOR UPDATE OF m;
 IF NOT FOUND THEN RAISE EXCEPTION 'No active machine booking' USING ERRCODE='check_violation'; END IF;
 IF TG_OP='INSERT' THEN
   IF EXISTS(SELECT FROM production_service WHERE machine_id=slot.machine_id AND cleared IS NULL AND starts<=clock_timestamp())
     THEN RAISE EXCEPTION 'Machine needs maintenance clearance' USING ERRCODE='check_violation'; END IF;
 ELSIF NEW.stopped IS NOT NULL THEN
   IF NEW.stopped>slot.ends AND NEW.quantity>0 THEN
     RAISE EXCEPTION 'Booking ended. Pause and reschedule before handoff' USING ERRCODE='check_violation'; END IF;
   NEW.stopped:=least(slot.ends,NEW.stopped);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER equipment_timer BEFORE INSERT OR UPDATE ON production_time FOR EACH ROW EXECUTE FUNCTION equipment_timer();
--> statement-breakpoint
CREATE FUNCTION equipment_finish() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='work_order' THEN
   UPDATE production_slot SET released=clock_timestamp(),reason='Order closed' WHERE released IS NULL
    AND card_id IN(SELECT id FROM production_card WHERE work_order_id=NEW.id);
 ELSIF NEW.done>OLD.done AND NEW.done>=(SELECT quantity_milli+scrap_milli FROM work_order WHERE id=NEW.work_order_id) THEN
   UPDATE production_slot SET released=clock_timestamp(),reason='Operation finished' WHERE released IS NULL AND card_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER equipment_finish AFTER UPDATE OF done ON production_card FOR EACH ROW EXECUTE FUNCTION equipment_finish();
CREATE TRIGGER equipment_close AFTER UPDATE OF status ON work_order FOR EACH ROW
 WHEN (NEW.status IN ('completed','cancelled') AND NEW.status<>OLD.status) EXECUTE FUNCTION equipment_finish();
