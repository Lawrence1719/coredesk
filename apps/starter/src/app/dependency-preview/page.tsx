import { notFound } from "next/navigation"

import styles from "../(auth)/auth.module.css"
import { EntryShell } from "../(auth)/entry-shell"

export const metadata = { title: "Dependency preview", robots: { index: false } }

export default function DependencyPreview() {
  if (
    process.env.VERCEL_ENV !== "preview" ||
    !process.env.VERCEL_GIT_COMMIT_REF?.startsWith("dependabot/")
  )
    notFound()

  return (
    <EntryShell>
      <section className={styles.panel}>
        <h1>Dependency preview</h1>
        <p className={styles.description}>
          This build has no database connection. Sign-in and workspace data are unavailable.
        </p>
      </section>
    </EntryShell>
  )
}
