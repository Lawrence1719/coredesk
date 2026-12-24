/** Only a successful availability response can establish that a day is full. */
export async function readBookingTimes(response: Response): Promise<string[]> {
  if (!response.ok) throw new Error("Times unavailable")
  const data = await response.json()
  if (
    !Array.isArray(data?.slots) ||
    !data.slots.every(
      (slot: unknown) => typeof slot === "string" && Number.isFinite(Date.parse(slot)),
    )
  )
    throw new Error("Invalid times")
  return data.slots
}
