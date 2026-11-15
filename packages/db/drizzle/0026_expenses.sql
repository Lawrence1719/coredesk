CREATE TABLE "expense" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"spent_on" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"paid_via" text NOT NULL,
	"department_id" uuid,
	"status" text DEFAULT 'submitted' NOT NULL,
	"submitted_by" uuid,
	"posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_id_org_uq" UNIQUE("id","org_id")
);
--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_submitted_by_user_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_department_fk" FOREIGN KEY ("department_id","org_id") REFERENCES "public"."hr_department"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_org_idx" ON "expense" USING btree ("org_id","spent_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "expense_status_idx" ON "expense" USING btree ("org_id","status");--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_values_check"
  CHECK (
    amount_cents > 0
    AND char_length(currency) = 3
    AND char_length(category) BETWEEN 1 AND 60
    AND char_length(description) BETWEEN 1 AND 500
    AND status IN ('submitted', 'approved', 'rejected', 'cancelled')
    AND paid_via IN ('cash', 'card', 'bank', 'other')
    AND (status = 'approved') = (posted_at IS NOT NULL)
  );
