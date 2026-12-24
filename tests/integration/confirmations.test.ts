import { confirmForm } from "@templates/ui/confirm"
import { afterEach, expect, it, vi } from "vitest"

// Exercise the same decision gate as the mounted dialog, using its no-host fallback.
const options = { title: "Send payment?", description: "PHP 350" }
function makeForm() {
  return { isConnected: true, matches: () => false } as unknown as HTMLFormElement
}
afterEach(() => {
  vi.unstubAllGlobals()
})

it("returns false for cancellation and allows an explicit retry", async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal("window", { confirm })
  const form = makeForm()
  expect(await confirmForm(form, options)).toBe(false)
  expect(confirm).toHaveBeenCalledWith("Send payment?\n\nPHP 350")
  expect(await confirmForm(form, options)).toBe(true)
})

it("blocks a second submit while a confirmation is open, without blocking other forms", async () => {
  const confirm = vi.fn(() => true)
  vi.stubGlobal("window", { confirm })
  const form = makeForm()
  expect(
    await Promise.all([
      confirmForm(form, options),
      confirmForm(form, options),
      confirmForm(makeForm(), options),
    ]),
  ).toEqual([true, false, true])
  expect(confirm).toHaveBeenCalledTimes(2)
})

it("does not authorize an action after the source has gone away", async () => {
  const form = makeForm()
  const confirm = vi.fn(() => true)
  vi.stubGlobal("window", { confirm })
  const decision = confirmForm(form, options)
  Object.defineProperty(form, "isConnected", { value: false })
  expect(await decision).toBe(false)
  expect(await confirmForm(form, options)).toBe(false)
  expect(confirm).toHaveBeenCalledTimes(1)
})
