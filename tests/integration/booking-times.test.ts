import { expect, it } from "vitest"
import { readBookingTimes } from "@/lib/booking-times"

it("distinguishes a fully booked day from a failed availability lookup", async () => {
  await expect(readBookingTimes(Response.json({ slots: [] }))).resolves.toEqual([])
  await expect(readBookingTimes(Response.json({ slots: [] }, { status: 503 }))).rejects.toThrow()
  const slots = ["2027-03-03T01:30:00.000Z"]
  await expect(readBookingTimes(Response.json({ slots }))).resolves.toEqual(slots)
})

it("rejects invalid slot payloads instead of offering invalid times or claiming no availability", async () => {
  for (const body of [null, {}, { slots: null }, { slots: [null] }, { slots: ["bad time"] }]) {
    await expect(readBookingTimes(Response.json(body))).rejects.toThrow()
  }
})
