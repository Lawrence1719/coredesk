-- Only new work orders opt in. A null policy is the legacy Basic path.
CREATE FUNCTION production_can(tenant uuid, actor uuid, ability text, site uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS (
   SELECT FROM member m CROSS JOIN LATERAL regexp_split_to_table(m.role,'\s*,\s*') r
   WHERE m.organization_id=tenant AND m.user_id=actor
   AND (site IS NULL OR retail_has(tenant,actor,'inventory.move',site))
   AND (r IN ('owner','admin') OR (r='member' AND ability IN ('read','work','complete'))
    OR EXISTS (SELECT FROM organization_role cr WHERE cr.organization_id=tenant
      AND cr.role=r AND cr.permission::jsonb->'production' ? ability
      AND cr.permission::jsonb->'production' ? 'read'))
 )
$$;
--> statement-breakpoint
CREATE TABLE "production_card" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"station_id" uuid NOT NULL,
	"step" integer NOT NULL,
	"operation" text NOT NULL,
	"assignee" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"done" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "production_card_id_org_id_unique" UNIQUE("id","org_id"),
	CONSTRAINT "production_card_work_order_id_step_unique" UNIQUE("work_order_id","step")
);
--> statement-breakpoint
CREATE TABLE "production_policy" (
	"org_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"preset" text NOT NULL,
	"cards" boolean NOT NULL,
	"review" boolean NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_policy_org_id_version_pk" PRIMARY KEY("org_id","version")
);
--> statement-breakpoint
CREATE TABLE "production_route" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bom_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"stations" uuid[] NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_route_org_id_bom_id_location_id_version_unique" UNIQUE("org_id","bom_id","location_id","version"),
	CONSTRAINT "production_route_id_org_id_bom_id_location_id_unique" UNIQUE("id","org_id","bom_id","location_id")
);
--> statement-breakpoint
CREATE TABLE "production_station" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "production_station_id_org_id_location_id_unique" UNIQUE("id","org_id","location_id")
);
--> statement-breakpoint
CREATE TABLE "production_time" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"card_id" uuid NOT NULL,
	"operator_id" uuid NOT NULL,
	"started" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"stopped" timestamp with time zone,
	"quantity" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_order" ADD COLUMN "policy_version" integer;--> statement-breakpoint
ALTER TABLE "work_order" ADD COLUMN "route_id" uuid;--> statement-breakpoint
ALTER TABLE "work_order" ADD COLUMN "draft_revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "production_card" ADD CONSTRAINT "production_card_work_order_id_org_id_work_order_id_org_id_fk" FOREIGN KEY ("work_order_id","org_id") REFERENCES "public"."work_order"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_card" ADD CONSTRAINT "production_card_station_id_org_id_location_id_production_station_id_org_id_location_id_fk" FOREIGN KEY ("station_id","org_id","location_id") REFERENCES "public"."production_station"("id","org_id","location_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_policy" ADD CONSTRAINT "production_policy_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_route" ADD CONSTRAINT "production_route_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_route" ADD CONSTRAINT "production_route_location_id_org_id_location_id_org_id_fk" FOREIGN KEY ("location_id","org_id") REFERENCES "public"."location"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_route" ADD CONSTRAINT "production_route_bom_id_org_id_bom_id_org_id_fk" FOREIGN KEY ("bom_id","org_id") REFERENCES "public"."bom"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_station" ADD CONSTRAINT "production_station_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_station" ADD CONSTRAINT "production_station_location_id_org_id_location_id_org_id_fk" FOREIGN KEY ("location_id","org_id") REFERENCES "public"."location"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_time" ADD CONSTRAINT "production_time_card_id_org_id_production_card_id_org_id_fk" FOREIGN KEY ("card_id","org_id") REFERENCES "public"."production_card"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "production_assigned" ON "production_card" USING btree ("org_id","assignee");--> statement-breakpoint
CREATE UNIQUE INDEX "station_name" ON "production_station" USING btree ("org_id","location_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "one_active_operator" ON "production_time" USING btree ("org_id","operator_id") WHERE "production_time"."stopped" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "one_active_timer" ON "production_time" USING btree ("card_id") WHERE "production_time"."stopped" is null;--> statement-breakpoint
CREATE INDEX "production_segments" ON "production_time" USING btree ("card_id","started");--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_org_id_policy_version_production_policy_org_id_version_fk" FOREIGN KEY ("org_id","policy_version") REFERENCES "public"."production_policy"("org_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_order" ADD CONSTRAINT "work_order_route_id_org_id_bom_id_location_id_production_route_id_org_id_bom_id_location_id_fk" FOREIGN KEY ("route_id","org_id","bom_id","location_id") REFERENCES "public"."production_route"("id","org_id","bom_id","location_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE production_policy ADD CHECK(version>0 AND preset IN ('basic','standard','advanced'));
ALTER TABLE production_station ADD CHECK(length(trim(name)) BETWEEN 1 AND 80);
ALTER TABLE production_route ADD CHECK(version>0 AND cardinality(stations)>0 AND array_lower(stations,1)=1);
ALTER TABLE production_card ADD CHECK(step>0 AND done>=0 AND revision>=0);
ALTER TABLE production_time ADD CHECK(stopped>=started AND quantity>=0);
--> statement-breakpoint
CREATE FUNCTION guard_production_setup() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN
   IF TG_OP='DELETE' AND NOT EXISTS (SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
   RAISE EXCEPTION 'Published production records cannot change';
 END IF;
 IF NOT production_can(NEW.org_id,NEW.created_by,'manage',(to_jsonb(NEW)->>'location_id')::uuid)
   OR locked_org_settings(NEW.org_id)#>>'{modules,production}'='false' THEN RAISE EXCEPTION 'Production setup not allowed'; END IF;
 IF TG_TABLE_NAME='production_route' THEN
   IF cardinality(NEW.stations)<>(SELECT count(*) FROM bom_operation WHERE bom_id=NEW.bom_id AND org_id=NEW.org_id)
    OR EXISTS (SELECT FROM unnest(NEW.stations) s WHERE NOT EXISTS (SELECT FROM production_station
      WHERE id=s AND org_id=NEW.org_id AND location_id=NEW.location_id)) THEN RAISE EXCEPTION 'Invalid station route'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER production_setup BEFORE INSERT OR UPDATE OR DELETE ON production_policy FOR EACH ROW EXECUTE FUNCTION guard_production_setup();
CREATE TRIGGER production_setup BEFORE INSERT OR UPDATE OR DELETE ON production_station FOR EACH ROW EXECUTE FUNCTION guard_production_setup();
CREATE TRIGGER production_setup BEFORE INSERT OR UPDATE OR DELETE ON production_route FOR EACH ROW EXECUTE FUNCTION guard_production_setup();
--> statement-breakpoint
-- Eligibility is resolved on the current draft, never on an inbox result cached for another site.
CREATE FUNCTION production_reviewers(tenant uuid, document uuid, requester uuid)
RETURNS TABLE(id uuid) LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT m.user_id FROM member m JOIN work_order w ON w.org_id=m.organization_id
 WHERE w.org_id=tenant AND w.id=document AND w.status='draft' AND m.user_id<>requester
 AND production_can(tenant,m.user_id,'review',w.location_id)
$$;
CREATE FUNCTION guard_release_decision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE req approval_request;
BEGIN
 SELECT * INTO req FROM approval_request WHERE id=NEW.request_id AND org_id=NEW.org_id;
 IF req.doc_type='production_release' AND (req.status<>'pending' OR NOT EXISTS (
   SELECT FROM production_reviewers(req.org_id,req.doc_id,req.requester_id) WHERE id=NEW.decider_id
 )) THEN RAISE EXCEPTION 'Independent production reviewer required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER production_decision BEFORE INSERT ON approval_decision FOR EACH ROW EXECUTE FUNCTION guard_release_decision();
--> statement-breakpoint
CREATE FUNCTION release_reviewed(w work_order) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS (SELECT FROM approval_request a JOIN approval_decision d ON d.request_id=a.id AND d.org_id=a.org_id
  WHERE a.org_id=w.org_id AND a.doc_id=w.id AND a.doc_type='production_release'
  AND a.category=w.draft_revision::text AND a.status='approved' AND d.approved AND d.decider_id<>a.requester_id)
$$;
--> statement-breakpoint
CREATE FUNCTION production_plan() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE policy production_policy; changed boolean:=false; handed bigint;
BEGIN
 IF TG_OP='INSERT' THEN
   SELECT * INTO policy FROM production_policy WHERE org_id=NEW.org_id ORDER BY version DESC LIMIT 1;
   NEW.policy_version:=CASE WHEN policy.cards OR policy.review THEN policy.version END;
   IF NEW.policy_version IS NOT NULL AND (NEW.status<>'draft' OR NEW.produced_milli<>0 OR NEW.scrap_milli<>0) THEN
     RAISE EXCEPTION 'Managed work starts as a draft';
   END IF;
   NEW.draft_revision:=1;
   NEW.route_id:=NULL;
 ELSE
   IF OLD.policy_version IS NULL THEN
     IF TG_OP='DELETE' THEN RETURN OLD; END IF;
     NEW.policy_version:=NULL; NEW.route_id:=NULL; RETURN NEW;
   END IF;
   IF TG_OP='DELETE' OR OLD.status='draft' AND (NEW.status='cancelled' OR
      (NEW.quantity_milli,NEW.location_id,NEW.notes,NEW.due_on,NEW.route_id,NEW.draft_revision)
      IS DISTINCT FROM (OLD.quantity_milli,OLD.location_id,OLD.notes,OLD.due_on,OLD.route_id,OLD.draft_revision)) THEN
     UPDATE approval_request SET status='cancelled',decided_at=now()
       WHERE org_id=OLD.org_id AND doc_type='production_release' AND doc_id=OLD.id AND status='pending';
     changed:=true;
   END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
   IF (NEW.policy_version,NEW.bom_id,NEW.product_id,NEW.org_id) IS DISTINCT FROM
      (OLD.policy_version,OLD.bom_id,OLD.product_id,OLD.org_id) THEN RAISE EXCEPTION 'Plan is pinned'; END IF;
   SELECT * INTO STRICT policy FROM production_policy WHERE org_id=NEW.org_id AND version=NEW.policy_version;
   IF OLD.status IN ('completed','cancelled') AND
     (NEW.status,NEW.produced_milli,NEW.scrap_milli) IS DISTINCT FROM (OLD.status,OLD.produced_milli,OLD.scrap_milli)
     THEN RAISE EXCEPTION 'Closed work cannot be reopened'; END IF;
   IF OLD.status='draft' THEN
     IF NEW.produced_milli<>0 OR NEW.scrap_milli<>0 THEN RAISE EXCEPTION 'Release this order first'; END IF;
     IF NEW.status NOT IN ('draft','cancelled','released') THEN RAISE EXCEPTION 'Release this order first'; END IF;
     NEW.draft_revision:=OLD.draft_revision+changed::int;
     IF NEW.status='released' THEN
       IF changed OR (policy.review AND NOT release_reviewed(OLD)) THEN RAISE EXCEPTION 'Release review required'; END IF;
       IF policy.cards AND NEW.route_id IS NULL THEN RAISE EXCEPTION 'Route required'; END IF;
     END IF;
   ELSIF (NEW.quantity_milli,NEW.location_id,NEW.route_id) IS DISTINCT FROM
      (OLD.quantity_milli,OLD.location_id,OLD.route_id) OR NEW.status='draft' OR
      (NEW.status='released' AND OLD.status<>'released') THEN RAISE EXCEPTION 'Released plan is pinned';
   END IF;
   IF OLD.status='in_progress' AND NEW.status='cancelled' THEN RAISE EXCEPTION 'Work has started'; END IF;
   IF NEW.produced_milli<OLD.produced_milli OR NEW.scrap_milli<OLD.scrap_milli THEN RAISE EXCEPTION 'Reported output cannot decrease'; END IF;
   IF policy.cards AND OLD.status IN ('released','in_progress') THEN
     SELECT done INTO handed FROM production_card WHERE work_order_id=OLD.id ORDER BY step DESC LIMIT 1;
     IF handed IS NULL OR NEW.produced_milli+NEW.scrap_milli>handed THEN RAISE EXCEPTION 'Exceeds last card'; END IF;
     IF NEW.status IN ('completed','cancelled') AND EXISTS (
       SELECT FROM production_card c LEFT JOIN production_time t ON t.card_id=c.id AND t.stopped IS NULL
       WHERE c.work_order_id=OLD.id AND (t.id IS NOT NULL OR c.done<>NEW.produced_milli+NEW.scrap_milli)
     ) THEN RAISE EXCEPTION 'Resolve outstanding job cards first'; END IF;
   END IF;
 END IF;
 IF NEW.policy_version IS NOT NULL AND NEW.status='released' AND OLD.status='draft' AND
   locked_org_settings(NEW.org_id)#>>'{modules,inventory}'='false' THEN RAISE EXCEPTION 'Inventory disabled'; END IF;
 IF NEW.policy_version IS NOT NULL AND locked_org_settings(NEW.org_id)#>>'{modules,production}'='false' THEN
   RAISE EXCEPTION 'Production disabled';
 END IF;
 IF policy.cards AND (TG_OP='INSERT' OR NEW.location_id<>OLD.location_id OR (NEW.draft_revision<>OLD.draft_revision AND NEW.route_id IS NULL)) THEN
   SELECT id INTO NEW.route_id FROM production_route WHERE org_id=NEW.org_id AND bom_id=NEW.bom_id AND location_id=NEW.location_id ORDER BY version DESC LIMIT 1;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER production_plan BEFORE INSERT OR UPDATE OR DELETE ON work_order FOR EACH ROW EXECUTE FUNCTION production_plan();
--> statement-breakpoint
CREATE FUNCTION dispatch_cards() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO production_card(org_id,work_order_id,location_id,step,operation,station_id)
 SELECT NEW.org_id,NEW.id,NEW.location_id,s.n,o.name,r.stations[s.n]
 FROM production_route r CROSS JOIN LATERAL generate_subscripts(r.stations,1) s(n)
 JOIN (SELECT name,row_number() OVER(ORDER BY position,id) AS n FROM bom_operation WHERE bom_id=NEW.bom_id) o ON o.n=s.n
 WHERE r.id=NEW.route_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'No operations for this route'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dispatch_cards AFTER UPDATE OF status ON work_order FOR EACH ROW
 WHEN (OLD.status='draft' AND NEW.status='released' AND NEW.route_id IS NOT NULL) EXECUTE FUNCTION dispatch_cards();
--> statement-breakpoint
-- Card updates are the single writer for time segments. All paths lock the order first.
CREATE FUNCTION production_card_write() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w work_order; actor uuid:=nullif(current_setting('coredesk.actor',true),'')::uuid;
 command text:=current_setting('coredesk.card_action',true); available bigint; running production_time;
BEGIN
 IF TG_OP='DELETE' THEN
   IF EXISTS(SELECT FROM organization WHERE id=OLD.org_id) THEN RAISE EXCEPTION 'Card history is permanent'; END IF;
   RETURN OLD;
 END IF;
 IF TG_OP='INSERT' THEN
   IF pg_trigger_depth()<2 OR NEW.done<>0 THEN RAISE EXCEPTION 'Release creates cards'; END IF;
   RETURN NEW;
 END IF;
 SELECT * INTO STRICT w FROM work_order WHERE id=OLD.work_order_id AND org_id=OLD.org_id FOR UPDATE;
 IF w.status NOT IN ('released','in_progress') OR locked_org_settings(w.org_id)#>>'{modules,production}'='false'
   OR NEW.revision<>OLD.revision+1 OR (to_jsonb(NEW)-ARRAY['done','assignee','revision']) IS DISTINCT FROM
   (to_jsonb(OLD)-ARRAY['done','assignee','revision']) THEN RAISE EXCEPTION 'Invalid card change'; END IF;
 SELECT * INTO running FROM production_time WHERE card_id=OLD.id AND stopped IS NULL;
 IF command='assign' THEN
   IF NOT production_can(w.org_id,actor,'dispatch',w.location_id) OR NEW.done<>OLD.done
     OR NOT production_can(w.org_id,NEW.assignee,'work',w.location_id) OR running.id IS NOT NULL
     OR OLD.done>=w.quantity_milli+w.scrap_milli THEN RAISE EXCEPTION 'Cannot assign this card'; END IF;
   RETURN NEW;
 END IF;
 IF command='recover' THEN
   IF running.id IS NULL OR NOT production_can(w.org_id,actor,'dispatch',w.location_id)
     OR production_can(w.org_id,running.operator_id,'work',w.location_id)
     OR NEW.assignee IS DISTINCT FROM OLD.assignee OR NEW.done<>OLD.done THEN
     RAISE EXCEPTION 'Cannot recover this timer';
   END IF;
   UPDATE production_time SET stopped=clock_timestamp() WHERE id=running.id;
   RETURN NEW;
 END IF;
 IF actor IS DISTINCT FROM OLD.assignee OR NEW.assignee IS DISTINCT FROM OLD.assignee
   OR NOT production_can(w.org_id,actor,'work',w.location_id) THEN RAISE EXCEPTION 'Not your card'; END IF;
 SELECT done INTO available FROM production_card WHERE work_order_id=w.id AND step=OLD.step-1;
 IF OLD.step=1 THEN available:=w.quantity_milli+w.scrap_milli; END IF;
 IF available IS NULL OR NEW.done>available OR NEW.done<OLD.done THEN RAISE EXCEPTION 'Exceeds handoff'; END IF;
 IF command='start' AND NEW.done=OLD.done AND OLD.done<available AND running.id IS NULL THEN
   INSERT INTO production_time(org_id,card_id,operator_id) VALUES(w.org_id,OLD.id,actor);
 ELSIF running.operator_id=actor AND ((command='pause' AND NEW.done=OLD.done) OR (command='report' AND NEW.done>OLD.done)) THEN
   UPDATE production_time SET stopped=clock_timestamp(),quantity=NEW.done-OLD.done WHERE id=running.id;
 ELSE RAISE EXCEPTION 'Invalid timer transition';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER production_card_write BEFORE INSERT OR UPDATE OR DELETE ON production_card FOR EACH ROW EXECUTE FUNCTION production_card_write();
CREATE FUNCTION protect_production_time() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
 IF pg_trigger_depth()<2 OR TG_OP='DELETE' OR (TG_OP='UPDATE' AND OLD.stopped IS NOT NULL) THEN
   RAISE EXCEPTION 'Time records are written by card actions only';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_production_time BEFORE INSERT OR UPDATE OR DELETE ON production_time FOR EACH ROW EXECUTE FUNCTION protect_production_time();
