-- D1–D5: outbound connections are opt-in, immutable and organization-scoped.
-- Queue references only, never credentials or copies of payloads.
CREATE TABLE "connected_app" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"scopes" text[] NOT NULL,
	"target" text,
	"key_hash" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "connected_app_name" CHECK (length(trim("connected_app"."name")) between 1 and 80),
	CONSTRAINT "connected_app_scope" CHECK (cardinality("connected_app"."scopes") between 1 and 40 and array_position("connected_app"."scopes",null) is null),
	CONSTRAINT "connected_app_kind" CHECK ((("connected_app"."kind" in ('api','store') and "connected_app"."key_hash" is not null and "connected_app"."key_hash" ~ '^[0-9a-f]{64}$' and "connected_app"."target" is null) or ("connected_app"."kind" in ('webhook','email','slack','calendar','contacts','stripe') and "connected_app"."key_hash" is null and "connected_app"."target" is not null)) and (("connected_app"."kind"='store')=("connected_app"."scopes"=array['orders.draft'])))
);
--> statement-breakpoint
CREATE TABLE "integration_delivery" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"app_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone DEFAULT now(),
	"handled_at" timestamp with time zone,
	"result" text,
	CONSTRAINT "integration_delivery_once" UNIQUE("app_id","event_id"),
	CONSTRAINT "integration_delivery_state" CHECK ("integration_delivery"."status" in ('pending','running','failed','done') and "integration_delivery"."attempts">=0)
);
--> statement-breakpoint
CREATE TABLE "integration_export" (
	"app_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_export_once" UNIQUE("app_id","record_id"),
	CONSTRAINT "integration_export_state" CHECK ("integration_export"."state" in ('pending','sent','uncertain'))
);
--> statement-breakpoint
CREATE TABLE "integration_order" (
	"app_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"order_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_order_once" UNIQUE("app_id","external_id"),
	CONSTRAINT "integration_order_source" UNIQUE("order_id")
);
--> statement-breakpoint
ALTER TABLE "connected_app" ADD CONSTRAINT "connected_app_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connected_app" ADD CONSTRAINT "connected_app_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_delivery" ADD CONSTRAINT "integration_delivery_app_id_connected_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."connected_app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_delivery" ADD CONSTRAINT "integration_delivery_event_id_business_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."business_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_export" ADD CONSTRAINT "integration_export_app_id_connected_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."connected_app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_order" ADD CONSTRAINT "integration_order_app_id_connected_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."connected_app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connected_app_active_name" ON "connected_app" USING btree ("org_id",lower("name")) WHERE "connected_app"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "connected_app_key" ON "connected_app" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "integration_delivery_cursor" ON "integration_delivery" USING btree ("app_id","id");--> statement-breakpoint
CREATE INDEX "integration_delivery_due" ON "integration_delivery" USING btree ("next_at") WHERE "integration_delivery"."next_at" is not null;
--> statement-breakpoint
CREATE FUNCTION integration_app_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM 1 FROM member WHERE organization_id=NEW.org_id AND user_id=NEW.created_by
      AND 'owner'=ANY(string_to_array(replace(role,' ',''),',')) FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Connection creator must be a business owner' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'A revoked connection cannot be reopened' USING ERRCODE='check_violation';
  END IF;
  IF (NEW.id, NEW.org_id, NEW.name, NEW.kind, NEW.scopes, NEW.target, NEW.key_hash, NEW.created_at)
    IS DISTINCT FROM (OLD.id, OLD.org_id, OLD.name, OLD.kind, OLD.scopes, OLD.target, OLD.key_hash, OLD.created_at)
    OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'Connection identity and grants are immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER integration_app_guard BEFORE INSERT OR UPDATE ON connected_app
FOR EACH ROW EXECUTE FUNCTION integration_app_guard();
--> statement-breakpoint
CREATE FUNCTION integration_link_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Integration links are immutable' USING ERRCODE='check_violation';
  END IF;
  IF TG_TABLE_NAME = 'integration_delivery' THEN
    PERFORM 1 FROM connected_app a JOIN business_event e ON e.org_id=a.org_id
    WHERE a.id=NEW.app_id AND e.id=NEW.event_id AND e.type=ANY(a.scopes)
      AND a.kind in ('webhook','email','slack','api') AND a.revoked_at IS NULL FOR SHARE OF a;
  ELSIF TG_TABLE_NAME = 'integration_export' THEN
    PERFORM 1 FROM connected_app a WHERE a.id=NEW.app_id AND a.revoked_at IS NULL AND (
      (a.kind='calendar' AND EXISTS(SELECT 1 FROM booking b WHERE b.id=NEW.record_id AND b.org_id=a.org_id AND b.status='confirmed'))
      OR (a.kind='contacts' AND EXISTS(SELECT 1 FROM customer c WHERE c.id=NEW.record_id AND c.org_id=a.org_id AND c.is_customer))
    ) FOR SHARE OF a;
  ELSE
    PERFORM 1 FROM connected_app a JOIN sales_order o ON o.org_id=a.org_id
    WHERE a.id=NEW.app_id AND o.id=NEW.order_id AND a.kind='store' AND o.status='draft'
      AND a.revoked_at IS NULL AND o.created_by=a.created_by FOR SHARE OF a;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Record outside this active connection' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER integration_delivery_guard BEFORE INSERT OR UPDATE OF id,app_id,event_id ON integration_delivery
FOR EACH ROW EXECUTE FUNCTION integration_link_guard();
--> statement-breakpoint
CREATE TRIGGER integration_export_guard BEFORE INSERT OR UPDATE OF app_id,record_id ON integration_export
FOR EACH ROW EXECUTE FUNCTION integration_link_guard();
--> statement-breakpoint
CREATE TRIGGER integration_order_guard BEFORE INSERT OR UPDATE ON integration_order
FOR EACH ROW EXECUTE FUNCTION integration_link_guard();
--> statement-breakpoint
-- Serialize sequence allocation per app so a reader never skips a slower, earlier commit.
CREATE FUNCTION integration_queue() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE app record;
BEGIN
  FOR app IN SELECT id,kind FROM connected_app WHERE org_id=NEW.org_id AND revoked_at IS NULL
    AND kind in ('webhook','email','slack','api') AND NEW.type=ANY(scopes) ORDER BY id FOR NO KEY UPDATE
  LOOP
    INSERT INTO integration_delivery(app_id,event_id,next_at)
    VALUES(app.id,NEW.id,CASE WHEN app.kind='api' THEN NULL ELSE now() END);
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER integration_queue AFTER INSERT ON business_event FOR EACH ROW EXECUTE FUNCTION integration_queue();
