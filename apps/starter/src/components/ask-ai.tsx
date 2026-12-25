"use client"
import { MODULE_LABELS } from "@templates/core/modules"
import { Button } from "@templates/ui/button"
import { confirmForm } from "@templates/ui/confirm"
import { ActionForm, Choice, Field, SubmitButton, Textarea } from "@templates/ui/form"
import { Dialog, DialogTrigger, DrawerContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import { ArrowUpRight, Copy, Sparkles } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { askAction } from "@/app/actions/ai"
import { createTaskAction } from "@/app/actions/tasks"
import type { Answer } from "@/lib/ai/service"
import type { AiAccess } from "@/lib/ai/settings"

type Props = { orgId: string; grant: AiAccess; canCreate: boolean }
export function AskAI(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button aria-label="Ask AI" size="sm" variant="quiet" className="px-1.5 sm:px-2.5">
          <Sparkles />
          <span className="hidden sm:inline">Ask AI</span>
        </Button>
      </DialogTrigger>
      {open && <Assistant {...props} close={() => setOpen(false)} />}
    </Dialog>
  )
}
function Assistant({ orgId, grant, canCreate, close }: Props & { close: () => void }) {
  const [pending, start] = useTransition()
  const [result, setResult] = useState<Answer>()
  const [error, setError] = useState("")
  const [question, setQuestion] = useState("")
  const [mode, setMode] = useState("ask")
  const [source, setSource] = useState("all")
  const [range, setRange] = useState("7d")
  const [editing, setEditing] = useState(false)
  const router = useRouter()
  const prompts: Record<string, string> = {
    ask: "How did activity change compared with the previous period?",
    insights: "What needs attention and what should I check next?",
    draft: "Draft a short follow-up task based on the biggest change.",
  }
  function ask() {
    setError("")
    start(async () => {
      const response = await askAction(orgId, {
        question,
        mode,
        module: source,
        range,
        revision: grant.revision,
      })
      if (!response.ok) setError(response.error)
      else {
        setResult(response.data)
        router.refresh()
      }
    })
  }
  async function save(element: HTMLFormElement) {
    const form = new FormData(element)
    const title = String(form.get("title")).trim()
    const description = String(form.get("description")).trim()
    if (
      !(await confirmForm(element, {
        title: "Create this task?",
        description: title,
        confirmLabel: "Create task",
      }))
    )
      return
    setError("")
    start(async () => {
      const r = await createTaskAction({ title, description }, orgId)
      if (!r.ok) {
        setError(r.error)
        return
      }
      toast.success("Task created")
      close()
      router.push("/tasks/" + r.id)
    })
  }
  return (
    <DrawerContent
      title="Ask AI"
      icon={<Sparkles />}
      description={(grant.kind === "openai" ? "OpenAI" : "Anthropic") + " · " + grant.model}
      busy={pending}
    >
      <div className="grid min-w-0 gap-5 text-sm">
        {!result ? (
          <ActionForm
            pending={pending}
            className="grid min-w-0 gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              ask()
            }}
          >
            <Choice
              label="Help me"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value)
                setQuestion("")
              }}
            >
              <option value="ask">Answer a question</option>
              <option value="insights">Find insights</option>
              <option value="draft">Write a draft</option>
            </Choice>
            <Choice
              label="Business data"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="all">All allowed modules ({grant.modules.length})</option>
              {grant.modules.map((k) => (
                <option key={k} value={k}>
                  {MODULE_LABELS[k].title}
                </option>
              ))}
            </Choice>
            <Choice
              label="Compare activity"
              value={range}
              onChange={(e) => setRange(e.target.value)}
              hint="Includes today (UTC). Today’s figures use the business day."
            >
              {["7", "30", "90"].map((n) => (
                <option key={n} value={n + "d"}>
                  Last {n} days vs. previous {n}
                </option>
              ))}
            </Choice>
            <Textarea
              label={mode === "draft" ? "Draft instructions" : "Your question"}
              required
              rows={4}
              maxLength={800}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={prompts[mode]}
            />
            <button
              type="button"
              className="text-left text-sm underline underline-offset-4"
              onClick={() => setQuestion(prompts[mode] ?? "")}
            >
              Use example: {prompts[mode]}
            </button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Your question and selected numeric summaries go to the provider. Leave out names,
              secrets and sensitive details. Each attempt uses ${(grant.cents / 100).toFixed(2)} of
              your business allowance.
            </p>
            <SubmitButton pendingLabel="Checking your data…" disabled={!question.trim()}>
              {mode === "draft"
                ? "Generate draft"
                : mode === "insights"
                  ? "Find insights"
                  : "Ask AI"}
            </SubmitButton>
          </ActionForm>
        ) : editing ? (
          <ActionForm
            pending={pending}
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void save(e.currentTarget)
            }}
          >
            <h3 className="font-semibold">Review task</h3>
            <Field label="Title" name="title" maxLength={200} required />
            <Textarea
              rows={10}
              label="Description"
              name="description"
              defaultValue={result.text}
              maxLength={10000}
            />
            <p className="text-muted-foreground">
              Check the details before saving. This creates an unassigned task in your business.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditing(false)
                  setError("")
                }}
              >
                Back
              </Button>
              <SubmitButton disabled={pending}>Review and create</SubmitButton>
            </div>
          </ActionForm>
        ) : (
          <>
            <div className="grid gap-3 [overflow-wrap:anywhere]" aria-live="polite">
              <p className="text-muted-foreground">{question}</p>
              <h3 className="font-semibold">
                {result.mode === "draft"
                  ? "Draft for review"
                  : result.mode === "insights"
                    ? "Insights"
                    : "Answer"}
              </h3>
              <p className="whitespace-pre-wrap leading-relaxed">{result.text}</p>
              <p className="text-xs text-muted-foreground">
                AI can make mistakes. Verify the figures below. No business records have changed.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(result.text)
                      toast.success("Copied")
                    } catch {
                      toast.error("Select the text to copy it manually.")
                    }
                  }}
                >
                  <Copy />
                  Copy
                </Button>
                {canCreate && (
                  <Button size="sm" onClick={() => setEditing(true)}>
                    Review as task
                  </Button>
                )}
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => {
                    setResult(undefined)
                    setQuestion("")
                  }}
                >
                  Ask another
                </Button>
              </div>
            </div>
            <section className="border-t pt-4">
              <h3 className="font-semibold">
                Sources · {result.range} vs. previous {result.range}
              </h3>
              <ul className="mt-2 divide-y">
                {result.sources.map((s) => (
                  <li key={s.label}>
                    <Link
                      className="flex items-center justify-between gap-2 py-2 hover:underline"
                      href={s.href}
                      onClick={close}
                    >
                      <span>
                        {s.label}
                        <ArrowUpRight className="inline size-3.5" />
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {s.value}{" "}
                        <span className="text-xs text-muted-foreground">
                          {s.current ? "now" : "vs. " + s.previous}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
      </div>
    </DrawerContent>
  )
}
