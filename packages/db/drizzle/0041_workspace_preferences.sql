CREATE TABLE "workspace_preference" (
	"member_id" uuid NOT NULL,
	"workspace" text NOT NULL,
	"layout" jsonb NOT NULL,
	CONSTRAINT "workspace_preference_member_id_workspace_pk" PRIMARY KEY("member_id","workspace"),
	CONSTRAINT "workspace_key" CHECK ("workspace_preference"."workspace" ~ '^[a-z][a-z0-9_-]{0,47}$'),
	CONSTRAINT "workspace_layout_size" CHECK (jsonb_typeof("workspace_preference"."layout")='object' and octet_length("workspace_preference"."layout"::text)<=4096)
);
--> statement-breakpoint
ALTER TABLE "workspace_preference" ADD CONSTRAINT "workspace_preference_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;