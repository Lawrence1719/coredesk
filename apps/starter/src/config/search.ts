// Categories are derived from the same destinations as Desk, never the full catalog.
export const searchSources = {
  "/customers": "People",
  "/purchasing/suppliers": "People",
  "/hr": "People",
  "/inventory": "Products",
  "/pos": "Products",
  "/pos/sales": "Transactions",
  "/orders": "Transactions",
  "/expenses": "Transactions",
  "/invoices": "Documents",
  "/payables": "Documents",
  "/purchasing/orders": "Documents",
  "/purchasing/requests": "Documents",
  "/files": "Documents",
  "/forms": "Documents",
  "/tasks": "Work",
  "/projects": "Work",
  "/jobs": "Work",
  "/production/work-orders": "Work",
  "/bookings": "Work",
} as const
export type SearchSource = keyof typeof searchSources
export function searchCategories(allowed: string[]) {
  return [
    ...new Set(
      Object.entries(searchSources)
        .filter(([path]) => allowed.includes(path))
        .map(([, group]) => group),
    ),
  ]
}
