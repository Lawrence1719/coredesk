import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { DocumentPreview } from "@/components/document-paper"
import { sharedInvoice } from "@/lib/print-record"

// The token is the credential. Don't send it to search engines or other sites.
export const metadata: Metadata = {
  title: "Invoice or quote",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function PublicInvoicePage({ params }: PageProps<"/i/[token]">) {
  const doc = await sharedInvoice((await params).token)
  if (!doc) notFound()
  return <DocumentPreview doc={doc} />
}
