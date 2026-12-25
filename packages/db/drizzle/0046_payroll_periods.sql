-- Phase 3: non-overlapping pay periods and private adjustments.
-- Freeze gross and net; only payment records cash. No historical rewrite.
CREATE TABLE "payroll_adjustment" (
	"org_id" uuid NOT NULL,
	"start_day" date NOT NULL,
	"frequency" text NOT NULL,
	"employee_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"items" jsonb NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "payroll_adjustment_org_id_start_day_frequency_employee_id_pk" PRIMARY KEY("org_id","start_day","frequency","employee_id")
);
--> statement-breakpoint
ALTER TABLE "payroll_adjustment" ADD CONSTRAINT "payroll_adjustment_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_adjustment" ADD CONSTRAINT "payroll_adjustment_employee_id_org_id_employee_id_org_id_fk" FOREIGN KEY ("employee_id","org_id") REFERENCES "public"."employee"("id","org_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- D2: the existing week column is the inclusive start. Legacy snapshots are weekly.
CREATE FUNCTION payroll_end(d date, cadence text) RETURNS date LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE
    WHEN cadence='weekly' AND extract(isodow FROM d)=1 THEN d+6
    WHEN cadence='semi-monthly' AND extract(day FROM d)=1 THEN d+14
    WHEN (cadence='monthly' AND extract(day FROM d)=1)
      OR (cadence='semi-monthly' AND extract(day FROM d)=16)
    THEN (date_trunc('month',d::timestamp)+interval '1 month - 1 day')::date
  END
$$;
--> statement-breakpoint
ALTER TABLE payroll_run ADD CONSTRAINT payroll_periods_no_overlap
  EXCLUDE USING gist (org_id WITH =, daterange(week,payroll_end(week,coalesce(snapshot->>'frequency','weekly')),'[]') WITH &&)
  WHERE (status <> 'returned');
--> statement-breakpoint
CREATE FUNCTION valid_pay_items(items jsonb, currency text) RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_typeof(items)='array' AND jsonb_array_length(items)<=32 AND NOT EXISTS (
    SELECT FROM jsonb_array_elements(items) i WHERE
      coalesce(i->>'kind','') NOT IN ('allowance','bonus','deduction','tax','contribution')
      OR jsonb_typeof(i->'label') IS DISTINCT FROM 'string'
      OR length(trim(i->>'label')) NOT BETWEEN 1 AND 80
      OR jsonb_typeof(i->'cents') IS DISTINCT FROM 'number'
      OR (i->>'cents') !~ '^[1-9][0-9]{0,12}$'
      OR (currency='JPY' AND (i->>'cents')::bigint%100<>0)
  )
$$;
--> statement-breakpoint
ALTER TABLE payroll_adjustment ADD CONSTRAINT payroll_adjustment_valid CHECK (
  payroll_end(start_day,frequency) IS NOT NULL AND valid_pay_items(items,currency) IS TRUE
);
--> statement-breakpoint
CREATE TRIGGER payroll_adjustment_enabled BEFORE INSERT OR UPDATE OR DELETE ON payroll_adjustment
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('hr');
--> statement-breakpoint
CREATE FUNCTION payroll_manager(tenant uuid, actor uuid) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE roles text[];
BEGIN
  SELECT regexp_split_to_array(role,'\s*,\s*') INTO roles FROM member
    WHERE organization_id=tenant AND user_id=actor FOR SHARE;
  RETURN roles IS NOT NULL AND (roles && ARRAY['owner','admin'] OR EXISTS (
    SELECT FROM organization_role WHERE organization_id=tenant AND role=ANY(roles)
      AND permission::jsonb->'hr' @> '["manage"]'::jsonb FOR SHARE
  ));
END $$;
--> statement-breakpoint
-- A different cadence must not silently strand saved earnings or deductions.
CREATE FUNCTION conflicting_pay_draft(tenant uuid, first_day date, cadence text)
RETURNS TABLE(week date,frequency text) LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT a.start_day,a.frequency FROM payroll_adjustment a
  WHERE a.org_id=tenant AND a.items<>'[]'::jsonb AND (a.start_day,a.frequency)<>(first_day,cadence)
    AND daterange(a.start_day,payroll_end(a.start_day,a.frequency),'[]')
      && daterange(first_day,payroll_end(first_day,cadence),'[]')
  ORDER BY a.start_day LIMIT 1
$$;
--> statement-breakpoint
CREATE FUNCTION guard_payroll_adjustment() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  actor uuid := nullif(current_setting('app.payroll_actor',true),'')::uuid;
BEGIN
  IF TG_OP='DELETE' THEN
    IF NOT EXISTS(SELECT FROM organization WHERE id=OLD.org_id) OR
      NOT EXISTS(SELECT FROM employee WHERE id=OLD.employee_id) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Clear individual adjustments through payroll' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND (OLD.org_id,OLD.start_day,OLD.frequency,OLD.employee_id)
    IS DISTINCT FROM (NEW.org_id,NEW.start_day,NEW.frequency,NEW.employee_id) THEN
    RAISE EXCEPTION 'Cannot move payroll adjustments' USING ERRCODE='23514';
  END IF;
  IF NEW.updated_by IS DISTINCT FROM actor OR NOT payroll_manager(NEW.org_id,actor) THEN
    RAISE EXCEPTION 'Payroll requires HR management access' USING ERRCODE='23514';
  END IF;
  IF NEW.items<>'[]'::jsonb AND EXISTS (SELECT FROM conflicting_pay_draft(NEW.org_id,NEW.start_day,NEW.frequency)) THEN
    RAISE EXCEPTION 'Overlapping payroll adjustments' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT FROM employee WHERE id=NEW.employee_id AND org_id=NEW.org_id AND pay_currency=NEW.currency FOR SHARE)
    OR EXISTS (SELECT FROM payroll_run WHERE org_id=NEW.org_id AND status<>'returned'
      AND daterange(week,payroll_end(week,coalesce(snapshot->>'frequency','weekly')),'[]')
        && daterange(NEW.start_day,payroll_end(NEW.start_day,NEW.frequency),'[]')) THEN
    RAISE EXCEPTION 'Wrong employee currency or locked payroll period' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payroll_adjustment_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_adjustment
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_adjustment();
--> statement-breakpoint
-- D4: validate the snapshot independently of the browser and the TS calculator.
CREATE FUNCTION check_payroll_net(snapshot jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT NOT EXISTS (
    SELECT FROM jsonb_array_elements(snapshot->'people') p
    CROSS JOIN LATERAL (
      SELECT coalesce(sum((i->>'cents')::bigint) FILTER (WHERE i->>'kind' IN ('bonus','allowance')),0) additions,
             coalesce(sum((i->>'cents')::bigint) FILTER (WHERE i->>'kind' NOT IN ('bonus','allowance')),0) deductions
      FROM jsonb_array_elements(p->'items') i
    ) a
    WHERE valid_pay_items(p->'items',p->>'currency') IS NOT TRUE
       OR coalesce(p->>'baseCents','') !~ '^[0-9]+$'
       OR coalesce(p->>'netCents','') !~ '^[0-9]+$'
       OR (p->>'baseCents')::bigint + additions <> (p->>'grossCents')::bigint
       OR (p->>'grossCents')::bigint - deductions <> (p->>'netCents')::bigint
  )
$$;
--> statement-breakpoint
-- The only source of payment and journal totals is the immutable employee snapshot.
CREATE FUNCTION payroll_amounts(snapshot jsonb) RETURNS TABLE(currency text,gross bigint,net bigint)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p->>'currency',sum((p->>'grossCents')::bigint)::bigint,
    sum((CASE WHEN snapshot ? 'frequency' THEN p->>'netCents' ELSE p->>'grossCents' END)::bigint)::bigint
  FROM jsonb_array_elements(snapshot->'people') p GROUP BY 1
$$;
--> statement-breakpoint
-- D3: journal entries derive from locked states, so posting cannot be replayed or edited.
CREATE VIEW payroll_journal WITH (security_invoker=true) AS
  SELECT r.org_id,r.id run_id,a.currency,v.account,v.cents,v.posted_at
  FROM payroll_run r CROSS JOIN LATERAL payroll_amounts(r.snapshot) a
  CROSS JOIN LATERAL (VALUES
    ('wage_expense',a.gross,r.reviewed_at),
    ('deductions_payable',a.net-a.gross,r.reviewed_at),
    ('wages_payable',-a.net,r.reviewed_at),
    ('wages_payable',a.net,r.paid_at),
    ('cash',-a.net,r.paid_at)
  ) v(account,cents,posted_at)
  WHERE r.status IN ('approved','paid') AND v.posted_at IS NOT NULL AND v.cents<>0;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION guard_payroll_run() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  actor uuid := nullif(current_setting('app.payroll_actor',true),'')::uuid;
  cadence text := coalesce(NEW.snapshot->>'frequency','weekly');
  last_day date := payroll_end(NEW.week,cadence);
  sums jsonb;
BEGIN
  IF TG_OP='DELETE' THEN
    IF NOT EXISTS (SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Payroll history cannot be deleted' USING ERRCODE='check_violation';
  END IF;
  IF NOT payroll_manager(NEW.org_id,actor) THEN
    RAISE EXCEPTION 'Payroll requires HR management access' USING ERRCODE='check_violation';
  END IF;

  IF TG_OP='INSERT' THEN
    IF NEW.status <> 'submitted' OR NEW.submitted_by IS DISTINCT FROM actor
       OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.return_reason IS NOT NULL
       OR NEW.paid_by IS NOT NULL OR NEW.paid_at IS NOT NULL OR NEW.reference IS NOT NULL THEN
      RAISE EXCEPTION 'Submit payroll before review' USING ERRCODE='check_violation';
    END IF;
    NEW.submitted_at := clock_timestamp();
    IF last_day IS NULL
       OR last_day >= (now() AT TIME ZONE coalesce((SELECT time_zone FROM hr_settings WHERE org_id=NEW.org_id),'UTC'))::date
       OR NEW.snapshot->>'week' IS DISTINCT FROM NEW.week::text
       OR NEW.snapshot->>'blocked' IS DISTINCT FROM '0'
       OR jsonb_typeof(NEW.snapshot->'people') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Payroll requires a completed period without unresolved items' USING ERRCODE='check_violation';
    END IF;
    IF EXISTS (
      SELECT FROM jsonb_array_elements(NEW.snapshot->'people') p
      LEFT JOIN employee e ON e.id=(p->>'id')::uuid AND e.org_id=NEW.org_id
      WHERE e.id IS NULL OR coalesce(p->>'currency','') !~ '^[A-Z]{3}$'
         OR coalesce(p->>'grossCents','') !~ '^[0-9]+$' OR p->'flags' IS DISTINCT FROM '[]'::jsonb
    ) OR (SELECT count(DISTINCT (p->>'id')::uuid) FROM jsonb_array_elements(NEW.snapshot->'people') p)
      <> jsonb_array_length(NEW.snapshot->'people') THEN
      RAISE EXCEPTION 'Invalid employee or unresolved pay in payroll' USING ERRCODE='check_violation';
    END IF;
    IF NEW.snapshot ? 'frequency' THEN
      IF NEW.snapshot->>'frequency' IS NULL OR NEW.snapshot->>'end' IS DISTINCT FROM last_day::text
        OR NOT check_payroll_net(NEW.snapshot) THEN
        RAISE EXCEPTION 'Invalid payroll breakdown or period' USING ERRCODE='23514';
      END IF;
    ELSIF EXISTS (SELECT FROM jsonb_array_elements(NEW.snapshot->'people') p WHERE p ?| ARRAY['items','netCents','baseCents']) THEN
      RAISE EXCEPTION 'Payroll adjustments require a period' USING ERRCODE='23514';
    END IF;
    IF EXISTS (SELECT FROM conflicting_pay_draft(NEW.org_id,NEW.week,cadence)) OR EXISTS (
      SELECT FROM payroll_adjustment a
      WHERE a.org_id=NEW.org_id AND a.start_day=NEW.week AND a.frequency=cadence AND a.items<>'[]'::jsonb
        AND NOT EXISTS (SELECT FROM jsonb_array_elements(NEW.snapshot->'people') p
          WHERE (p->>'id')::uuid=a.employee_id AND p->>'currency'=a.currency AND p->'items'=a.items)
    ) THEN
      RAISE EXCEPTION 'Unresolved payroll adjustments' USING ERRCODE='23514';
    END IF;
    SELECT jsonb_object_agg(currency,cents) INTO sums FROM (
      SELECT p->>'currency' currency, sum((p->>'grossCents')::bigint) cents
      FROM jsonb_array_elements(NEW.snapshot->'people') p GROUP BY 1
    ) totals;
    IF sums IS NULL OR NOT EXISTS (SELECT FROM jsonb_each_text(sums) WHERE value::bigint>0)
       OR sums IS DISTINCT FROM (SELECT jsonb_object_agg(t->>'currency',t->'cents')
          FROM jsonb_array_elements(NEW.snapshot->'totals') t)
       OR jsonb_array_length(NEW.snapshot->'totals') <> (SELECT count(*) FROM jsonb_each(sums)) THEN
      RAISE EXCEPTION 'Payroll totals must match the employees' USING ERRCODE='check_violation';
    END IF;
  ELSE
    IF (NEW.id,NEW.org_id,NEW.week,NEW.snapshot,NEW.revision,NEW.submitted_by,NEW.submitted_at)
       IS DISTINCT FROM (OLD.id,OLD.org_id,OLD.week,OLD.snapshot,OLD.revision,OLD.submitted_by,OLD.submitted_at) THEN
      RAISE EXCEPTION 'Submitted payroll is locked' USING ERRCODE='check_violation';
    END IF;
    IF OLD.status='submitted' AND NEW.status IN ('approved','returned') THEN
      IF NEW.status='approved' AND actor=OLD.submitted_by THEN
        RAISE EXCEPTION 'A different manager must approve payroll' USING ERRCODE='check_violation';
      END IF;
      IF NEW.reviewed_by IS DISTINCT FROM actor OR NEW.paid_by IS NOT NULL OR NEW.paid_at IS NOT NULL
         OR NEW.reference IS NOT NULL OR (NEW.status='approved' AND NEW.return_reason IS NOT NULL)
         OR (NEW.status='returned' AND coalesce(length(trim(NEW.return_reason)),0) NOT BETWEEN 1 AND 500) THEN
        RAISE EXCEPTION 'Invalid payroll review' USING ERRCODE='check_violation';
      END IF;
      NEW.reviewed_at := clock_timestamp();
    ELSIF OLD.status='approved' AND NEW.status='paid' THEN
      IF NEW.paid_by IS DISTINCT FROM actor OR coalesce(length(trim(NEW.reference)),0) NOT BETWEEN 1 AND 120
         OR (NEW.reviewed_by,NEW.reviewed_at,NEW.return_reason)
           IS DISTINCT FROM (OLD.reviewed_by,OLD.reviewed_at,OLD.return_reason) THEN
        RAISE EXCEPTION 'A payment reference and unchanged approval are required' USING ERRCODE='check_violation';
      END IF;
      NEW.paid_at := clock_timestamp();
    ELSE
      RAISE EXCEPTION 'Invalid payroll transition' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION post_payroll_run() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  INSERT INTO audit_log(org_id,actor_id,actor_name,actor_email,action,target_type,target_id,summary)
    SELECT NEW.org_id,id,name,email,'payroll.'||NEW.status,'payroll_run',NEW.id::text,
           'Payroll '||NEW.status||' for period starting '||NEW.week
    FROM "user" WHERE id=coalesce(NEW.paid_by,NEW.reviewed_by,NEW.submitted_by);
  IF NEW.status='paid' THEN
    INSERT INTO money_entry(org_id,occurred_at,amount_cents,currency,source,ref_type,ref_id,created_by)
      SELECT NEW.org_id,NEW.paid_at,-t.net,t.currency,'payroll','payroll_run',NEW.id,NEW.paid_by
      FROM payroll_amounts(NEW.snapshot) t WHERE t.net>0;
  END IF;
  RETURN NEW;
END;
$$;
