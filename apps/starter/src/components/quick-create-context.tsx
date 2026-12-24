"use client"

import { createContext, useContext, useEffect } from "react"

// The same forms run as standalone pages or inside Desk. Outside the dialog
// they keep their existing navigation and completion behavior.
export const CreationHost = createContext<{
  orgId: string
  close: () => void
  created: (id: string, status?: string) => void
  saving: (pending: boolean) => void
} | null>(null)

export function useCreationHost(pending: boolean) {
  const host = useContext(CreationHost)
  const saving = host?.saving
  useEffect(() => {
    saving?.(pending)
    return () => saving?.(false)
  }, [pending, saving])
  return host
}
