import { getSession } from "@templates/auth/guards"
import { ThemeToggle } from "@templates/shell"
import Image from "next/image"
import { redirect } from "next/navigation"

import styles from "./auth.module.css"
import { WorkspaceArt } from "./workspace-art"

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getSession()) redirect("/dashboard")
  return (
    <main className={styles.page}>
      <div className={styles.brand}>
        <div className={styles.wordmark}>
          <Image src="/icon.svg" width={32} height={32} alt="" unoptimized />
          CoreDesk
        </div>
        <div className={styles.showcase}>
          <WorkspaceArt />
          <div className={styles.caption}>
            <p>One connected workspace.</p>
            <span>Manage sales, inventory, and your team in one place.</span>
          </div>
        </div>
      </div>
      <div className={styles.theme}>
        <ThemeToggle />
      </div>
      <div className={styles.entry}>{children}</div>
    </main>
  )
}
