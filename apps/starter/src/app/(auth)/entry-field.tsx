import { Labeled } from "@templates/ui/form"
import type { LucideIcon } from "lucide-react"
import type { ComponentProps } from "react"

import styles from "./auth.module.css"

export function EntryField({
  label,
  icon: Icon,
  hint,
  children,
  ...input
}: ComponentProps<"input"> & { label: string; icon: LucideIcon; hint?: string }) {
  return (
    <Labeled label={label} hint={hint} className={styles.field}>
      {(id, describedBy) => (
        <div className={styles.control}>
          <Icon aria-hidden="true" size={18} strokeWidth={1.75} />
          <input {...input} id={id} aria-describedby={describedBy} required />
          {children}
        </div>
      )}
    </Labeled>
  )
}
