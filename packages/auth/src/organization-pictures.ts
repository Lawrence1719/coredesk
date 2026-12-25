/** Only bundled pictures may be used as organization avatars. Null means the initial. */
export const organizationPictures = [
  { name: "Storefront", src: "/organization-pictures/shop.webp" },
  { name: "Office tower", src: "/organization-pictures/office.webp" },
  { name: "Coffee", src: "/organization-pictures/cafe.webp" },
  { name: "Warehouse", src: "/organization-pictures/warehouse.webp" },
  { name: "Peony", src: "/organization-pictures/flowers.webp" },
  { name: "Workshop", src: "/organization-pictures/workshop.webp" },
  { name: "Farm", src: "/organization-pictures/farm.webp" },
  { name: "Archway", src: "/organization-pictures/arch.webp" },
  { name: "Studio", src: "/organization-pictures/studio.webp" },
] as const

export function organizationPicture(logo?: string | null) {
  return organizationPictures.find((picture) => picture.src === logo)
}
