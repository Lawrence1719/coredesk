import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { DocumentPreview } from "@/components/document-paper"
import { printRecord } from "@/lib/print-record"

export const metadata: Metadata = {
  title: "Print preview",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function PrintPage({ params, searchParams }: PageProps<"/print/[kind]/[id]">) {
  const { kind, id } = await params
  const employee = (await searchParams).employee
  const doc = await printRecord(kind, id, typeof employee === "string" ? employee : undefined)
  if (!doc) notFound()
  return <DocumentPreview doc={doc} />
}
