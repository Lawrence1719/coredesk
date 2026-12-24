import { ThemeToggle } from "@templates/shell"
import Image from "next/image"

import styles from "./auth.module.css"
import { WorkspaceArt } from "./workspace-art"

export function EntryShell({ children }: { children: React.ReactNode }) {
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
