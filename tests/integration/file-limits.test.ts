import { afterEach, expect, it, vi } from "vitest"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

it.each([undefined, "", "  "])(
  "defaults a missing or blank upload limit (%j) to 10 MB",
  async (value) => {
    vi.stubEnv("MAX_FILE_BYTES", value)
    vi.stubEnv("S3_BUCKET", "")
    vi.stubEnv("S3_ENDPOINT", "")
    const { formatBytes, MAX_FILE_BYTES, getStorage, LocalStorage } = await import(
      "@templates/files"
    )
    expect(MAX_FILE_BYTES).toBe(10 * 1024 * 1024)
    expect(formatBytes(MAX_FILE_BYTES)).toBe("10 MB")
    expect(getStorage()).toBeInstanceOf(LocalStorage)
  },
)

const ctx = {
  orgId: "unused",
  user: { id: "unused", name: "Test", email: "test@example.test" },
  canDeleteAny: false,
}

it.each(["0", "-2", "bad", "Infinity", "0.5"])(
  "blocks uploads before parsing when the limit is %s",
  async (value) => {
    vi.stubEnv("MAX_FILE_BYTES", value)
    const { MAX_FILE_BYTES, uploadFromRequest, uploadFile } = await import("@templates/files")
    expect(MAX_FILE_BYTES).toBe(0)
    const disabled = { status: 403, message: "File uploads are disabled." }
    const request = new Request("http://localhost/api/files", { method: "POST", body: "unused" })
    await expect(uploadFromRequest(ctx, request)).rejects.toMatchObject(disabled)
    expect(request.bodyUsed).toBe(false)
    await expect(
      uploadFile(ctx, { name: "a.txt", bytes: Uint8Array.of(65) }),
    ).rejects.toMatchObject(disabled)
  },
)

it("reports the configured limit even when it is below one megabyte", async () => {
  vi.stubEnv("MAX_FILE_BYTES", " 65536 ")
  const { MAX_FILE_BYTES, uploadFile } = await import("@templates/files")
  expect(MAX_FILE_BYTES).toBe(65536)
  await expect(
    uploadFile(ctx, { name: "a.txt", bytes: new Uint8Array(65537) }),
  ).rejects.toMatchObject({
    status: 413,
    message: "Files can be up to 64 KB each.",
  })
})
