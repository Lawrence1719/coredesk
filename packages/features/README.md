# Business features

What each business uses, and how. One settings document per organization, laid over defaults in code, so a new business works out of the box and adding an option needs no migration.

## What's in it

- **Business:** default currency and time zone for new modules.
- **Modules:** switch any module off. Its menu items disappear and its pages return 404; its data stays, and switching it back on brings everything back.
- **Approvals:** on or off, and whether people may approve their own requests.
- **Purchasing:** requests required, supplier quotes (never / above an amount / always), quality checks, partial deliveries, over-delivery tolerance, automatic low-stock requests.
- **Bills to pay:** two- or three-way matching (or none), hold or refuse mismatches, price and quantity leeway, default payment terms.
- **Production:** backflush or manual materials, costing level and overhead, product cost updates, over-production, make ahead, make to order, ask for short materials on release.
- **Jobs:** your own stages, fixed or cost-plus billing, markup, deposit, labour rate, customer sign-off.
- **Automation:** what happens by itself, e.g. a won deal becoming a draft order.

**Settings → Modules** changes the selection for one business. **Settings → Features** edits policy without changing the selection. Both require organization update permission. The module installer rechecks the host, active organization, previous selection, open shifts, retail approvals and required POS clock-in before saving. It records the actor and module changes in the same transaction. The [service installer](../core/README.md#generate-a-retail-service-workspace) is separate.

## Guided setup

The owner-only **Settings → Business setup** guide uses the effective module list. Leave with **Finish later**; saved reviews belong to the business, not the browser. **Do later** moves to another unfinished step without marking the current one complete. Unsaved inputs are not stored.

- Business defaults apply to new stock products and newly initialized tills. Existing tills keep their own currency and time zone. A stock product for a shop must match the till currency. A POS-only guide asks for a non-stock item instead.
- Active records determine retail progress. For example, archiving the last location makes it a setup task again. The guide never receives stock, opens shifts, transfers money or grants roles.
- For other modules, open the suggested screens in a new tab and use **Mark reviewed** when satisfied. This records an owner confirmation, not proof of a live transaction. A change to the selected modules prompts another team review.
- The [guide](../../apps/starter/src/lib/business-setup.ts) and [save action](../../apps/starter/src/app/actions/business-setup.ts) bind progress to the active organization. `setup.reviewed` is reserved for the setup writer, not general settings patches. Regular settings saves preserve these confirmations.

## Using it

```ts
import { getFeatures, setFeatures } from "@templates/features"

const f = await getFeatures(orgId)
if (f.modules.orders && f.automation.wonDealCreatesOrder) {
  // ...
}

await setFeatures({ orgId, user: { id: userId } }, { modules: { pos: false } }) // only what changes
```

- `getFeatures` never throws on bad data: an unknown key is dropped and a malformed value falls back to its default.
- For an interactive selection, use the [authorized actions](../../apps/starter/src/app/actions/features.ts), not a raw settings patch.
- `setFeatures` accepts known keys with the right types only, and is row-locked, so two admins saving different switches at once both stick.
- In the starter, navigation and layouts hide unavailable pages. Use [requireModulePermission](../../apps/starter/src/lib/module-access.ts) inside authenticated module actions and exports; navigation alone is not an access check. Public links resolve the business from the shared record.
- [Migration 0037](../db/drizzle/0037_module_write_guards.sql) rechecks the Inventory and POS switches for critical writes under a shared lock. Close all open shifts before disabling POS. A tracked sale cannot silently become untracked when Inventory is off. Apply the migration before deploying the updated starter.
- Switching a module off keeps the package and its history installed. It does not turn the full schema into an independent install.

## Deployment limits

When both `TEMPLATES_PRESET` and `TEMPLATES_MODULES` are unset the existing full-suite defaults apply. A server can declare a comma-separated list such as `pos,inventory`. Unknown identifiers fail startup; an empty list makes no business modules available. Unavailable modules are filtered from the effective settings and cannot be enabled by an organization. This limit is applied on reads, not written over previous preferences. It is not a substitute for permissions, database access controls or a schema installer.

## Registering a module

Add the module, its pages and optional connections to the [core registry](../core/src/modules.ts). Wire page icons and search terms in the [starter navigation](../../apps/starter/src/config/nav.ts) and assign the matching permission group in the [auth catalog](../auth/src/catalog.ts). Keep the legacy selection unchanged: the existing 17 switches retain their defaults, while new keys start off. The registry plans packages; the settings document controls runtime activation only.

## Adding an option

Add it to `featuresSchema` and `FEATURE_DEFAULTS` in `src/definitions.ts`, then read it with `getFeatures`. That's all; stored documents pick up the default.

## Setup

`pnpm --filter @templates/db db:migrate` creates the `org_features` table. It needs the Auth module.
