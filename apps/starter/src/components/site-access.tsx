"use client"
import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { ConfirmButton } from "@templates/ui/confirm"
import { ActionForm, Choice, Input, SubmitButton } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { saveAccess } from "@/app/actions/retail-access"
import type { AccessChange, accessSettings } from "@/lib/retail-access"
import { type Assignment, JOBS, RIGHTS, type Right, validRights } from "@/lib/retail-rights"

type Settings = Awaited<ReturnType<typeof accessSettings>>
type Person = Settings["people"][number]

function useSave() {
  const [pending, start] = useTransition()
  const router = useRouter()
  const [error, setError] = useState("")
  function save(change: AccessChange, done?: () => void) {
    setError("")
    start(async () => {
      try {
        const result = await saveAccess(change)
        if (!result.ok) {
          setError(result.error)
          return
        }
        done?.()
        router.refresh()
        toast.success("Access settings saved")
      } catch {
        setError("Could not save changes. Refresh and try again.")
      }
    })
  }
  return {
    pending,
    save,
    message: error ? (
      <p role="alert" className="text-sm text-danger">
        {error}
      </p>
    ) : null,
  }
}

export function SiteAccess({ data }: { data: Settings }) {
  const [id, setId] = useState(data.people[0]?.id ?? "")
  const person = data.people.find((p) => p.id === id) ?? data.people[0]
  const { pending, save, message } = useSave()
  return (
    <>
      <Card className="grid min-w-0 gap-4 p-5">
        <h2 className="font-semibold">Team assignments</h2>
        {!person ? (
          <p className="text-sm text-muted-foreground">
            Invite a team member in{" "}
            <a href="/settings/organization" className="underline">
              Organization
            </a>{" "}
            to assign access. Owners retain full access.
          </p>
        ) : (
          <>
            <Choice
              label="Team member"
              value={person.id}
              onChange={(e) => setId(e.target.value)}
              disabled={pending}
            >
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.email}
                </option>
              ))}
            </Choice>
            <AssignmentEditor key={person.id + ":" + person.revision} person={person} data={data} />
          </>
        )}
      </Card>
      <Card className="grid min-w-0 gap-4 p-5">
        <div>
          <h2 className="font-semibold">Branches</h2>
          <p className="text-sm text-muted-foreground">
            A branch assignment follows its registers and stock locations. Moving a site changes
            access for everyone assigned to those branches.
          </p>
        </div>
        <ActionForm
          pending={pending}
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            save({ type: "branch", name: String(new FormData(form).get("name") ?? "") }, () =>
              form.reset(),
            )
          }}
        >
          <Input
            label="Branch name"
            name="name"
            placeholder="Downtown"
            className="min-w-0 flex-1"
            maxLength={80}
            required
          />
          <SubmitButton variant="ghost">Add branch</SubmitButton>
        </ActionForm>
        {message}
        {data.branches.length > 0 && (
          <ul className="divide-y border-t">
            {data.branches.map((b) => (
              <li className="flex items-center justify-between gap-2 py-2 text-sm" key={b.id}>
                <span className="break-all">{b.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  Sites: {data.sites.filter((s) => s.branch === b.id).length}
                </span>
              </li>
            ))}
          </ul>
        )}
        {data.sites.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Create a register or stock location to link it to a branch.
          </p>
        ) : (
          data.branches.length > 0 && (
            <div className="divide-y border-t">
              {data.sites.map((s) => (
                <SiteRow key={s.kind + s.id + s.branch} site={s} branches={data.branches} />
              ))}
            </div>
          )
        )}
      </Card>
    </>
  )
}

function SiteRow({
  site,
  branches,
}: {
  site: Settings["sites"][number]
  branches: Settings["branches"]
}) {
  const { pending, save, message } = useSave()
  const [value, setValue] = useState(site.branch ?? "")
  return (
    <div className="grid items-end gap-2 py-3 sm:grid-cols-[1fr_1fr_auto]">
      <div className="min-w-0 break-words text-sm">
        {site.name}
        <p className="text-xs text-muted-foreground">
          {site.kind === "register" ? "Register" : "Stock location"}
        </p>
      </div>
      <Choice
        label={"Branch for " + site.name}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      >
        <option value="">Unassigned</option>
        {branches.map((b) => (
          <option value={b.id} key={b.id}>
            {b.name}
          </option>
        ))}
      </Choice>
      <ConfirmButton
        confirmation={{
          title: `Change the branch for ${site.name}?`,
          description: "This can change which staff have access to this site.",
          tone: "danger",
          confirmLabel: "Update branch",
        }}
        variant="ghost"
        disabled={pending || (value || null) === site.branch}
        onConfirm={() =>
          save({
            type: "site",
            kind: site.kind,
            id: site.id,
            before: site.branch,
            branch: value || null,
          })
        }
      >
        Update
      </ConfirmButton>
      {message}
    </div>
  )
}

function AssignmentEditor({ person, data }: { person: Person; data: Settings }) {
  const { save, pending, message } = useSave()
  const [grants, setGrants] = useState<Assignment[]>(person.grants ?? [])
  const [restore, setRestore] = useState(false)
  const [site, setSite] = useState("")
  const [rights, setRights] = useState<Right[]>([])
  const choices = [
    ...data.sites.map((s) => ({
      kind: s.kind,
      target: s.id,
      label: (s.kind === "register" ? "Register" : "Location") + " · " + s.name,
    })),
    ...data.branches.map((b) => ({
      kind: "branch" as const,
      target: b.id,
      label: "Branch · " + b.name,
    })),
    { kind: "organization" as const, target: data.orgId, label: "Entire organization" },
  ]
  const selected = choices.find((c) => c.kind + ":" + c.target === site)
  const supported = (r: Right) =>
    r.startsWith("pos.")
      ? data.pos && selected?.kind !== "location"
      : data.inventory && selected?.kind !== "register"
  const enabled = Object.keys(RIGHTS).filter((r) => supported(r as Right)) as Right[]
  const changed = JSON.stringify(grants) !== JSON.stringify(person.grants)
  function toggle(right: Right) {
    if (rights.includes(right)) {
      const prefix = right.split(".")[0] + "."
      setRights(
        rights.filter(
          (r) =>
            r !== right &&
            !(right.endsWith(".read") && r.startsWith(prefix)) &&
            !(right.endsWith(".request") && r === prefix + "direct"),
        ),
      )
      return
    }
    const module = right.startsWith("pos.") ? "pos" : "inventory"
    const next = new Set(rights)
    next.add(`${module}.read`)
    if (right.endsWith(".direct")) next.add(`${module}.request`)
    next.add(right)
    setRights([...next])
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {person.grants === null
          ? "Currently using account roles: " + person.role + "."
          : "Scoped access is active."}{" "}
        Site assignments replace account permissions for POS, Inventory and approval administration.
        Other modules stay unchanged.
      </p>
      {!restore && (
        <>
          <div className="grid gap-3 border-y py-4">
            <Choice
              label="Add a scope"
              value={site}
              onChange={(e) => {
                setSite(e.target.value)
                setRights([])
              }}
            >
              <option value="">Choose a site or branch</option>
              {choices.map((c) => (
                <option value={c.kind + ":" + c.target} key={c.kind + c.target}>
                  {c.label}
                </option>
              ))}
            </Choice>
            {selected && (
              <>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(JOBS)
                    .filter(([, rs]) => rs.every(supported))
                    .map(([label, rs]) => (
                      <Button
                        key={label}
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setRights(rs)}
                      >
                        {label}
                      </Button>
                    ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {enabled.map((r) => (
                    <label key={r} className="flex items-start gap-2 text-sm">
                      <input
                        className="mt-0.5 size-4 shrink-0"
                        type="checkbox"
                        checked={rights.includes(r)}
                        onChange={() => toggle(r)}
                      />
                      {RIGHTS[r]}
                    </label>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Request-only staff need a matching approval rule. Select Assigned site reviewer in
                  Approval rules to route requests by site. Direct posting never overrides a
                  matching rule.
                </p>
                <Button
                  className="justify-self-start"
                  variant="ghost"
                  disabled={!validRights(rights)}
                  onClick={() => {
                    setGrants([...grants, { kind: selected.kind, target: selected.target, rights }])
                    setSite("")
                    setRights([])
                  }}
                >
                  Add to preview
                </Button>
              </>
            )}
          </div>
          <h3 className="text-sm font-semibold">Access after saving</h3>
          {!grants.length && site && (
            <p className="text-sm text-muted-foreground">
              Add the selected permissions to the preview before saving.
            </p>
          )}
          {!grants.length && !site && (
            <p className="text-sm text-muted-foreground">
              No POS or Inventory access. Saving this empty list removes operational access.
            </p>
          )}
          {grants.map((g, i) => (
            <div
              key={g.target + ":" + i}
              className="flex items-start justify-between gap-3 text-sm"
            >
              <div>
                <p className="font-medium">
                  {choices.find((c) => c.kind === g.kind && c.target === g.target)?.label ??
                    "Unavailable site"}
                </p>
                <p className="text-muted-foreground">
                  {g.rights.map((r) => RIGHTS[r]).join(" · ")}
                </p>
              </div>
              <Button
                variant="quiet"
                size="sm"
                onClick={() => setGrants(grants.filter((_, j) => i !== j))}
              >
                Remove
              </Button>
            </div>
          ))}
        </>
      )}
      {person.grants !== null && (
        <label className="flex items-start gap-2 text-sm">
          <input
            className="mt-1"
            type="checkbox"
            checked={restore}
            onChange={(e) => setRestore(e.target.checked)}
          />
          Restore account roles ({person.role}) instead. This may grant access across all sites.
        </label>
      )}
      {message}
      <div className="flex flex-wrap gap-2">
        {(!site || restore) && (
          <ConfirmButton
            confirmation={{
              title: restore
                ? `Restore account roles for ${person.name}?`
                : `Update site permissions for ${person.name}?`,
              description: restore
                ? "Account roles may grant access across all sites."
                : "These assignments replace account permissions for POS, Inventory and approval administration.",
              tone: "danger",
              confirmLabel: restore ? "Restore roles" : "Save permissions",
            }}
            disabled={pending || (!restore && !changed)}
            onConfirm={() =>
              save({
                type: "profile",
                id: person.id,
                revision: person.revision,
                grants: restore ? null : grants,
              })
            }
          >
            {pending
              ? "Saving…"
              : restore
                ? "Restore account roles"
                : grants.length
                  ? "Save assignments"
                  : "Remove retail access"}
          </ConfirmButton>
        )}
        {(changed || site || restore) && (
          <Button
            variant="quiet"
            onClick={() => {
              setGrants(person.grants ?? [])
              setRights([])
              setSite("")
              setRestore(false)
            }}
          >
            Reset
          </Button>
        )}
      </div>
    </>
  )
}
