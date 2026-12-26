"use client"

import { Button } from "@templates/ui/button"
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownTrigger,
} from "@templates/ui/dropdown"
import { ArrowUpRight, BookOpen, CircleHelp, FileText, LifeBuoy } from "lucide-react"
import { usePathname } from "next/navigation"
import { manualGuide } from "@/config/manual"

export function ManualHelp() {
  const guide = manualGuide(usePathname())
  const links = [
    ...(guide ? [{ id: guide[0], label: guide[1], icon: FileText }] : []),
    { id: "start", label: "Browse all chapters", icon: BookOpen },
    ...(guide?.[0] === "support"
      ? []
      : [{ id: "support", label: "Troubleshooting", icon: LifeBuoy }]),
  ]
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button
          variant="quiet"
          size="icon"
          title="Help"
          aria-label="Help"
          className="lg:w-auto lg:px-2"
        >
          <CircleHelp aria-hidden="true" />
          <span className="hidden lg:inline">Help</span>
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end" className="w-64">
        <DropdownLabel>CoreDesk Manual</DropdownLabel>
        {links.map(({ id, label, icon: Icon }) => (
          <DropdownItem key={id} asChild>
            <a href={"/manual#" + id} target="_blank" rel="noopener noreferrer">
              <Icon aria-hidden="true" />
              {label}
              <ArrowUpRight aria-hidden="true" className="ml-auto" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </DropdownItem>
        ))}
      </DropdownContent>
    </Dropdown>
  )
}
