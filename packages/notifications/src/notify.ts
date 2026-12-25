import "server-only"

import { createHash } from "node:crypto"
import { db } from "@templates/db"
import { member, notification, user } from "@templates/db/schema"
import { and, eq, inArray, sql } from "drizzle-orm"

import { appUrl, renderEmail, sendEmail } from "./email"
import { channelsFor } from "./preferences"
import type { NotificationType } from "./types"

export type NotifyInput = {
  orgId: string
  /** Durable delivery: deduplicate by event and recipient, report failure to the worker. */
  eventId?: string
  /** Recipient user IDs. Users who aren't members of `orgId` are skipped. */
  to: string[]
  type: NotificationType
  title: string
  body?: string
  /** Internal path, e.g. "/settings/organization". */
  link?: string
  /**
   * Send even to non-members (e.g. the person who was just removed).
   * Only email is sent to them; they can't see in-app notifications.
   */
  allowNonMembers?: boolean
}

/** Stable UUIDv8 so a retry preserves the original inbox row and its read state. */
function inboxId(input: NotifyInput, userId: string) {
  if (!input.eventId) return undefined
  const key = [input.orgId, input.type, input.eventId, userId].join(":")
  const hex = createHash("sha256").update(key).digest("hex")
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "8" + hex.slice(13, 16),
    "8" + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-")
}

/**
 * Notifies users in-app and/or by email according to their preferences.
 * Best effort for direct calls. Event workers receive errors so their delivery can retry.
 * Returns what was delivered, for logging and tests.
 */
export async function notify(input: NotifyInput) {
  const sent = { inApp: 0, email: 0 }
  try {
    const ids = [...new Set(input.to)]
    if (!ids.length) return sent

    // Legacy low-stock and drawer notices carry business-wide information.
    // Recheck access at delivery, before either channel sees the message.
    const retail = input.type === "stock.low" || input.type === "pos.cash_variance"
    const members = new Set(
      (
        await db
          .select({ userId: member.userId })
          .from(member)
          .where(
            and(
              eq(member.organizationId, input.orgId),
              inArray(member.userId, ids),
              retail
                ? and(
                    inArray(member.role, ["owner", "admin"]),
                    sql`not retail_scoped(${member.organizationId},${member.userId})`,
                  )
                : undefined,
            ),
          )
      ).map((m) => m.userId),
    )
    const recipients = input.allowNonMembers && !retail ? ids : ids.filter((id) => members.has(id))
    if (!recipients.length) return sent

    const [channels, users] = await Promise.all([
      channelsFor(recipients, input.type),
      db.select({ id: user.id, email: user.email }).from(user).where(inArray(user.id, recipients)),
    ])
    const link =
      input.link?.startsWith("/") && !input.link.startsWith("//") ? input.link : undefined

    const inAppRows = recipients
      .filter((id) => channels.get(id)?.inApp && members.has(id))
      .map((userId) => ({
        id: inboxId(input, userId),
        orgId: input.orgId,
        userId,
        type: input.type,
        title: input.title,
        body: input.body,
        link,
      }))
    if (inAppRows.length) {
      const inserted = await db
        .insert(notification)
        .values(inAppRows)
        .onConflictDoNothing({ target: notification.id })
        .returning({ id: notification.id })
      sent.inApp = inserted.length
    }

    const emailTo = users.filter((u) => channels.get(u.id)?.email)
    const results = await Promise.allSettled(
      emailTo.map((u) =>
        sendEmail(
          {
            to: u.email,
            ...renderEmail({
              subject: input.title,
              heading: input.title,
              paragraphs: input.body ? [input.body] : [],
              action: link && members.has(u.id) ? { label: "Open", url: appUrl(link) } : undefined,
              footer: "Change which emails you get in Settings → Notifications.",
            }),
          },
          input.eventId ? [input.type, input.eventId, u.id].join("/") : undefined,
        ),
      ),
    )
    sent.email = results.filter((r) => r.status === "fulfilled").length
    for (const r of results)
      if (r.status === "rejected") console.error("[notify] email failed", r.reason)
    if (input.eventId && sent.email !== emailTo.length)
      throw new Error("Notification email delivery failed")
  } catch (error) {
    if (input.eventId) throw error
    console.error("[notify] failed", input.type, error)
  }
  return sent
}

/** User IDs of members holding any of these roles. */
export async function membersWithRole(orgId: string, roles: string[]) {
  const rows = await db
    .select({ userId: member.userId })
    .from(member)
    .where(and(eq(member.organizationId, orgId), inArray(member.role, roles)))
  return rows.map((r) => r.userId)
}
