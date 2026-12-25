"use client"

import {
  type Address,
  addressKinds,
  countries,
  emptyAddress,
  formatAddress,
  preferredAddress,
} from "@templates/db/address"
import { Button } from "@templates/ui/button"
import { confirm } from "@templates/ui/confirm"
import { Choice, ErrorText, Input, Textarea } from "@templates/ui/form"
import { ChevronDown, MapPin, Plus, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { published, regions } from "@/lib/ph-regions"

type Change = (patch: Partial<Address>) => void
type Places = Record<string, Record<string, string[]>>
const locality = { region: "", province: "", city: "", district: "" }

function PlaceChoice({
  label,
  value,
  options,
  change,
  placeholder,
  disabled,
}: {
  label: string
  value: string
  options: string[]
  change: (value: string) => void
  placeholder: string
  disabled?: boolean
}) {
  return (
    <Choice
      label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => change(e.target.value)}
    >
      <option value="">{placeholder}</option>
      {value && !options.includes(value) && <option>{value}</option>}
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </Choice>
  )
}

function PhilippineFields({
  a,
  change,
  manual,
  setManual,
}: {
  a: Address
  change: Change
  manual: boolean
  setManual: (manual: boolean) => void
}) {
  const code = regions.find((r) => r.name === a.region)?.code
  const [result, setResult] = useState<{ code: string; places: Places | null }>()
  useEffect(() => {
    if (!code || manual) return
    const controller = new AbortController()
    fetch("/geography/" + code + ".json", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((places) => {
        if (!controller.signal.aborted) setResult({ code, places })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ code, places: null })
      })
    return () => controller.abort()
  }, [code, manual])
  const data = code && result?.code === code ? result.places : undefined
  const provinces = Object.keys(data ?? {}).filter(Boolean)
  const cities = data && Object.hasOwn(data, a.province) ? data[a.province] : undefined
  const barangays = cities && Object.hasOwn(cities, a.city) ? cities[a.city] : undefined
  const unavailable = data === null
  return (
    <>
      {manual || unavailable ? (
        <ManualLocality a={a} change={change} />
      ) : (
        <>
          <PlaceChoice
            label="Region"
            value={a.region}
            options={regions.map((r) => r.name)}
            placeholder="Choose a region"
            change={(region) => change({ ...locality, region })}
          />
          {(!data || provinces.length > 0 || a.province) && (
            <PlaceChoice
              label="Province"
              value={a.province}
              options={provinces}
              disabled={!data}
              placeholder={data?.[""] ? "Independent city / municipality" : "Choose a province"}
              change={(province) => change({ province, city: "", district: "" })}
            />
          )}
          <PlaceChoice
            label="City / municipality"
            value={a.city}
            options={Object.keys(cities ?? {})}
            disabled={!cities}
            placeholder="Choose a city or municipality"
            change={(city) => change({ city, district: "" })}
          />
          <PlaceChoice
            label="Barangay"
            value={a.district}
            options={barangays ?? []}
            disabled={!barangays}
            placeholder="Choose a barangay"
            change={(district) => change({ district })}
          />
        </>
      )}
      <div className="col-span-full flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span role="status">
          {unavailable
            ? "Area list unavailable. Enter the details manually."
            : code && !manual && !data
              ? "Loading areas…"
              : "Source: Philippine Statistics Authority · PSGC, " + published}
        </span>
        {!unavailable && (
          <button
            className="underline underline-offset-4"
            type="button"
            onClick={() => setManual(!manual)}
          >
            {manual ? "Use area lists" : "Enter manually"}
          </button>
        )}
      </div>
    </>
  )
}

function ManualLocality({ a, change }: { a: Address; change: Change }) {
  const ph = a.country === "PH"
  return (
    <>
      <Input
        label="Region"
        placeholder={ph ? "e.g. CALABARZON" : "Region name"}
        value={a.region}
        onChange={(e) => change({ region: e.target.value })}
        maxLength={120}
      />
      <Input
        label="Province / state"
        placeholder={ph ? "e.g. Laguna" : "Province or state"}
        value={a.province}
        onChange={(e) => change({ province: e.target.value })}
        maxLength={120}
      />
      <Input
        label="City / municipality"
        placeholder={ph ? "e.g. Santa Rosa" : "City or municipality"}
        value={a.city}
        onChange={(e) => change({ city: e.target.value })}
        maxLength={120}
      />
      <Input
        label={ph ? "Barangay" : "District / neighborhood"}
        placeholder={ph ? "e.g. Balibago" : "District or neighborhood"}
        value={a.district}
        onChange={(e) => change({ district: e.target.value })}
        maxLength={120}
      />
    </>
  )
}

export function AddressFields({ a, change }: { a: Address; change: Change }) {
  const [manual, setManual] = useState(
    () => a.country === "PH" && !!a.region && !regions.some((r) => r.name === a.region),
  )
  return (
    <div className="@container min-w-0">
      <div className="grid min-w-0 gap-3 @min-[24rem]:grid-cols-2">
        <Choice
          label="Country"
          value={a.country}
          searchable
          onChange={(e) => {
            setManual(false)
            change(
              a.country
                ? { ...locality, country: e.target.value, postal: "" }
                : { country: e.target.value },
            )
          }}
        >
          <option value="">Choose a country</option>
          {Object.entries(countries).map(([code, name]) => (
            <option value={code} key={code}>
              {name}
            </option>
          ))}
        </Choice>
        <Input
          label="Postal code"
          placeholder={a.country === "PH" ? "e.g. 4026" : "ZIP or postal code"}
          value={a.postal}
          maxLength={24}
          onChange={(e) => change({ postal: e.target.value })}
          autoComplete="off"
        />
        <Textarea
          label="Street address"
          className="col-span-full"
          placeholder="House number, street or building"
          rows={a.street.includes("\n") ? 3 : 1}
          maxLength={500}
          value={a.street}
          onChange={(e) => change({ street: e.target.value })}
          autoComplete="off"
        />
        <Input
          label="Address line 2"
          className="col-span-full"
          placeholder="Apartment, suite or floor"
          maxLength={120}
          value={a.extra}
          onChange={(e) => change({ extra: e.target.value })}
          autoComplete="off"
        />
        {a.country === "PH" ? (
          <PhilippineFields a={a} change={change} manual={manual} setManual={setManual} />
        ) : (
          <ManualLocality a={a} change={change} />
        )}
      </div>
    </div>
  )
}

export function AddressEditor({
  label = "Address",
  name = "address",
  bookName = "addressBook",
  initial,
  legacy,
  multiple = false,
  error,
}: {
  label?: string
  name?: string
  bookName?: string
  initial?: Address[] | null
  legacy?: string | null
  multiple?: boolean
  error?: string
}) {
  const [book, setBook] = useState<Address[]>(() =>
    initial?.length ? initial : legacy ? [emptyAddress(legacy)] : [],
  )
  const [open, setOpen] = useState<number | null>(null)
  function add() {
    setOpen(book.length)
    const next = emptyAddress()
    if (book.length) {
      next.billing = false
      next.shipping = false
      next.kind = "Other"
    }
    setBook([...book, next])
  }
  async function remove(index: number) {
    const current = book[index]
    if (!current) return
    if (
      formatAddress(current) &&
      !(await confirm({
        title: "Remove this address?",
        description: "This takes effect when you save the form.",
        confirmLabel: "Remove address",
        tone: "danger",
      }))
    )
      return
    const rest = book.filter((_, i) => i !== index)
    if (rest[0])
      rest[0] = {
        ...rest[0],
        billing: rest[0].billing || current.billing,
        shipping: rest[0].shipping || current.shipping,
      }
    setBook(rest)
    setOpen(null)
  }
  const totalTooLong = book.some((a) => formatAddress(a).length > 500)
  return (
    <fieldset
      className="col-span-full grid min-w-0 gap-2 text-sm"
      data-field-error={error ? "" : undefined}
    >
      <legend className="sr-only">{label}</legend>
      <input type="hidden" name={name} value={preferredAddress(book) ?? ""} />
      <input type="hidden" name={bookName} value={JSON.stringify(book)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium">
          <MapPin className="size-4 text-muted-foreground" aria-hidden />
          {label}
        </span>
        {book.length < (multiple ? 10 : 1) && (
          <Button type="button" size="sm" variant="ghost" onClick={add}>
            <Plus aria-hidden />
            Add address
          </Button>
        )}
      </div>
      {book.map((a, i) => {
        const change: Change = (patch) =>
          setBook((current) => current.map((item, n) => (i === n ? { ...item, ...patch } : item)))
        const summary = formatAddress(a)
        return (
          <div key={i} className="min-w-0 rounded-lg border">
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-accent"
              aria-expanded={open === i}
              onClick={() => setOpen(open === i ? null : i)}
            >
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="font-medium">
                  {multiple ? a.kind : label}
                  {multiple && book.length > 1 && (a.billing || a.shipping) && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      Default:{" "}
                      {[a.billing && "billing", a.shipping && "shipping"]
                        .filter(Boolean)
                        .join(" & ")}
                    </span>
                  )}
                </span>
                {summary && open !== i && (
                  <span className="whitespace-pre-line wrap-anywhere text-muted-foreground">
                    {summary}
                  </span>
                )}
              </span>
              <ChevronDown
                aria-hidden
                className={"size-4 shrink-0 " + (open === i ? "rotate-180" : "")}
              />
            </button>
            {open === i && (
              <div className="grid min-w-0 gap-3 border-t p-3">
                {multiple && (
                  <Choice
                    label="Address type"
                    value={a.kind}
                    onChange={(e) => change({ kind: e.target.value as Address["kind"] })}
                  >
                    {addressKinds.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </Choice>
                )}
                <AddressFields a={a} change={change} />
                {summary && (
                  <div className="border-t pt-3">
                    <div className="text-xs font-medium text-muted-foreground">Address preview</div>
                    <p className="mt-1 whitespace-pre-line wrap-anywhere">{summary}</p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {multiple &&
                    book.length > 1 &&
                    (["billing", "shipping"] as const).map((use) => (
                      <label key={use} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={bookName + "." + use}
                          checked={a[use]}
                          onChange={() =>
                            setBook(book.map((row, n) => ({ ...row, [use]: n === i })))
                          }
                        />
                        Default {use}
                      </label>
                    ))}
                  <Button
                    className="ml-auto"
                    variant="danger"
                    size="sm"
                    type="button"
                    onClick={() => remove(i)}
                  >
                    <Trash2 aria-hidden />
                    Remove
                  </Button>
                </div>
              </div>
            )}
          </div>
        )
      })}
      <ErrorText>{totalTooLong ? "Keep each address within 500 characters." : error}</ErrorText>
    </fieldset>
  )
}
