import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { DocumentPreview } from "@/components/document-paper"
import { printRecord } from "@/lib/print-record"

export const metadata: Metadata = {
  title: "Receipt",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function ReceiptPage({ params, searchParams }: PageProps<"/receipt/[id]">) {
  const doc = await printRecord("receipt", (await params).id)
  if (!doc) notFound()
  return <DocumentPreview doc={doc} autoPrint={(await searchParams).print === "1"} />
}
