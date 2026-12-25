import { approverOptions, listRules } from "@templates/approvals"
import { requirePermission } from "@templates/auth/guards"
import { getFeatures } from "@templates/features"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { RuleForm, RuleList } from "@/components/approvals"

export const metadata: Metadata = { title: "Approval rules" }

export default async function ApprovalRulesPage() {
  const { orgId } = await requirePermission({ approval: ["manage"] }).catch(() =>
    redirect("/approvals"),
  )
  const [rules, options, features] = await Promise.all([
    listRules(orgId),
    approverOptions(orgId),
    getFeatures(orgId),
  ])
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title="Approval rules"
        description="When something needs a sign-off, and who gives it. The most specific matching rule wins: department, then category, then the highest amount."
      />
      {!features.approvals.enabled && (
        <Card className="border-warning/40 bg-warning/10 text-sm">
          Approvals are switched off, so these rules aren&apos;t used.{" "}
          <Link href="/settings/features" className="underline underline-offset-2">
            Turn them on
          </Link>
          .
        </Card>
      )}
      <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
        <h2 className="font-semibold">Rules</h2>
        <RuleList rules={rules} options={options} />
      </Card>
      {options.docTypes.length > 0 && (
        <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
          <div>
            <h2 className="font-semibold">New rule</h2>
            <p className="text-sm text-muted-foreground">
              One step for a simple sign-off; several for levels (say, the department head, then an
              owner).{" "}
              {features.approvals.allowSelfApproval
                ? "Self-approval is enabled."
                : "Nobody approves their own request."}
            </p>
          </div>
          <RuleForm options={options} />
        </Card>
      )}
    </div>
  )
}
