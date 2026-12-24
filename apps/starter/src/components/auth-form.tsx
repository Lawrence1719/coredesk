"use client"

import { signIn, signUp } from "@templates/auth/client"
import { Button } from "@templates/ui/button"
import { friendlyError } from "@templates/ui/errors"
import { ActionForm, ErrorText, Labeled, SubmitButton } from "@templates/ui/form"
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  type LucideIcon,
  Mail,
  UserRound,
} from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { type ComponentProps, useState } from "react"

import styles from "@/app/(auth)/auth.module.css"

function AuthField({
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

export function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const router = useRouter()
  const next = useSearchParams().get("next") ?? "/dashboard"
  const [error, setError] = useState<string | null>(null)
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPending(true)
    try {
      setError(null)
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
      <h1 id="auth-heading">{isSignUp ? "Create an account" : "Welcome back"}</h1>
      <p className={styles.description}>
        {isSignUp
          ? "Get started with your CoreDesk workspace."
          : "Sign in to your CoreDesk workspace."}
      </p>
      <ActionForm pending={pending} onSubmit={onSubmit} className={styles.form}>
        {isSignUp && (
          <AuthField
            label="Name"
            icon={UserRound}
            name="name"
            autoComplete="name"
            placeholder="Your full name"
          />
        )}
        <AuthField
          label="Email"
          icon={Mail}
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
        />
        <AuthField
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
        </AuthField>
        <ErrorText>{error}</ErrorText>
        <SubmitButton
          className={styles.submit}
          pendingLabel={isSignUp ? "Creating account…" : "Signing in…"}
        >
          {isSignUp ? "Create account" : "Sign in"}
          <ArrowRight aria-hidden data-icon="inline-end" />
        </SubmitButton>
      </ActionForm>
      <p className={styles.switchMode}>
        {isSignUp ? "Already have an account? " : "Don’t have an account? "}
        <Link
          href={`${isSignUp ? "/sign-in" : "/sign-up"}${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}
        >
          {isSignUp ? "Sign in" : "Sign up"}
        </Link>
      </p>
    </section>
  )
}
