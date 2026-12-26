import { auth, demoEmail } from "@templates/auth"
import { unreadCount } from "@templates/notifications"
import { CalendarProvider } from "@templates/ui/calendar-context"
import { headers } from "next/headers"
import { AskAI } from "@/components/ask-ai"
import { MaintenanceGate } from "@/components/maintenance"
import { ManualHelp } from "@/components/manual-help"
import { NotificationBell } from "@/components/notification-bell"
import { QuickCreate } from "@/components/quick-create"
import { Shell } from "@/components/shell"
import { access } from "@/lib/ai/settings"
import { readWindow } from "@/lib/maintenance"
import { centerAccess } from "@/lib/notification-center"
import { quickChoices } from "@/lib/quick-create"

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const {
    desk: { user, orgId, allowed, features },
    owner,
    memberId,
  } = await centerAccess()
  const [orgs, unread, choices, ai, maintenance] = await Promise.all([
    auth.api.listOrganizations({ headers: await headers() }),
    unreadCount(owner),
    quickChoices(),
    access({ orgId, user, allowed, features }),
    readWindow(orgId),
  ])

  return (
    <CalendarProvider timeZone={features.business.timeZone}>
      <Shell
        allowed={allowed}
        memberId={memberId}
        user={{
          name: user.name,
          email: user.email,
          image: user.image,
          demo: user.email === demoEmail,
        }}
        orgs={orgs.map((o) => ({
          id: o.id,
          name: o.name,
          logo: o.logo,
          locked: user.email === demoEmail,
        }))}
        activeOrgId={orgId}
        // Keyed by org so switching orgs resets the count.
        topbarActions={
          <>
            {!maintenance.active && ai && (
              <AskAI
                key={memberId + ai.revision}
                grant={ai}
                orgId={orgId}
                canCreate={choices.includes("task") && ai.modules.includes("tasks")}
              />
            )}
            {!maintenance.active && choices.length > 0 && (
              <QuickCreate key={`create:${memberId}`} orgId={orgId} choices={choices} />
            )}
            <ManualHelp />
            <NotificationBell
              pause={maintenance.active ? maintenance.revision : null}
              key={memberId}
              memberId={memberId}
              initialUnread={unread}
            />
          </>
        }
      >
        {maintenance.until ? (
          <MaintenanceGate
            remaining={maintenance.remaining}
            reason={maintenance.reason}
            until={maintenance.until.toISOString().slice(0, 16).replace("T", " ") + " UTC"}
            owner={allowed.includes("/settings/maintenance")}
          >
            {children}
          </MaintenanceGate>
        ) : (
          children
        )}
      </Shell>
    </CalendarProvider>
  )
}
