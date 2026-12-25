"use client"
import { Button } from "@templates/ui/button"
import {
  ActionForm,
  CancelButton,
  Choice,
  Field,
  FormFooter,
  SubmitButton,
} from "@templates/ui/form"
import { Dialog, DialogClose, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import { RefreshCw } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { type ReactNode, useEffect, useState, useTransition } from "react"
import { setMaintenance } from "@/app/actions/maintenance"

export function RefreshStatus() {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => start(() => router.refresh())}
    >
      <RefreshCw className={pending ? "animate-spin" : ""} />
      {pending ? "Refreshing…" : "Refresh status"}
    </Button>
  )
}

export function MaintenanceGate({
  children,
  remaining,
  reason,
  until,
  owner,
}: {
  children: ReactNode
  remaining: number
  reason: string
  until: string
  owner: boolean
}) {
  const path = usePathname()
  const router = useRouter()
  useEffect(() => {
    const timer = setTimeout(() => router.refresh(), remaining + 300)
    return () => clearTimeout(timer)
  }, [remaining, router])
  if (path === "/settings/maintenance") return children
  const settings =
    path === "/notifications" || path === "/settings" || path.startsWith("/settings/")
  return (
    <>
      <section className="mb-5 grid max-w-2xl gap-3 rounded-xl border p-5 text-sm" role="status">
        <h2 className="font-semibold">Operations paused until {until}</h2>
        <p className="break-words">{reason}</p>
        <p className="text-muted-foreground">
          This business will resume automatically. Settings remain available.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <RefreshStatus />
          {owner && (
            <Link href="/settings/maintenance" className="underline underline-offset-4">
              Manage maintenance
            </Link>
          )}
        </div>
      </section>
      {settings && children}
    </>
  )
}

export function MaintenanceControl({
  orgId,
  name,
  active,
  revision,
}: {
  orgId: string
  name: string
  active: boolean
  revision: string | null
}) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const router = useRouter()
  const action = active ? "Resume operations" : "Pause operations"
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        setError("")
      }}
    >
      <DialogTrigger asChild>
        <Button variant={active ? "primary" : "ghost"} size="sm">
          {action}
        </Button>
      </DialogTrigger>
      <ModalContent title={action + " for " + name + "?"} busy={pending}>
        <ActionForm
          pending={pending}
          className="grid gap-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            start(async () => {
              setError("")
              try {
                const result = await setMaintenance(orgId, {
                  revision,
                  minutes: active ? 0 : Number(data.get("minutes")),
                  reason: active ? "" : String(data.get("reason") ?? ""),
                })
                if (!result.ok) {
                  setError(result.error)
                  return
                }
                setOpen(false)
                toast.success(active ? "Operations resumed" : "Operations paused")
                router.refresh()
              } catch {
                setError("Could not confirm the change. Refresh status before trying again.")
              }
            })
          }}
        >
          {active ? (
            <p>
              Staff and customers can submit new work again. Queued jobs will follow their normal
              schedules.
            </p>
          ) : (
            <>
              <p>
                Pauses new transactions, public submissions and scheduled work across all sites in
                this business. Settings stay available.
              </p>
              <p>
                Finish open sales and stop timers first. Timers keep counting and work already in
                progress may finish.
              </p>
              <Choice label="Resume automatically after" name="minutes" defaultValue="15">
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="120">2 hours</option>
              </Choice>
              <Field
                name="reason"
                label="Reason for your team"
                required
                maxLength={160}
                placeholder="Checking stock counts"
                hint="Visible to staff and recorded in the audit log."
              />
            </>
          )}
          <FormFooter error={error}>
            <DialogClose asChild>
              <CancelButton />
            </DialogClose>
            <SubmitButton pendingLabel="Saving…">{action}</SubmitButton>
          </FormFooter>
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}
