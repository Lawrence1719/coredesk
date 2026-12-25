ALTER TABLE "work_order" ADD COLUMN "estimate_cents" bigint;--> statement-breakpoint
ALTER TABLE "work_order_completion" ADD COLUMN "effort_version" integer;
--> statement-breakpoint
-- Older releases deliberately have no estimate: today's prices aren't history.
CREATE FUNCTION freeze_production_estimate() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE settings jsonb; basis numeric; mode text;
BEGIN
 IF NEW.estimate_cents IS DISTINCT FROM OLD.estimate_cents OR
    (OLD.status <> 'draft' AND (NEW.quantity_milli,NEW.currency,NEW.standard_minutes,NEW.labour_rate_cents,NEW.bom_id,NEW.released_at)
     IS DISTINCT FROM (OLD.quantity_milli,OLD.currency,OLD.standard_minutes,OLD.labour_rate_cents,OLD.bom_id,OLD.released_at)) THEN
   RAISE EXCEPTION 'Release estimate is fixed' USING ERRCODE='23514';
 END IF;
 IF OLD.status='draft' AND NEW.status='released' THEN
   settings:=locked_org_settings(NEW.org_id)->'production';
   mode:=coalesce(settings->>'costing','materials_labour');
   SELECT CASE WHEN bool_and(p.currency=NEW.currency AND p.cost_cents IS NOT NULL)
     THEN sum(round(m.required_milli::numeric*p.cost_cents/1000)) END INTO basis
   FROM work_order_material m JOIN product p ON p.id=m.component_id AND p.org_id=m.org_id
   WHERE m.work_order_id=NEW.id;
   IF mode<>'materials' THEN basis:=basis+round(NEW.standard_minutes::numeric*NEW.labour_rate_cents/60); END IF;
   IF mode='full' THEN basis:=basis+round(basis*coalesce((settings->>'overheadPercent')::numeric,0)/100); END IF;
   NEW.estimate_cents:=basis;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER freeze_estimate BEFORE INSERT OR UPDATE ON work_order FOR EACH ROW EXECUTE FUNCTION freeze_production_estimate();
--> statement-breakpoint
-- All steps must hand over the same quantity. Closed segments are immutable.
-- A fallback posting cannot tell us which segments it consumed: don't reuse them.
CREATE FUNCTION production_effort(wo uuid)
RETURNS TABLE(version int, qty bigint, minutes int, cents bigint)
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH last_post AS (
   SELECT coalesce(max(effort_version),0) boundary FROM work_order_completion
   WHERE work_order_id=wo HAVING count(*)=count(effort_version)
 ), batch AS (
   SELECT w.bom_id,min(c.done)-w.produced_milli-w.held_milli-w.scrap_milli amount
   FROM work_order w JOIN production_card c ON c.work_order_id=w.id
   WHERE w.id=wo AND w.status IN ('released','in_progress')
   GROUP BY w.id HAVING min(c.done)=max(c.done)
 ), segments AS (
   SELECT row_number() OVER (ORDER BY t.stopped,t.id) n,b.amount,t.stopped,
     extract(epoch FROM t.stopped-t.started) seconds,op.labour_rate_cents rate
   FROM batch b JOIN production_card c ON c.work_order_id=wo
   JOIN production_time t ON t.card_id=c.id
   JOIN LATERAL (SELECT labour_rate_cents FROM bom_operation WHERE bom_id=b.bom_id
     ORDER BY position,id OFFSET (c.step-1) LIMIT 1) op ON true WHERE b.amount>0
 )
 SELECT max(n)::int,amount,round(sum(seconds)/60)::int,round(sum(seconds*rate)/3600)::bigint
 FROM segments,last_post WHERE n>boundary GROUP BY amount HAVING bool_and(stopped IS NOT NULL)
$$;
CREATE FUNCTION production_effort_reviewers(tenant uuid,document uuid,requester uuid)
RETURNS TABLE(id uuid) LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT m.user_id FROM member m JOIN work_order w ON w.org_id=m.organization_id
 WHERE w.org_id=tenant AND w.id=document AND m.user_id<>requester
 AND production_can(tenant,m.user_id,'approve_time',w.location_id)
 AND EXISTS (SELECT FROM production_effort(document))
 AND NOT EXISTS (SELECT FROM production_card c JOIN production_time t ON t.card_id=c.id
   WHERE c.work_order_id=document AND t.operator_id=m.user_id)
$$;
--> statement-breakpoint
CREATE FUNCTION check_effort_decision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE req approval_request;
BEGIN
 SELECT * INTO req FROM approval_request WHERE id=NEW.request_id AND org_id=NEW.org_id;
 IF req.doc_type='production_time' AND (req.status<>'pending' OR NOT EXISTS (
   SELECT FROM production_effort_reviewers(req.org_id,req.doc_id,req.requester_id) r,production_effort(req.doc_id) e
   WHERE r.id=NEW.decider_id AND req.category=e.version::text
 )) THEN RAISE EXCEPTION 'Current time and independent reviewer required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER effort_decision BEFORE INSERT ON approval_decision FOR EACH ROW EXECUTE FUNCTION check_effort_decision();
CREATE FUNCTION cancel_effort_review() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 UPDATE approval_request SET status='cancelled',decided_at=now()
 WHERE org_id=NEW.org_id AND doc_type='production_time' AND status='pending'
 AND doc_id=(SELECT work_order_id FROM production_card WHERE id=NEW.card_id);
 RETURN NEW;
END $$;
CREATE TRIGGER cancel_effort AFTER INSERT ON production_time FOR EACH ROW EXECUTE FUNCTION cancel_effort_review();
--> statement-breakpoint
CREATE UNIQUE INDEX production_effort_once ON work_order_completion(work_order_id,effort_version) WHERE effort_version IS NOT NULL;
CREATE FUNCTION check_effort_post() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE effort record; approved boolean;
BEGIN
 IF TG_OP<>'INSERT' THEN
   IF OLD.effort_version IS NOT NULL OR NEW.effort_version IS NOT NULL THEN
     IF TG_OP='DELETE' AND pg_trigger_depth()>1 THEN RETURN OLD; END IF;
     IF TG_OP='DELETE' OR (to_jsonb(OLD)-'completed_by') IS DISTINCT FROM (to_jsonb(NEW)-'completed_by') THEN
       RAISE EXCEPTION 'Posted time is fixed' USING ERRCODE='23514';
     END IF;
   END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
   RETURN NEW;
 END IF;
 PERFORM FROM work_order WHERE id=NEW.work_order_id AND org_id=NEW.org_id FOR UPDATE;
 SELECT * INTO effort FROM production_effort(NEW.work_order_id);
 IF EXISTS (SELECT FROM approval_request WHERE org_id=NEW.org_id AND doc_type='production_time'
    AND doc_id=NEW.work_order_id AND status='pending') THEN
   RAISE EXCEPTION 'Time review pending' USING ERRCODE='23514';
 END IF;
 SELECT EXISTS (SELECT FROM approval_request a JOIN approval_decision d ON d.request_id=a.id AND d.org_id=a.org_id
   WHERE a.org_id=NEW.org_id AND a.doc_type='production_time' AND a.doc_id=NEW.work_order_id
   AND a.category=effort.version::text AND a.status='approved' AND d.approved) INTO approved;
 IF approved IS DISTINCT FROM (NEW.effort_version IS NOT NULL) OR (approved AND
   (NEW.effort_version<>effort.version OR NEW.quantity_milli+NEW.scrap_milli<>effort.qty
    OR NEW.labour_minutes<>effort.minutes OR NEW.labour_cost_cents<>
    CASE WHEN locked_org_settings(NEW.org_id)#>>'{production,costing}'='materials' THEN 0 ELSE effort.cents END))
 THEN RAISE EXCEPTION 'Post only the approved batch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_effort BEFORE INSERT OR UPDATE OR DELETE ON work_order_completion FOR EACH ROW EXECUTE FUNCTION check_effort_post();
