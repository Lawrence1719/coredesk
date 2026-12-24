# Shared core

Browser-safe TypeScript with no runtime dependencies. Import calculations from `@templates/core` and module metadata from `@templates/core/modules`. No database, framework, auth or business module is loaded.

## Calculations

- Money uses integer cents, quantities use thousandths and rates use basis points. Use integer inputs and positive divisors; keep persisted results and sums within the JavaScript safe integer range. Products are calculated with BigInt. Half cents round away from zero and tax rounds per line.
- `parseMoney` accepts nonnegative amounts with up to 13 whole digits. `parseSignedMoney` allows discount lines and up to 11 whole digits. The till retains its own nonnegative 11-digit rule.
- `parseQuantity` requires a positive amount with at most seven whole digits. `parseStockQuantity` accepts nine and allows zero only when explicitly requested for counts.
- Calendar dates are YYYY-MM-DD. Use the business time zone to find today; calendar day arithmetic uses UTC, not elapsed local hours.

## Planning an installation

```ts
import { integrationEnabled, planModules } from "@templates/core/modules"

const shop = planModules(["pos", "inventory"])
shop.packages // ["@templates/pos", "@templates/inventory"]
shop.modules.tasks // false
integrationEnabled(shop.modules, "pos.stock") // true
integrationEnabled(shop.modules, "inventory.reorders") // false
```

The package list covers **business packages**, in dependency order, not shared infrastructure or database migrations. Only explicitly selected switches are true. Unknown names throw and duplicate selections are harmless. Pages are candidates: filter them by role and check server access separately. Integration checks require all participating switches; they do not replace policy, permissions or record checks.

Register business package edges in [the catalog](./src/modules.ts). Keep genuinely optional workflows in the integration map, not in package requirements. The [contract tests](../../tests/integration/core.test.ts) compare package requirements to manifests and page permissions to the auth catalog.

The [package boundary test](../../tests/integration/package-boundaries.test.ts) checks source imports, including type imports, re-exports and literal dynamic imports. Use declared workspace dependencies, never starter aliases or relative paths into another package. Remove unused workspace dependencies and avoid cycles.

For an optional connection, follow `POS_STOCK` in the [module catalog](./src/modules.ts): identify the owning package, declare participating switches once and describe what remains available when disconnected. POS coordinates checkout and returns; Inventory performs stock movements. Without Inventory, POS still sells services and untracked items. The [installer](../../apps/starter/src/components/module-installer.tsx) displays the guidance; server checks still enforce it.

## Business presets

Use `planPreset("shop")` from `@templates/core/modules` for the same deployment plan used by the host. Set **one** server setting: `TEMPLATES_PRESET` for a named plan, or `TEMPLATES_MODULES` for a custom comma-separated selection. Neither setting modifies saved tenant preferences or grants access. With neither set the full starter is available. An unknown preset fails at startup.

| Preset         | Selected business modules                                         |
| -------------- | ----------------------------------------------------------------- |
| `pos`          | POS without stock                                                 |
| `inventory`    | Inventory only                                                    |
| `shop`         | Inventory and POS                                                 |
| `services`     | CRM, bookings, invoicing and tasks                                |
| `distribution` | CRM, inventory, orders, purchasing, payables, invoicing and tasks |
| `full`         | All registered modules                                            |

In **Settings → Modules**, selecting a preset changes the draft. Adjust individual modules, choose **Review changes**, resolve blockers and **Apply changes**. Only presets supported by the host are offered. The host does not install code from a browser request.

## Generate a retail service workspace

Use Node 24 and pnpm from the repository root. Pick one command and a new destination under an existing parent directory:

```sh
pnpm modules:create pos ../counter
pnpm modules:create inventory ../stockroom
pnpm modules:create shop ../shop
```

The [generator](../../scripts/create-modules.mjs) follows local package manifests, writes the selected schema and includes a server entry point. The shop includes the same [stock connector](../../apps/starter/src/lib/stock-connector.ts) as the starter. No database connection is opened by generation. Existing directories are refused.

Follow the [generated setup steps](../../scripts/standalone/README.md) in the new directory. Bootstrap **only a fresh PostgreSQL database**. The source workspace supplies business services, not the Desk website or a user session. The host must authenticate requests and enforce permissions. Do not use this bootstrap to add a service to an existing database.

## Clean package checks

After populating the pnpm cache, run from the repository root using Node 22.6+ with TypeScript stripping:

```sh
node --experimental-strip-types tests/scripts/check-pilots.mjs
node --experimental-strip-types tests/scripts/check-pilots.mjs --standalone
```

The first checks each pilot with its planned business dependencies. The second generates and checks Inventory, POS and shop workspaces without unrelated business packages. Both type-check the selected dependency tree. Local checks install offline and require a populated pnpm cache. In CI, pnpm prefers cached packages but can fetch missing registry metadata and packages. To also run the real services against separate databases, set `TEST_DATABASE_URL` to a disposable local PostgreSQL test URL ending in `_test` with permission to create databases, then run:

```sh
node --experimental-strip-types tests/scripts/check-pilots.mjs --standalone --workflows
```

The runner provisions randomly named databases, checks that unrelated tables are absent, runs the workflows and drops only those databases. It never resets the named test database. The [schema selector](../db/pilot-schema.mjs) exposes `pilotSchema("inventory")`, `pilotSchema("pos")` and `pilotSchema("shop")` through `@templates/db/pilot-schema`. It returns the ordered statements from the migration files for **empty pilot databases only**, not an upgrade or full-app migration runner. Use a single transaction as in the [initializer](../../scripts/standalone/init.mjs). The shared database package still ships TypeScript definitions for other modules; the pilot databases do not install those tables.

Generated workspaces set their own preset when loading the service entry point. The starter is a full-suite host, not an independently packaged frontend. See [verified behavior and limitations](../../docs/design/VERIFICATION.md).
