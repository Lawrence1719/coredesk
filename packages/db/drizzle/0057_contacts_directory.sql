CREATE TABLE "contact_link" (
	"org_id" uuid NOT NULL,
	"source_id" uuid PRIMARY KEY NOT NULL,
	"primary_id" uuid NOT NULL,
	"linked_by" uuid NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contact_link_distinct" CHECK ("contact_link"."source_id"<>"contact_link"."primary_id")
);
--> statement-breakpoint
ALTER TABLE "customer_contact" ADD COLUMN "salutation" text;--> statement-breakpoint
ALTER TABLE "contact_link" ADD CONSTRAINT "contact_link_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_link" ADD CONSTRAINT "contact_link_source" FOREIGN KEY ("source_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_link" ADD CONSTRAINT "contact_link_primary" FOREIGN KEY ("primary_id","org_id") REFERENCES "public"."customer"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contact_link_primary_idx" ON "contact_link" USING btree ("org_id","primary_id");
--> statement-breakpoint
CREATE FUNCTION guard_contact_link() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
   RAISE EXCEPTION 'Directory links are immutable' USING ERRCODE='check_violation';
 END IF;
 IF NOT EXISTS(SELECT FROM member WHERE organization_id=NEW.org_id AND user_id=NEW.linked_by
   AND 'owner'=ANY(string_to_array(replace(role,' ',''),',')) FOR SHARE) THEN
   RAISE EXCEPTION 'Only a business owner can merge contacts' USING ERRCODE='check_violation';
 END IF;
 -- Acquire both locks in stable order before checking the graph.
 PERFORM id FROM customer WHERE org_id=NEW.org_id AND id IN (NEW.primary_id,NEW.source_id) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT FROM contact_link WHERE org_id=NEW.org_id
   AND (primary_id=NEW.source_id OR source_id=NEW.primary_id)) THEN
   RAISE EXCEPTION 'Directory links cannot form a chain' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_contact_link BEFORE INSERT OR UPDATE ON contact_link
FOR EACH ROW EXECUTE FUNCTION guard_contact_link();
