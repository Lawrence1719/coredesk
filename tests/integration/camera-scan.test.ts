import { expect, it } from "vitest"
import { createDecoder } from "@/lib/camera-decoder"
import { productionPath, scanValue } from "@/lib/scan-code"

it("keeps card credentials out of product searches and only accepts card codes for check-in", () => {
  const token = "23456789ABCDEFGHJKLMNPQR"
  expect(scanValue("member", "23456789-abcdefgh jklmnpqr")).toBe(token)
  expect(scanValue("product", token)).toBeNull()
  expect(scanValue("barcode", token)).toBeNull()
  expect(scanValue("barcode", "A/1")).toBeNull()
  expect(scanValue("product", "A/1")).toBe("A/1")
  expect(scanValue("member", "Jane")).toBeNull()
  expect(scanValue("member", "https://example.test/m/" + token)).toBeNull()
  expect(scanValue("product", " 000123 ")).toBe("000123")
  for (const value of ["", "x".repeat(65), "a\nb", "javascript:alert(1)", "https://example.test"]) {
    expect(scanValue("product", value)).toBeNull()
  }
})

it("builds internal production links only from a typed UUID", () => {
  const id = "01234567-89ab-4cde-8abc-0123456789ab"
  expect(productionPath("CD:WO:" + id)).toBe("/production/work-orders/" + id)
  expect(productionPath("CD:JC:" + id)).toBe("/production/job-cards?card=" + id)
  expect(scanValue("product", "CD:WO:" + id)).toBeNull()
  for (const value of [
    id,
    "CD:JC:123",
    "CD:WO:" + id + "/edit",
    "https://example.test",
    "CD:JC:" + id + "?next=/",
  ]) {
    expect(productionPath(value)).toBeNull()
    expect(scanValue("production", value)).toBeNull()
  }
})

it("decodes an EAN-13 camera frame only in product mode", () => {
  // 4006381333931, four pixels per module with quiet zones on either side.
  const bars =
    "10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101"
  const width = 480,
    height = 160
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const image = { width, height, data } as ImageData
  const decode = createDecoder(true)
  expect(decode(image)).toBeNull()
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < bars.length; i++) {
      if (bars[i] !== "1") continue
      const start = 4 * (y * width + 50 + i * 4)
      data.fill(0, start, start + 16)
    }
  }
  expect(decode(image)).toBe("4006381333931")
  expect(createDecoder(false)(image)).toBeNull()
})
