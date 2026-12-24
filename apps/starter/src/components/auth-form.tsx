"use client"

import { signIn, signUp } from "@templates/auth/client"
import { Button } from "@templates/ui/button"
import { friendlyError } from "@templates/ui/errors"
import { ActionForm, ErrorText, SubmitButton } from "@templates/ui/form"
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, UserRound } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useState } from "react"

import styles from "@/app/(auth)/auth.module.css"
import { EntryField } from "@/app/(auth)/entry-field"

export function AuthForm({
  mode,
  visitorEmail,
}: {
  mode: "sign-in" | "sign-up"
  visitorEmail?: string
}) {
  const router = useRouter()
  const params = useSearchParams()
  const next = params.get("next") ?? "/dashboard"
  const demo = visitorEmail && params.get("owner") !== "1"
  const [error, setError] = useState<string | null>(null)
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPending(true)
    try {
      setError(null)
      if (demo) {
        const response = await fetch("/api/auth/sign-in/demo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
        if (!response.ok)
          return setError(
            response.status === 429
              ? "Too many attempts. Please wait a minute and try again."
              : "The demo is unavailable right now. Please try again later.",
          )
        window.location.replace("/dashboard")
        return
      }
      const form = new FormData(e.currentTarget)
      const email = String(form.get("email"))
      const password = String(form.get("password"))
      const { error } =
        mode === "sign-in"
          ? await signIn.email({ email, password })
          : await signUp.email({ email, password, name: String(form.get("name")) })

      if (error) return setError(error.message ?? "Something went wrong")
      // Only allow internal redirects.
      router.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard")
      router.refresh()
    } catch (error) {
      setError(friendlyError(error))
    } finally {
      setPending(false)
    }
  }

  const isSignUp = mode === "sign-up"
  return (
    <section className={styles.panel} aria-labelledby="auth-heading">
      <h1 id="auth-heading">
        {demo ? "Try CoreDesk" : isSignUp ? "Create an account" : "Welcome back"}
      </h1>
      <p className={styles.description}>
        {demo
          ? "Sign in to the demo. No password needed."
          : isSignUp
            ? "Get started with your CoreDesk workspace."
            : "Sign in to your CoreDesk workspace."}
      </p>
      <ActionForm pending={pending} onSubmit={onSubmit} className={styles.form}>
        {isSignUp && (
          <EntryField
            label="Name"
            icon={UserRound}
            name="name"
            autoComplete="name"
            placeholder="Your full name"
          />
        )}
        {demo ? (
          <>
            <EntryField
              label="Email"
              icon={Mail}
              type="email"
              value={visitorEmail}
              readOnly
              autoComplete="off"
            />
            <EntryField
              label="Password"
              icon={LockKeyhole}
              type="text"
              value="••••••••••••"
              readOnly
              autoComplete="off"
            />
          </>
        ) : (
          <>
            <EntryField
              label="Email"
              icon={Mail}
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
            />
            <EntryField
              label="Password"
              icon={LockKeyhole}
              name="password"
              type={visible ? "text" : "password"}
              minLength={10}
              autoComplete={isSignUp ? "new-password" : "current-password"}
              autoCapitalize="none"
              spellCheck={false}
              placeholder={isSignUp ? "Create a password" : "Enter your password"}
              hint={isSignUp ? "Use at least 10 characters." : undefined}
            >
              <Button
                type="button"
                variant="quiet"
                size="icon"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
              </Button>
            </EntryField>
          </>
        )}
        <ErrorText>{error}</ErrorText>
        <SubmitButton
          className={styles.submit}
          pendingLabel={isSignUp ? "Creating account…" : "Signing in…"}
        >
          {isSignUp ? "Create account" : "Sign in"}
          <ArrowRight aria-hidden data-icon="inline-end" />
        </SubmitButton>
      </ActionForm>
      {visitorEmail ? (
        <div className={styles.switchMode}>
          {demo && (
            <p className="mb-3 text-balance">
              Changes are visible to other visitors. Use fictional data only.
            </p>
          )}
          <Link href={demo ? "/sign-in?owner=1" : "/sign-in"}>
            {demo ? "Owner sign-in" : "Back to demo"}
          </Link>
        </div>
      ) : (
        <p className={styles.switchMode}>
          {isSignUp ? "Already have an account? " : "Don’t have an account? "}
          <Link
            href={`${isSignUp ? "/sign-in" : "/sign-up"}${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}
          >
            {isSignUp ? "Sign in" : "Sign up"}
          </Link>
        </p>
      )}
    </section>
  )
}
