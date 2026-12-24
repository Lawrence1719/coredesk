"use client"

import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownTrigger,
} from "@templates/ui/dropdown"
import { Dialog, ModalContent } from "@templates/ui/sheet"
import { EmptyState, ErrorState, LoadingState } from "@templates/ui/states"
import { toast } from "@templates/ui/toast"
import {
  ChevronDown,
  CircleCheck,
  FilePlus2,
  ListPlus,
  PackagePlus,
  Plus,
  UserPlus,
  Wallet,
} from "lucide-react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useRef, useState } from "react"
import { loadQuickForm } from "@/app/actions/quick-create"
import type { CreateKind } from "@/lib/quick-create"
import { CreationHost } from "./quick-create-context"

function Loading() {
  return <LoadingState layout="form" label="Loading form…" />
}
const CustomerForm = dynamic(() => import("./crm").then((m) => m.CustomerForm), {
  loading: Loading,
})
const ProductForm = dynamic(() => import("./inventory").then((m) => m.ProductForm), {
  loading: Loading,
})
const InvoiceEditor = dynamic(() => import("./invoicing").then((m) => m.InvoiceEditor), {
  loading: Loading,
})
const ExpenseForm = dynamic(() => import("./expenses").then((m) => m.ExpenseForm), {
  loading: Loading,
})
const QuickAdd = dynamic(() => import("./tasks").then((m) => m.QuickAdd), { loading: Loading })

const actions = {
  customer: {
    label: "Customer",
    icon: UserPlus,
    path: "/customers",
    hint: "Add a person or company",
    success: "Customer created",
  },
  product: {
    label: "Product",
    icon: PackagePlus,
    path: "/inventory",
    hint: "Add an item to inventory",
    success: "Product created",
  },
  invoice: {
    label: "Invoice",
    icon: FilePlus2,
    path: "/invoices",
    hint: "Save a draft for a customer",
    success: "Invoice draft saved",
  },
  expense: {
    label: "Expense",
    icon: Wallet,
    path: "/expenses",
    hint: "Record a business cost",
    success: "Expense recorded",
  },
  task: {
    label: "Task",
    icon: ListPlus,
    path: "/tasks",
    hint: "Add to your tasks",
    success: "Task created",
  },
} satisfies Record<CreateKind, unknown>

type Form = Awaited<ReturnType<typeof loadQuickForm>>
type Request = { kind: CreateKind; returnToInvoice?: boolean; customerId?: string }
type State = Request &
  (
    | { step: "loading" | "error" }
    | { step: "ready"; data: Form }
    | { step: "done"; id: string; status?: string }
  )

function Fields({
  data,
  customerId,
  addCustomer,
}: {
  data: Form
  customerId?: string
  addCustomer: () => void
}) {
  switch (data.kind) {
    case "denied":
      return (
        <ErrorState
          title="This action is no longer available"
          description="Refresh Desk to check your business and access."
        />
      )
    case "customer":
      return <CustomerForm {...data.props} />
    case "product":
      return <ProductForm {...data.props} />
    case "task":
      return <QuickAdd {...data.props} />
    case "expense":
      return (
        <>
          {data.approvals && (
            <p className="mb-4 text-sm text-muted-foreground">
              If an approval rule applies, this expense will wait for sign-off.
            </p>
          )}
          <ExpenseForm {...data.props} />
        </>
      )
    case "invoice": {
      const { customers, initial } = data.props
      if (!customers.length)
        return (
          <EmptyState
            title="No customers yet."
            description={
              data.canAddCustomer
                ? "Add your first customer to start this invoice."
                : "Ask a teammate to add a customer before creating an invoice."
            }
            actions={data.canAddCustomer && <Button onClick={addCustomer}>Add customer</Button>}
          />
        )
      return (
        <InvoiceEditor
          {...data.props}
          initial={
            customerId && customers.some((c) => c.id === customerId)
              ? { ...initial, customerId }
              : initial
          }
        />
      )
    }
  }
}

type Launch = { orgId: string } & (
  | { choices: CreateKind[]; kind?: never }
  | { kind: "product" | "customer"; choices?: never }
)
export function QuickCreate({ orgId, choices, kind }: Launch) {
  const trigger = useRef<HTMLButtonElement>(null)
  const revision = useRef(0)
  const [state, setState] = useState<State | null>(null)
  const [saving, setSaving] = useState(false)
  const close = () => {
    if (saving) return
    revision.current++
    setState(null)
  }
  async function open(request: Request) {
    const token = ++revision.current
    setState({ ...request, step: "loading" })
    try {
      const data = await loadQuickForm(orgId, request.kind)
      if (token === revision.current) setState({ ...request, step: "ready", data })
    } catch {
      if (token === revision.current) setState({ ...request, step: "error" })
    }
  }
  function created(id: string, status?: string) {
    if (!state) return
    if (state.returnToInvoice) {
      void open({ kind: "invoice", customerId: id })
      return
    }
    if (kind) {
      setState(null)
      toast.success(actions[kind].success)
      return
    }
    setState({ kind: state.kind, step: "done", id, status })
  }
  const action = state && actions[state.kind]
  const title = action ? "New " + action.label.toLowerCase() : "Quick create"
  return (
    <>
      {kind ? (
        <Button
          type="button"
          ref={trigger}
          aria-haspopup="dialog"
          onClick={() => void open({ kind })}
        >
          <Plus /> New {kind}
        </Button>
      ) : (
        <Dropdown>
          <DropdownTrigger asChild>
            <Button
              ref={trigger}
              aria-label="Quick create"
              title="Quick create"
              className="size-9 gap-1.5 px-0 sm:w-auto sm:px-3"
            >
              <Plus />
              <span className="hidden sm:inline">New</span>
              <ChevronDown className="hidden opacity-80 sm:block" />
            </Button>
          </DropdownTrigger>
          <DropdownContent
            align="end"
            collisionPadding={8}
            className="w-64 p-1.5"
            onCloseAutoFocus={(e) => {
              if (state) e.preventDefault()
            }}
          >
            <DropdownLabel>Quick create</DropdownLabel>
            {choices.map((kind) => {
              const { icon: Icon, label, hint } = actions[kind]
              return (
                <DropdownItem
                  key={kind}
                  textValue={label}
                  className="gap-3 py-2"
                  onSelect={() => void open({ kind })}
                >
                  <Icon />
                  <span className="grid">
                    <span className="font-medium">{label}</span>
                    <span className="text-xs text-muted-foreground">{hint}</span>
                  </span>
                </DropdownItem>
              )
            })}
          </DropdownContent>
        </Dropdown>
      )}
      <Dialog
        open={!!state}
        onOpenChange={(v) => {
          if (!v) close()
        }}
      >
        {state && action && (
          <ModalContent
            title={title}
            className={cn(
              state.step === "ready" &&
                (state.kind === "invoice"
                  ? "max-w-5xl"
                  : state.kind === "expense"
                    ? "max-w-md"
                    : "max-w-2xl"),
            )}
            icon={<action.icon />}
            busy={saving}
            returnFocus={() => trigger.current}
          >
            {state.step === "loading" && <Loading />}
            {state.step === "error" && (
              <ErrorState
                title="Couldn’t load the form"
                description="Check your connection and try again."
                onRetry={() => void open(state)}
              />
            )}
            {state.step === "ready" && (
              <CreationHost.Provider value={{ orgId, close, created, saving: setSaving }}>
                <Fields
                  data={state.data}
                  customerId={state.customerId}
                  addCustomer={() => void open({ kind: "customer", returnToInvoice: true })}
                />
              </CreationHost.Provider>
            )}
            {state.step === "done" && (
              <div className="grid gap-6">
                <p role="status" className="flex items-center gap-2 text-sm font-medium">
                  <CircleCheck className="size-5 text-primary" />
                  {state.kind === "expense" && state.status === "submitted"
                    ? "Expense submitted for approval"
                    : action.success}
                </p>
                <div className="flex items-center justify-end gap-4">
                  <Link
                    className="text-sm font-medium underline underline-offset-4"
                    href={action.path + "/" + state.id}
                    onClick={close}
                  >
                    View {state.kind}
                  </Link>
                  <Button onClick={close}>Done</Button>
                </div>
              </div>
            )}
          </ModalContent>
        )}
      </Dialog>
    </>
  )
}
