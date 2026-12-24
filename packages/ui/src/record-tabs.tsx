"use client"

import { Activity, History, LayoutList, Paperclip } from "lucide-react"
import { type ReactNode, useId } from "react"
import { cn } from "./cn"

const sections = {
  overview: { label: "Overview", icon: LayoutList },
  activity: { label: "Activity", icon: Activity },
  attachments: { label: "Attachments", icon: Paperclip },
  history: { label: "History", icon: History },
}
export type SectionKey = keyof typeof sections
export type RecordPanels = { overview: ReactNode } & Partial<
  Record<Exclude<SectionKey, "overview">, ReactNode>
>

/** Only pass authorized panels. The UI never decides which information is private. */
export function RecordTabs({
  panels,
  value,
  onChange,
}: {
  panels: RecordPanels
  value: string | null
  onChange: (next: SectionKey) => void
}) {
  const base = useId()
  const keys = (Object.keys(sections) as SectionKey[]).filter((k) => panels[k] != null)
  const active = keys.find((k) => k === value) ?? "overview"
  if (keys.length === 1) return panels.overview
  return (
    <div className="grid min-w-0 grid-cols-1 gap-5">
      <div
        role="tablist"
        aria-label="Record details"
        className="flex min-w-0 justify-between gap-1 overflow-x-auto border-b sm:justify-start sm:gap-5 print:hidden"
      >
        {keys.map((key, i) => {
          const { label, icon: Icon } = sections[key]
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active === key}
              id={base + "-tab-" + key}
              aria-controls={base + "-panel-" + key}
              tabIndex={active === key ? 0 : -1}
              className={cn(
                "flex h-11 shrink-0 items-center gap-2 border-b-2 px-1 text-[13px] font-medium outline-offset-[-3px] sm:px-2 sm:text-sm",
                active === key
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
              onClick={() => {
                if (key !== active) onChange(key)
              }}
              onKeyDown={(event) => {
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? keys.length - 1
                      : event.key === "ArrowLeft"
                        ? (i + keys.length - 1) % keys.length
                        : event.key === "ArrowRight"
                          ? (i + 1) % keys.length
                          : null
                if (next === null) return
                event.preventDefault()
                const target = keys[next]
                if (!target) return
                document.getElementById(base + "-tab-" + target)?.focus()
                if (target !== active) onChange(target)
              }}
            >
              <Icon aria-hidden className="hidden size-4 sm:block" />
              {label}
            </button>
          )
        })}
      </div>
      {/* Keep editors mounted: switching to the history must not discard unsaved input. */}
      {keys.map((key) => (
        <div
          key={key}
          role="tabpanel"
          id={base + "-panel-" + key}
          aria-labelledby={base + "-tab-" + key}
          hidden={active !== key}
          tabIndex={0}
          className="min-w-0 rounded-md outline-offset-4"
        >
          <div className="grid min-w-0 grid-cols-1 gap-6">{panels[key]}</div>
        </div>
      ))}
    </div>
  )
}
