"use server"

import { requireOrg } from "@templates/auth/guards"
import { setPreference, unreadCount } from "@templates/notifications"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { readWindow } from "@/lib/maintenance"
import { centerAccess, loadPreview, markCenterRead, saveReminder } from "@/lib/notification-center"

export async function getInbox() {
  return loadPreview()
}

export async function getUnreadCount() {
  const { desk, owner, memberId } = await centerAccess()
  const [unread, state] = await Promise.all([unreadCount(owner), readWindow(desk.orgId)])
  return { memberId, unread, pause: state.active ? state.revision : null }
}

const idsSchema = z.union([z.literal("all"), z.array(z.uuid()).max(100)])

export async function markNotificationsRead(memberId: string, ids: string[] | "all") {
  await markCenterRead(memberId, idsSchema.parse(ids))
  revalidatePath("/notifications")
}

export async function changeReminder(memberId: string, kind: string, choice: string) {
  await saveReminder(memberId, kind, choice)
  revalidatePath("/notifications")
  revalidatePath("/settings/notifications")
}

const prefSchema = z.object({ type: z.string().max(100), inApp: z.boolean(), email: z.boolean() })

export async function saveNotificationPreference(input: z.infer<typeof prefSchema>) {
  const { user } = await requireOrg()
  const { type, inApp, email } = prefSchema.parse(input)
  await setPreference(user.id, type, { inApp, email })
}
