-- One active gross payroll per business week. A second manager approves the
-- frozen figures. Only the approved → paid transition writes to Finance.
CREATE TABLE "payroll_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"week" date NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"snapshot" jsonb NOT NULL,
	"revision" text NOT NULL,
	"submitted_by" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"return_reason" text,
	"paid_by" uuid,
	"paid_at" timestamp with time zone,
	"reference" text
);
--> statement-breakpoint
ALTER TABLE "payroll_run" ADD CONSTRAINT "payroll_run_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_active_week" ON "payroll_run" USING btree ("org_id","week") WHERE "payroll_run"."status" <> 'returned';--> statement-breakpoint
CREATE INDEX "payroll_history" ON "payroll_run" USING btree ("org_id","week","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "money_entry_payroll_currency" ON "money_entry" USING btree ("org_id","ref_id","currency") WHERE "money_entry"."source"='payroll';
--> statement-breakpoint
CREATE TRIGGER payroll_enabled BEFORE INSERT OR UPDATE OR DELETE ON payroll_run
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('hr');
--> statement-breakpoint
CREATE FUNCTION guard_payroll_run() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
  actor uuid := nullif(current_setting('app.payroll_actor',true),'')::uuid;
  roles text[];
  sums jsonb;
BEGIN
  IF TG_OP='DELETE' THEN
    IF NOT EXISTS (SELECT FROM organization WHERE id=OLD.org_id) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Payroll history cannot be deleted' USING ERRCODE='check_violation';
  END IF;
  SELECT regexp_split_to_array(role,'\s*,\s*') INTO roles FROM member
    WHERE organization_id=NEW.org_id AND user_id=actor FOR SHARE;
  IF roles IS NULL OR NOT (roles && ARRAY['owner','admin'] OR EXISTS (
    SELECT FROM organization_role WHERE organization_id=NEW.org_id AND role=ANY(roles)
      AND permission::jsonb->'hr' @> '["manage"]'::jsonb FOR SHARE
  )) THEN
    RAISE EXCEPTION 'Payroll requires HR management access' USING ERRCODE='check_violation';
  END IF;

  IF TG_OP='INSERT' THEN
    IF NEW.status <> 'submitted' OR NEW.submitted_by IS DISTINCT FROM actor
       OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.return_reason IS NOT NULL
       OR NEW.paid_by IS NOT NULL OR NEW.paid_at IS NOT NULL OR NEW.reference IS NOT NULL THEN
      RAISE EXCEPTION 'Submit payroll before review' USING ERRCODE='check_violation';
    END IF;
    NEW.submitted_at := clock_timestamp();
    IF extract(isodow from NEW.week) <> 1
       OR NEW.week + 7 > (now() AT TIME ZONE coalesce((SELECT time_zone FROM hr_settings WHERE org_id=NEW.org_id),'UTC'))::date
       OR NEW.snapshot->>'week' IS DISTINCT FROM NEW.week::text
       OR NEW.snapshot->>'blocked' IS DISTINCT FROM '0'
       OR jsonb_typeof(NEW.snapshot->'people') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Payroll requires a completed week without unresolved items' USING ERRCODE='check_violation';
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
CREATE TRIGGER payroll_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_run();
--> statement-breakpoint
-- Public audit summaries never include employee names, wages, reasons or references.
CREATE FUNCTION post_payroll_run() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  INSERT INTO audit_log(org_id,actor_id,actor_name,actor_email,action,target_type,target_id,summary)
    SELECT NEW.org_id,id,name,email,'payroll.'||NEW.status,'payroll_run',NEW.id::text,
           'Payroll '||NEW.status||' for week starting '||NEW.week
    FROM "user" WHERE id=coalesce(NEW.paid_by,NEW.reviewed_by,NEW.submitted_by);
  IF NEW.status='paid' THEN
    INSERT INTO money_entry(org_id,occurred_at,amount_cents,currency,source,ref_type,ref_id,created_by)
      SELECT NEW.org_id,NEW.paid_at,-(t->>'cents')::bigint,t->>'currency','payroll','payroll_run',NEW.id,NEW.paid_by
      FROM jsonb_array_elements(NEW.snapshot->'totals') t WHERE (t->>'cents')::bigint>0;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER payroll_post AFTER INSERT OR UPDATE ON payroll_run
  FOR EACH ROW EXECUTE FUNCTION post_payroll_run();
--> statement-breakpoint
CREATE FUNCTION guard_payroll_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF pg_trigger_depth()<>2 OR NEW.source<>'payroll' OR NEW.ref_type<>'payroll_run'
     OR NOT EXISTS (SELECT FROM payroll_run WHERE id=NEW.ref_id AND org_id=NEW.org_id AND status='paid') THEN
    RAISE EXCEPTION 'Record payments through approved payroll' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER payroll_entry BEFORE INSERT ON money_entry FOR EACH ROW
  WHEN (NEW.source='payroll' OR NEW.ref_type='payroll_run') EXECUTE FUNCTION guard_payroll_entry();
