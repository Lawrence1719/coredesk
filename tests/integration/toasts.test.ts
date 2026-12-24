import { notifyAction, toast } from "@templates/ui/toast"
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => {
  vi.restoreAllMocks()
})

it("returns the original successful action data and prefers the server message", async () => {
  const success = vi.spyOn(toast, "success")
  const result = { ok: true as const, id: "invoice-42", message: "Invoice sent" }
  expect(await notifyAction(async () => result, "Saved")).toBe(result)
  expect(success).toHaveBeenCalledExactlyOnceWith("Invoice sent")
})

it("distinguishes a partial success from a completed delivery", async () => {
  const warning = vi.spyOn(toast, "warning")
  const success = vi.spyOn(toast, "success")
  const result = { ok: true as const, warning: "Invoice ready, but not emailed" }
  expect(await notifyAction(async () => result, "Invoice sent")).toBe(result)
  expect(warning).toHaveBeenCalledExactlyOnceWith(result.warning)
  expect(success).not.toHaveBeenCalled()
})

it("handles rejected and failed actions once each without announcing success", async () => {
  const failure = vi.spyOn(toast, "error")
  const success = vi.spyOn(toast, "success")
  const offline = new TypeError("Failed to fetch")
  expect(
    await notifyAction(async () => ({ ok: false, error: "The item is in use." }), "Removed"),
  ).toBeNull()
  expect(
    await notifyAction(async () => {
      throw offline
    }, "Removed"),
  ).toBeNull()
  expect(failure.mock.calls).toEqual([["The item is in use."], [offline]])
  expect(success).not.toHaveBeenCalled()
})

it("lets navigation reach the router and keeps routine changes quiet", async () => {
  const failure = vi.spyOn(toast, "error")
  const success = vi.spyOn(toast, "success")
  const redirect = { digest: "NEXT_REDIRECT;replace;/invoices;303;" }
  await expect(
    notifyAction(async () => {
      throw redirect
    }),
  ).rejects.toBe(redirect)
  await notifyAction(async () => ({ ok: true }))
  expect(success).not.toHaveBeenCalled()
  expect(failure).not.toHaveBeenCalled()
})

it("uses the supplied confirmation for actions without a server message", async () => {
  const success = vi.spyOn(toast, "success")
  await notifyAction(async () => ({ ok: true }), "File deleted")
  expect(success).toHaveBeenCalledExactlyOnceWith("File deleted")
})
