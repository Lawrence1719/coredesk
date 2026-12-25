"use client"

import { emptyAddress, formatAddress } from "@templates/db/address"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { AddressFields } from "./address-fields"

export function GeographyPreview({ country }: { country: string }) {
  const [address, setAddress] = useState({ ...emptyAddress(), country })
  return (
    <section className="grid min-w-0 gap-5">
      <Link
        href="/settings/geography"
        className="inline-flex w-fit items-center gap-2 text-sm hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        All countries
      </Link>
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <AddressFields a={address} change={(patch) => setAddress({ ...address, ...patch })} />
        <div className="grid min-w-0 gap-3 rounded-xl border p-5">
          <h2 className="font-semibold">Address preview</h2>
          <p className="whitespace-pre-line wrap-anywhere text-sm">
            {formatAddress(address) || "Select a country or enter an address."}
          </p>
          <p className="border-t pt-3 text-xs text-muted-foreground">
            This preview doesn’t save changes to your business.
          </p>
        </div>
      </div>
    </section>
  )
}
