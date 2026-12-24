import { Printer } from "lucide-react"

export const documentPaths = {
  invoice: "/print/invoice",
  purchase: "/print/purchase",
  order: "/print/order",
  shift: "/print/shift",
  receipt: "/receipt",
} as const

export function DocumentLink({
  kind,
  id,
  autoPrint = false,
}: {
  kind: keyof typeof documentPaths
  id: string
  autoPrint?: boolean
}) {
  return (
    <a
      href={documentPaths[kind] + "/" + id + (autoPrint ? "?print=1" : "")}
      target="_blank"
      rel="noopener"
      className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-accent"
    >
      <Printer className="size-4" aria-hidden />
      {autoPrint ? "Print receipt" : "Print / PDF"}
    </a>
  )
}
