import { friendlyError, GENERIC_ERROR, OFFLINE_ERROR } from "@templates/ui/errors"
import { describe, expect, it } from "vitest"

const pg = (code: string, message = "database said no") =>
  Object.assign(new Error(message), { code })

describe("friendlyError", () => {
  it("keeps messages written for people", () => {
    expect(friendlyError(new Error("This invoice is already paid."))).toBe(
      "This invoice is already paid.",
    )
    expect(friendlyError("Pick a customer first.")).toBe("Pick a customer first.")
  })

  it("explains dropped connections", () => {
    expect(friendlyError("Failed to fetch")).toBe(OFFLINE_ERROR)
    expect(friendlyError(new TypeError("Failed to fetch"))).toBe(OFFLINE_ERROR)
    expect(friendlyError(new TypeError("NetworkError when attempting to fetch resource."))).toBe(
      OFFLINE_ERROR,
    )
  })

  it("translates database errors, including wrapped ones", () => {
    expect(
      friendlyError(pg("23505", 'duplicate key value violates unique constraint "x"')),
    ).toMatch(/already exists/)
    expect(friendlyError(pg("23503"))).toMatch(/still used/)
    expect(friendlyError(new Error("query failed", { cause: { code: "40001" } }))).toMatch(
      /same moment/,
    )
  })

  it("hides technical details and server crashes", () => {
    expect(friendlyError(new Error("Cannot read properties of undefined (reading 'id')"))).toBe(
      GENERIC_ERROR,
    )
    expect(friendlyError(new Error('relation "foo" does not exist'))).toBe(GENERIC_ERROR)
    expect(
      friendlyError(
        Object.assign(new Error("An error occurred in the Server Components render."), {
          digest: "123",
        }),
      ),
    ).toBe(GENERIC_ERROR)
    expect(friendlyError("   ")).toBe(GENERIC_ERROR)
    expect(friendlyError({ message: "", code: "constructor" })).toBe(GENERIC_ERROR)
    expect(friendlyError(null)).toBe(GENERIC_ERROR)
    expect(friendlyError(42)).toBe(GENERIC_ERROR)
    expect(friendlyError("x".repeat(400))).toBe(GENERIC_ERROR)
  })
})
