import { getPreferences } from "@templates/notifications"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { ReminderControl } from "@/components/notification-actions"
import { PreferenceRow } from "@/components/notification-preferences"
import { centerAccess, reminderSettings } from "@/lib/notification-center"

export const metadata: Metadata = { title: "Notification settings" }

export default async function NotificationSettingsPage() {
  const { desk } = await centerAccess()
  const [{ memberId, settings, types }, all] = await Promise.all([
    reminderSettings(),
    getPreferences(desk.user.id),
  ])
  const prefs = all.filter((p) => types.includes(p.type))
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6">
      <PageHeader
        title="Notification settings"
        actions={
          <Link
            href="/notifications"
            className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-300"
          >
            Back to Notification Center
          </Link>
        }
      />
      {settings.length > 0 && (
        <section className="grid grid-cols-1 gap-3">
          <div>
            <h2 className="font-semibold">Reminders for this business</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Show reminders in Desk or pause them until midnight on the selected day (
              {desk.features.business.timeZone}). No reminder emails are sent.
            </p>
          </div>
          <ul className="divide-y rounded-xl border">
            {settings.map((s) => (
              <li
                key={s.kind}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div className="min-w-36 flex-1">
                  <p className="font-medium">{s.label}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {s.kind === "overdue"
                      ? "Open tasks assigned to you past their due date."
                      : s.kind === "reviews"
                        ? "Requests waiting for your decision."
                        : "Unread low stock, till variance or cancellation alerts."}
                  </p>
                </div>
                <ReminderControl memberId={memberId} {...s} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div>
        <h2 className="font-semibold">Delivery channels</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          These choices apply across your account. Only updates available here are shown.
        </p>
      </div>
      <Card className="p-0">
        <div className="grid grid-cols-[minmax(0,1fr)_4rem_4rem] items-center gap-x-2 border-b px-5 py-2.5 text-xs font-medium text-muted-foreground">
          <span>Notify me when…</span>
          <span className="text-center">In app</span>
          <span className="text-center">Email</span>
        </div>
        <ul className="divide-y">
          {prefs.map((p) => (
            <PreferenceRow key={p.type} pref={p} />
          ))}
        </ul>
      </Card>
    </div>
  )
}
