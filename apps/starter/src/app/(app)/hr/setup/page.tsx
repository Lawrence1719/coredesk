import { requirePermission } from "@templates/auth/guards"
import {
  getHrSettings,
  listDepartments,
  listEmployees,
  listHolidays,
  listLeaveTypes,
} from "@templates/hr"
import { addDays, today } from "@templates/hr/definitions"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { DepartmentEditor, HolidayEditor, HrSettingsForm, LeaveTypeEditor } from "@/components/hr"

export const metadata: Metadata = { title: "HR setup" }

export default async function HrSetupPage() {
  const ctx = await requirePermission({ hr: ["manage"] }).catch(() => redirect("/hr"))
  const settings = await getHrSettings(ctx)
  const t = today(settings.timeZone)
  const [departments, staff, types, holidays] = await Promise.all([
    listDepartments(ctx),
    listEmployees(ctx, { status: "active" }),
    listLeaveTypes(ctx, { includeArchived: true }),
    listHolidays(ctx, { from: addDays(t, -30), to: addDays(t, 400) }),
  ])
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title="HR setup"
        description="Work week, leave rules, departments and holidays."
      />
      <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
        <h2 className="font-semibold">Work week</h2>
        <HrSettingsForm
          initial={{
            timeZone: settings.timeZone,
            workDays: settings.workDays,
            leaveYearStartMonth: settings.leaveYearStartMonth,
            weeklyHours: settings.weeklyHours,
          }}
        />
      </Card>
      <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
        <div>
          <h2 className="font-semibold">Kinds of leave</h2>
          <p className="text-sm text-muted-foreground">
            Days a year per person. Leave blank for leave with no limit.
          </p>
        </div>
        <LeaveTypeEditor types={types} />
      </Card>
      <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
        <div>
          <h2 className="font-semibold">Holidays</h2>
          <p className="text-sm text-muted-foreground">These days never count as leave.</p>
        </div>
        <HolidayEditor holidays={holidays} />
      </Card>
      <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
        <div>
          <h2 className="font-semibold">Departments</h2>
          <p className="text-sm text-muted-foreground">
            The head approves the department&apos;s requests when an approval rule asks for the
            department head.
          </p>
        </div>
        <DepartmentEditor
          departments={departments}
          people={staff.rows.map((e) => ({ id: e.id, name: e.name }))}
        />
      </Card>
    </div>
  )
}
