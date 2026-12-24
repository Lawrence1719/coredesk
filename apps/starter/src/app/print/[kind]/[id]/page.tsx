import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { DocumentPreview } from "@/components/document-paper"
import { printRecord } from "@/lib/print-record"

export const metadata: Metadata = {
  title: "Print preview",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function PrintPage({ params }: PageProps<"/print/[kind]/[id]">) {
  const { kind, id } = await params
  const doc = await printRecord(kind, id)
  if (!doc) notFound()
  return <DocumentPreview doc={doc} />
}
