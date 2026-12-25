import { auth, demoEmail } from "@templates/auth"
import { unreadCount } from "@templates/notifications"
import { CalendarProvider } from "@templates/ui/calendar-context"
import { headers } from "next/headers"

import { AskAI } from "@/components/ask-ai"
import { NotificationBell } from "@/components/notification-bell"
import { QuickCreate } from "@/components/quick-create"
import { Shell } from "@/components/shell"
import { access } from "@/lib/ai/settings"
import { centerAccess } from "@/lib/notification-center"
import { quickChoices } from "@/lib/quick-create"

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const {
    desk: { user, orgId, allowed, features },
    owner,
    memberId,
  } = await centerAccess()
  const [orgs, unread, choices, ai] = await Promise.all([
    auth.api.listOrganizations({ headers: await headers() }),
    unreadCount(owner),
    quickChoices(),
    access({ orgId, user, allowed, features }),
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
            {ai && (
              <AskAI
                key={memberId + ai.revision}
                grant={ai}
                orgId={orgId}
                canCreate={choices.includes("task") && ai.modules.includes("tasks")}
              />
            )}
            {choices.length > 0 && (
              <QuickCreate key={`create:${memberId}`} orgId={orgId} choices={choices} />
            )}
            <NotificationBell key={memberId} memberId={memberId} initialUnread={unread} />
          </>
        }
      >
        {children}
      </Shell>
    </CalendarProvider>
  )
}
