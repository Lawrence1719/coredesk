CREATE TABLE "ai_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"updated_by" uuid NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"provider" text DEFAULT '' NOT NULL,
	"roles" text[] DEFAULT '{}' NOT NULL,
	"modules" text[] DEFAULT '{}' NOT NULL,
	"request_limit" integer DEFAULT 100 NOT NULL,
	"budget_cents" integer DEFAULT 500 NOT NULL,
	"schedule" text DEFAULT 'off' NOT NULL,
	CONSTRAINT "ai_limits" CHECK ("ai_settings"."request_limit" between 1 and 100000 and "ai_settings"."budget_cents" between 1 and 1000000),
	CONSTRAINT "ai_schedule" CHECK ("ai_settings"."schedule" in ('off','daily','stock') and ("ai_settings"."schedule"='off' or "ai_settings"."enabled") and ("ai_settings"."schedule"<>'stock' or "ai_settings"."modules" @> array['inventory'])),
	CONSTRAINT "ai_grants" CHECK (not "ai_settings"."enabled" or (length("ai_settings"."provider")>0 and cardinality("ai_settings"."modules")>0 and "ai_settings"."roles" @> array['owner'] and not "ai_settings"."roles" @> array['demo-visitor']))
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"revision" uuid NOT NULL,
	"provider" text NOT NULL,
	"modules" text[] NOT NULL,
	"mode" text NOT NULL,
	"cents" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"scheduled_day" date,
	"status" text DEFAULT 'pending' NOT NULL,
	"tokens" integer,
	"brief" text,
	CONSTRAINT "ai_one_brief" UNIQUE("org_id","scheduled_day"),
	CONSTRAINT "ai_attempt" CHECK ("ai_usage"."cents">0 and cardinality("ai_usage"."modules")>0 and "ai_usage"."mode" in ('ask','insights','draft','brief') and "ai_usage"."status" in ('pending','done','failed') and ("ai_usage"."tokens" is null or "ai_usage"."tokens">=0) and ("ai_usage"."brief" is null or ("ai_usage"."mode"='brief' and "ai_usage"."status"='done' and length("ai_usage"."brief")<=6000)))
);
--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_month" ON "ai_usage" USING btree ("org_id","at");
--> statement-breakpoint
CREATE FUNCTION guard_ai_settings() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF (TG_OP='UPDATE' AND NEW.org_id<>OLD.org_id) OR NOT EXISTS(
    SELECT FROM member WHERE organization_id=NEW.org_id AND user_id=NEW.updated_by
      AND 'owner'=ANY(string_to_array(replace(role,' ',''),',')) FOR SHARE
  ) THEN RAISE EXCEPTION 'AI settings require this business owner' USING ERRCODE='check_violation'; END IF;
  NEW.revision := gen_random_uuid();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_ai_settings BEFORE INSERT OR UPDATE ON ai_settings FOR EACH ROW EXECUTE FUNCTION guard_ai_settings();
--> statement-breakpoint
CREATE FUNCTION guard_ai_usage() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
  grant_row ai_settings%ROWTYPE;
  attempts bigint;
  spent bigint;
BEGIN
  IF TG_OP='DELETE' THEN
    IF EXISTS(SELECT FROM organization WHERE id=OLD.org_id) THEN
      RAISE EXCEPTION 'AI reservations are immutable' USING ERRCODE='check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status<>'pending' OR NEW.status='pending' OR
      (NEW.id,NEW.org_id,NEW.actor_id,NEW.revision,NEW.provider,NEW.modules,NEW.mode,NEW.cents,NEW.at,NEW.scheduled_day)
      IS DISTINCT FROM
      (OLD.id,OLD.org_id,OLD.actor_id,OLD.revision,OLD.provider,OLD.modules,OLD.mode,OLD.cents,OLD.at,OLD.scheduled_day)
    THEN RAISE EXCEPTION 'AI reservations are immutable' USING ERRCODE='check_violation'; END IF;
    RETURN NEW;
  END IF;
  -- Serialize admission, never hold the lock during provider I/O.
  SELECT * INTO grant_row FROM ai_settings WHERE org_id=NEW.org_id FOR UPDATE;
  IF NOT FOUND OR NOT grant_row.enabled OR NEW.status<>'pending'
    OR grant_row.revision<>NEW.revision OR grant_row.provider<>NEW.provider
    OR NOT (NEW.modules <@ grant_row.modules)
    OR (NEW.mode='brief' AND (grant_row.updated_by<>NEW.actor_id OR grant_row.schedule='off'))
    OR NOT EXISTS(
      SELECT FROM member m JOIN "user" u ON m.user_id=u.id
      WHERE m.organization_id=NEW.org_id AND m.user_id=NEW.actor_id AND u.email<>'demo@coredesk.example'
        AND string_to_array(replace(m.role,' ',''),',') &&
          CASE WHEN NEW.mode='brief' THEN array['owner'] ELSE grant_row.roles END
      FOR SHARE OF m
    )
  THEN RAISE EXCEPTION 'AI grant unavailable' USING ERRCODE='check_violation'; END IF;
  NEW.at := clock_timestamp();
  NEW.scheduled_day := CASE WHEN NEW.mode='brief' THEN (NEW.at AT TIME ZONE 'UTC')::date END;
  SELECT count(*),coalesce(sum(cents),0) INTO attempts,spent FROM ai_usage
    WHERE org_id=NEW.org_id AND at>=date_trunc('month',NEW.at,'UTC');
  IF attempts>=grant_row.request_limit OR spent+NEW.cents>grant_row.budget_cents THEN
    RAISE EXCEPTION 'AI monthly limit reached' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_ai_usage BEFORE INSERT OR UPDATE OR DELETE ON ai_usage FOR EACH ROW EXECUTE FUNCTION guard_ai_usage();
