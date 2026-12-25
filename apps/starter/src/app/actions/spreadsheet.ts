"use server"
import { revalidatePath } from "next/cache"
import type { ImportKind, ImportRow } from "@/lib/spreadsheet"
import { importSheet } from "@/lib/spreadsheet-import"

type Input = { kind: ImportKind; orgId: string; rows: ImportRow[]; requestId?: string }
export async function previewSpreadsheet(input: Input) {
  return importSheet(input, false)
}
export async function commitSpreadsheet(input: Input) {
  const result = await importSheet(input, true)
  if ("created" in result)
    revalidatePath(
      { products: "/inventory", customers: "/customers", catalog: "/pos" }[input.kind],
      "layout",
    )
  return result
}
