import { organizationPicture } from "@templates/auth/organization-pictures"
import { cn } from "@templates/ui/cn"
import Image from "next/image"
import type { ShellOrg } from "./types"

export function OrganizationPicture({
  name,
  logo,
  className,
}: Pick<ShellOrg, "name" | "logo"> & { className?: string }) {
  const picture = organizationPicture(logo)
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-primary text-xs font-semibold text-primary-foreground",
        className,
      )}
    >
      {picture ? (
        <Image
          src={picture.src}
          alt=""
          width={160}
          height={160}
          unoptimized
          className="size-full object-cover"
        />
      ) : (
        Array.from(name.trim())[0]?.toUpperCase()
      )}
    </span>
  )
}
