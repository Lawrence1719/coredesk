# Auth, roles & teams

Sign-up, sign-in, organizations, invitations and role-based permissions for multi-tenant business apps.

Built on [Better Auth](https://better-auth.com) with the organization plugin and a Drizzle (Postgres) adapter.

## Features

- Email + password auth (10+ char passwords, hashed), 7-day sessions in httpOnly cookies
- Organizations (tenants): create, switch, multiple per user. In [Settings → Organization](../../docs/manual/index.html#account), users with organization update permission can set the shared picture. The existing organization logo field holds a [bundled picture path](src/organization-pictures.ts) or null for the initial. Creation and updates reject unlisted paths; the shell never loads arbitrary URLs.
- Invitations by email with role, 48h expiry, accept / decline / cancel
- Roles: **owner**, **admin**, **member** built in, plus ready-made job roles (**Manager**, **Cashier**, **Accountant**, **Warehouse**, **Viewer**) each business can edit, and roles a business makes itself
- Nobody can hand out more access than they have (invites, role changes, role edits)
- Server guards so every page and action is checked before it touches data
- Rate limiting: 5 sign-ins / min, 3 sign-ups / min per IP

## Tables

| Table               | Purpose                                                      |
| ------------------- | ------------------------------------------------------------ |
| `user`              | People who can sign in                                       |
| `session`           | Active sessions, incl. `active_organization_id`              |
| `account`           | Credentials (password hash) and future OAuth links           |
| `verification`      | Short-lived tokens (email verification, resets)              |
| `organization`      | Tenants                                                      |
| `member`            | User ↔ organization with a role                              |
| `invitation`        | Pending invites                                              |
| `organization_role` | A business's own roles (name, permissions JSON, description) |

## Roles

| Permission                       | owner | admin | member |
| -------------------------------- | :---: | :---: | :----: |
| Update organization              |   ✓   |   ✓   |        |
| Delete organization              |   ✓   |       |        |
| Invite / remove / change members |   ✓   |   ✓   |        |
| Billing: read                    |   ✓   |   ✓   |        |
| Billing: update                  |   ✓   |       |        |

Edit [`src/permissions.ts`](src/permissions.ts) to add resources. A module adds its own, e.g.:

```ts
export const statements = {
  ...defaultStatements,
  customer: ["read", "write", "delete"],
} as const
```

## Job roles and custom roles

Every new business starts with five ready-made roles. They're ordinary custom roles, so each business can rename, edit or delete them, and add them back from **Settings → Roles**.

| Role       | For                                                                            |
| ---------- | ------------------------------------------------------------------------------ |
| Manager    | Daily operations and approvals; not people, roles or billing                   |
| Cashier    | Front counter: sells, takes orders and bookings, checks members in; no refunds |
| Accountant | Invoices, payments, supplier bills and expenses; sees sales but can't sell     |
| Warehouse  | Receives, moves and counts stock, packs orders, reports production             |
| Viewer     | Sees everything day to day, changes nothing                                    |

**Settings → Roles** lists every role with how many people hold it, a side-by-side comparison, and a tick-list editor. Each permission has a plain-language label in [`src/catalog.ts`](src/catalog.ts) (a test checks every action is listed once); modules a business switched off are dimmed.

Rules on top of Better Auth's dynamic access control:

- You can only give a role (by invite or role change) whose access you have yourself, and only create, edit or delete roles within your own access. Owners are exempt.
- Built-in roles can't be edited. A role people hold, or a pending invite uses, can't be deleted.
- Renaming a role moves the people and pending invites that use it.
- Creating, editing and deleting roles is in the audit log.

```ts
import { createRole, grantableRoles, listRoles } from "@templates/auth/roles"

await createRole({
  name: "Shift lead",
  description: "Runs the floor",
  permission: { pos: ["read", "sell", "refund"] },
})
```

When you add a module permission to `statements`, add its label to `PERMISSION_GROUPS` in `catalog.ts` and decide which ready-made roles get it.

## Usage

**Pages** — redirect when not allowed:

```ts
import { requireOrg } from "@templates/auth/guards"

const { user, orgId } = await requireOrg() // signed in + has an active org
```

**Server actions** — the one path to tenant data:

```ts
import { protectedAction } from "@templates/auth/guards"

export const deleteCustomer = protectedAction(
  { permission: { customer: ["delete"] } },
  async ({ orgId }, id: string) =>
    db.delete(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, id))),
)
```

**Client** — UI only; the server re-checks everything:

```ts
import { organization, signIn, useSession } from "@templates/auth/client"
```

## Setup

1. Set `BETTER_AUTH_SECRET` (`openssl rand -hex 32`) and `BETTER_AUTH_URL` in `.env`
2. `pnpm --filter @templates/db db:migrate`
3. Mount the handler at `app/api/auth/[...all]/route.ts`:

```ts
import { auth } from "@templates/auth"
import { toNextJsHandler } from "better-auth/next-js"

export const { GET, POST } = toNextJsHandler(auth)
```

## Not yet

- Invitation emails are logged to the console — real email arrives with the Notifications module
- Email verification, password reset, 2FA, OAuth providers
