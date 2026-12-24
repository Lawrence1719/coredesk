import { ThemeProvider } from "@templates/shell"
import { DialogsProvider } from "@templates/ui/confirm"
import { Toaster } from "@templates/ui/toast"
import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import "./globals.css"

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] })
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })

export const metadata: Metadata = {
  applicationName: "CoreDesk",
  title: { default: "CoreDesk", template: "%s · CoreDesk" },
  description: "Manage sales, inventory, people and approvals in one modular business workspace.",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // next-themes sets the theme class before paint, so the server markup differs.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <body>
        <ThemeProvider>
          <DialogsProvider>{children}</DialogsProvider>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}
