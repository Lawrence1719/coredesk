import { CircleAlert, Inbox } from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "./button"
import { cn } from "./cn"

/** Decorative placeholder. Announce a group once, never each individual line. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("h-3 rounded bg-foreground/10 motion-safe:animate-pulse", className)}
    />
  )
}

type Layout = "page" | "rows" | "form" | "updates" | "slots"

function Rows({ compact }: { compact?: boolean }) {
  return (
    <div className="divide-y">
      {(compact ? ["w-4/5", "w-2/3", "w-3/4"] : ["w-3/5", "w-4/5", "w-2/3", "w-1/2", "w-3/4"]).map(
        (width) => (
          <div key={width} className="flex items-center gap-5 px-4 py-4">
            <div className="flex-1">
              <div className="grid max-w-80 gap-2">
                <Skeleton className={width} />
                <Skeleton className="h-2 w-1/3 max-w-24" />
              </div>
            </div>
            {!compact && <Skeleton className="hidden w-1/5 max-w-36 sm:block" />}
            <Skeleton className="w-1/5 max-w-20" />
          </div>
        ),
      )}
    </div>
  )
}

function Placeholder({ layout }: { layout: Layout }) {
  switch (layout) {
    case "page":
      return (
        <div className="grid min-w-0 gap-6">
          <div className="grid gap-3 py-1">
            <Skeleton className="h-6 w-2/5 max-w-48" />
            <Skeleton className="w-4/5 max-w-sm" />
          </div>
          <div className="min-w-0 rounded-xl border">
            <div className="flex gap-3 border-b p-3">
              <Skeleton className="h-8 w-2/3 max-w-sm" />
              <Skeleton className="ml-auto h-8 w-20" />
            </div>
            <Rows />
          </div>
        </div>
      )
    case "form":
      return (
        <div className="grid gap-5">
          {["w-16", "w-24", "w-20"].map((width) => (
            <div key={width} className="grid gap-2">
              <Skeleton className={width} />
              <Skeleton className="h-9 rounded-md" />
            </div>
          ))}
        </div>
      )
    case "slots":
      return (
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-20" />
          <Skeleton className="h-9 w-20" />
          <Skeleton className="h-9 w-20" />
        </div>
      )
    default:
      return <Rows compact={layout === "updates"} />
  }
}

export function LoadingState({ label, layout = "page" }: { label: string; layout?: Layout }) {
  return (
    <div role="status" className="min-w-0">
      <span className="sr-only">{label}</span>
      <Placeholder layout={layout} />
    </div>
  )
}

type MessageProps = {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  icon?: ReactNode
  compact?: boolean
  className?: string
}

function Message({
  title,
  description,
  actions,
  icon,
  compact,
  className,
  error,
}: MessageProps & { error?: boolean }) {
  return (
    <div
      className={cn(
        "min-w-0 text-sm [overflow-wrap:anywhere]",
        compact
          ? "flex items-start gap-2.5 p-4"
          : "grid justify-items-center gap-3 px-5 py-10 text-center",
        className,
      )}
    >
      {icon !== null && (
        <span
          aria-hidden="true"
          className={cn(
            "shrink-0 [&_svg]:size-5",
            error ? "text-danger" : "text-muted-foreground",
            !compact && "[&_svg]:size-6",
          )}
        >
          {icon ?? (error ? <CircleAlert /> : <Inbox />)}
        </span>
      )}
      <div className="grid min-w-0 gap-3">
        <div role={error ? "alert" : undefined} className="grid gap-1">
          <div
            className={cn(
              "text-foreground",
              compact ? "font-medium" : "text-base font-semibold tracking-tight",
            )}
          >
            {title}
          </div>
          {description && (
            <div className="max-w-md text-sm leading-relaxed text-muted-foreground">
              {description}
            </div>
          )}
        </div>
        {actions && (
          <div className={cn("flex flex-wrap items-center gap-2", !compact && "justify-center")}>
            {actions}
          </div>
        )}
      </div>
    </div>
  )
}

/** Keep module-specific guidance and permitted actions with the caller. */
export function EmptyState(props: MessageProps) {
  return <Message {...props} />
}

/** Retry reads only. Never automatically replay a financial or other write action. */
export function ErrorState({
  onRetry,
  actions,
  ...props
}: MessageProps & { onRetry?: () => void }) {
  return (
    <Message
      {...props}
      error
      actions={
        onRetry ? (
          <>
            <Button
              type="button"
              size={props.compact ? "sm" : "md"}
              variant={props.compact ? "ghost" : "primary"}
              onClick={() => onRetry()}
            >
              Try again
            </Button>
            {actions}
          </>
        ) : (
          actions
        )
      }
    />
  )
}
