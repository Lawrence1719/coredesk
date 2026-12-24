"use client"

import { ChevronDown, Download, FileSpreadsheet, FileText } from "lucide-react"
import { Button } from "./button"
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "./dropdown"

export function ExportMenu({
  href,
  label = "Export",
  compact = false,
}: {
  href: string
  label?: string
  compact?: boolean
}) {
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button
          variant="ghost"
          type="button"
          size={compact ? "sm" : "md"}
          className="bg-background"
        >
          <Download aria-hidden />
          {label}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end">
        <DropdownItem asChild>
          <a download href={href + (href.includes("?") ? "&" : "?") + "format=xlsx"}>
            <FileSpreadsheet aria-hidden />
            Excel (.xlsx)
          </a>
        </DropdownItem>
        <DropdownItem asChild>
          <a download href={href}>
            <FileText aria-hidden />
            CSV (.csv)
          </a>
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  )
}
