import { cn } from "@templates/ui/cn"
import type { BusinessDocument } from "@/lib/documents"
import { DocumentControls } from "./print-button"

export function DocumentPaper({ doc: d }: { doc: BusinessDocument }) {
  const { brand, receipt } = d
  return (
    <article
      className={cn(
        "document-paper @container mx-auto min-w-0 bg-white text-slate-900 [overflow-wrap:anywhere] print:text-black",
        receipt ? "max-w-[72mm] font-mono text-xs" : "text-sm",
      )}
    >
      <header
        style={{ borderTopColor: brand.accent }}
        className={cn(
          "break-inside-avoid border-t-4 pt-4",
          receipt ? "text-center" : "flex flex-wrap items-start justify-between gap-4",
        )}
      >
        <div className={cn("min-w-0", !receipt && "basis-60 grow")}>
          {brand.logo && (
            <img
              className={cn("mb-2 h-auto max-h-14 max-w-36 object-contain", receipt && "mx-auto")}
              src={brand.logo}
              alt=""
            />
          )}
          <p className={cn("font-semibold tracking-tight", receipt ? "text-base" : "text-xl")}>
            {brand.name}
          </p>
          {brand.details && (
            <p className="mt-1 whitespace-pre-line text-slate-600 print:text-black">
              {brand.details}
            </p>
          )}
        </div>
        <div className={cn("min-w-0", receipt ? "mt-3" : "@[30rem]:text-right")}>
          <h1 className={cn("font-semibold tracking-tight", !receipt && "text-2xl")}>{d.title}</h1>
          {d.status !== d.number && <p className="font-mono">{d.number}</p>}
          <p className="mt-1 text-xs font-semibold text-slate-600">{d.status}</p>
        </div>
      </header>
      {d.notice && <p className="mt-4 border-y py-2 font-semibold">{d.notice}</p>}
      <div
        className={cn(
          "break-inside-avoid",
          receipt ? "my-3" : "my-7 flex flex-wrap items-start justify-between gap-4",
        )}
      >
        {d.party && (
          <div className="min-w-0 flex-1 basis-52">
            <p className="text-xs tracking-wide text-slate-600 uppercase">{d.party.label}</p>
            <p className="mt-1 font-semibold">{d.party.name}</p>
            <p className="whitespace-pre-line text-slate-600">{d.party.details}</p>
          </div>
        )}
        <dl
          className={cn(
            "grid min-w-0 gap-1",
            !d.party && "w-full",
            !receipt && "min-w-[min(100%,14rem)]",
          )}
        >
          {d.facts.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-slate-600">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <table
        className={cn(
          "w-full table-fixed text-right tabular-nums",
          !receipt && "text-xs @[32rem]:text-sm",
        )}
      >
        <thead className="border-y border-slate-300 text-xs text-slate-600">
          <tr>
            {d.columns.map((label, i) => (
              <th
                key={label}
                scope="col"
                className="py-2 pl-1 font-medium first:pl-0 first:text-left"
                style={
                  i === 0
                    ? { width: receipt ? "65%" : d.columns.length === 5 ? "32%" : "40%" }
                    : undefined
                }
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={cn("divide-y divide-slate-200", receipt && "divide-dashed")}>
          {d.rows.map((row, i) => (
            <tr key={i} className="break-inside-avoid align-top">
              {row.map((value, j) => (
                <td
                  key={d.columns[j]}
                  className="py-2 pl-1 whitespace-pre-line first:pl-0 first:text-left"
                >
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <dl
        className={cn(
          "ml-auto border-t border-slate-300 pt-2 tabular-nums",
          !receipt && "max-w-xs",
          d.totals.length < 10 && "break-inside-avoid",
        )}
      >
        {d.totals.map(([label, value, strong], i) => (
          <div
            key={label + i}
            className={cn(
              "flex break-inside-avoid justify-between gap-3 py-1",
              strong && "mt-1 border-t border-slate-300 pt-2 font-semibold",
            )}
          >
            <dt className="whitespace-pre-line">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
      {d.notes.map(([label, value]) => (
        <section key={label} className="mt-5 border-t pt-3">
          <h2 className="break-after-avoid text-xs font-semibold tracking-wide text-slate-600 uppercase">
            {label}
          </h2>
          <p className="mt-1 whitespace-pre-line">{value}</p>
        </section>
      ))}
      {brand.footer && (
        <footer className="mt-6 break-inside-avoid border-t pt-3 text-center text-xs whitespace-pre-line text-slate-600">
          {brand.footer}
        </footer>
      )}
    </article>
  )
}

export function DocumentPreview({
  doc,
  autoPrint = false,
}: {
  doc: BusinessDocument
  autoPrint?: boolean
}) {
  return (
    <main
      className={cn(
        "min-h-dvh bg-muted px-3 py-5 sm:py-8 print:min-h-0 print:bg-white print:p-0",
        doc.receipt ? "print:[page:desk-receipt]" : "print:[page:desk-record]",
      )}
    >
      <div className={cn("mx-auto print:max-w-none", doc.receipt ? "max-w-sm" : "max-w-[210mm]")}>
        <DocumentControls doc={doc} autoPrint={autoPrint} />
        <div
          className={cn(
            "rounded-xl bg-white p-4 shadow-sm print:rounded-none print:p-0 print:shadow-none",
            doc.receipt ? "sm:p-7" : "sm:p-12",
          )}
        >
          <DocumentPaper doc={doc} />
        </div>
      </div>
    </main>
  )
}
