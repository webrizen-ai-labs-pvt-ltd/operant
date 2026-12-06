import { Button, cn, Field, Input } from "@operant/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, KeyRound, Mail, ShieldCheck, UserPlus } from "lucide-react";
import { useState } from "react";
import { OrgMark, useSlug } from "../components/shell.tsx";
import { api, ApiError, useOrgPage } from "../lib/api.ts";

const POINTS = [
  { icon: KeyRound, text: "No password to remember. We email you a one-time code." },
  { icon: UserPlus, text: "First time? Signing in creates your account." },
  { icon: ShieldCheck, text: "Share documents and talk to the team in one place." },
] as const;

/** Email, then a 6-digit code. New people get an account on their first sign-in. */
export function SignInPage() {
  const slug = useSlug();
  const { next } = useSearch({ strict: false }) as { next?: string };
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: page } = useOrgPage(slug);
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devHint, setDevHint] = useState(false);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ emailConfigured: boolean }>(`portal/orgs/${slug}/auth/code`, { method: "POST", body: JSON.stringify({ email }) });
      setDevHint(!r.emailConfigured);
      setStep("code");
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`portal/orgs/${slug}/auth/verify`, { method: "POST", body: JSON.stringify({ email, code }) });
      await qc.invalidateQueries();
      // Only ever return to a page inside this portal.
      const back = next && next.startsWith(`/${slug}`) && !next.startsWith("//") ? next : `/${slug}`;
      await navigate({ to: back });
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  return (
    <div className="rise mx-auto grid max-w-4xl overflow-hidden rounded-3xl border border-secondary bg-primary shadow-lg md:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden overflow-hidden border-r border-secondary bg-secondary/60 p-10 md:flex md:flex-col">
        <div className="dot-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative">
          {page ? <OrgMark name={page.org.name} logo={page.org.logo} className="size-14 rounded-2xl text-base" /> : null}
          <div className="mt-6 text-display-xs font-semibold text-primary">{page?.org.name}</div>
          {page?.org.tagline ? <p className="mt-2 text-sm text-tertiary">{page.org.tagline}</p> : null}
        </div>
        <ul className="relative mt-auto space-y-4 pt-12">
          {POINTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-3 text-sm text-secondary">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-fg-quaternary shadow-xs ring-1 ring-secondary">
                <Icon className="size-4" />
              </span>
              <span className="pt-1.5">{text}</span>
            </li>
          ))}
        </ul>
      </aside>

      <div className="p-6 sm:p-10">
        <div className="flex items-center gap-3 md:hidden">{page ? <OrgMark name={page.org.name} logo={page.org.logo} className="size-11" /> : null}</div>

        <ol className="mt-6 flex items-center gap-2 md:mt-0" aria-label="Sign-in steps">
          {(["email", "code"] as const).map((s, i) => (
            <li key={s} className={cn("h-1 flex-1 rounded-full", step === "code" || i === 0 ? "bg-brand-solid" : "bg-tertiary")} aria-current={step === s ? "step" : undefined}>
              <span className="sr-only">{s === "email" ? "Your email" : "Your code"}</span>
            </li>
          ))}
        </ol>
        <div className="eyebrow mt-4">Step {step === "email" ? 1 : 2} of 2</div>

        <h1 className="mt-2 text-display-xs font-semibold text-primary">{step === "email" ? `Sign in to ${page?.org.name ?? "the portal"}` : "Check your email"}</h1>
        <p className="mt-2 text-md text-tertiary">
          {step === "email" ? (
            "Enter your email and we'll send you a 6-digit code."
          ) : (
            <>
              We sent a code to <span className="font-medium text-primary">{email}</span>. It works for 10 minutes.
            </>
          )}
        </p>

        <form
          className="mt-8 space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void (step === "email" ? sendCode() : verify());
          }}
        >
          {step === "email" ? (
            <Field label="Email">
              <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className="h-12 text-md" autoFocus />
            </Field>
          ) : (
            <Field label="6-digit code">
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="••••••"
                className="h-14 text-center font-mono text-2xl tracking-[0.6em]"
                autoFocus
              />
            </Field>
          )}
          {error ? (
            <p role="alert" className="rounded-lg bg-utility-red-50 px-3 py-2 text-sm text-error-primary ring-1 ring-utility-red-200 ring-inset">
              {error}
            </p>
          ) : null}
          {devHint && step === "code" ? <p className="rounded-lg bg-secondary px-3 py-2 text-xs text-tertiary">Email isn't set up for this workspace yet, so the code is printed in the API's console.</p> : null}
          <Button type="submit" variant="primary" size="lg" className="h-12 w-full" disabled={busy || (step === "email" ? !email : code.length !== 6)}>
            {step === "email" ? (
              <>
                <Mail /> {busy ? "Sending…" : "Email me a code"}
              </>
            ) : busy ? (
              "Checking…"
            ) : (
              "Sign in"
            )}
          </Button>
          {step === "code" ? (
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <button type="button" className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-lg text-tertiary hover:text-primary" onClick={() => (setStep("email"), setCode(""), setError(null))}>
                <ArrowLeft className="size-4" /> Use a different email
              </button>
              <button type="button" className="focus-ring min-h-11 rounded-lg font-semibold text-brand-secondary hover:underline disabled:opacity-50" disabled={busy} onClick={() => void sendCode()}>
                Send a new code
              </button>
            </div>
          ) : null}
        </form>

        <ul className="mt-10 space-y-3 border-t border-secondary pt-6 md:hidden">
          {POINTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-3 text-sm text-tertiary">
              <Icon className="mt-0.5 size-4 shrink-0 text-fg-quaternary" /> {text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
