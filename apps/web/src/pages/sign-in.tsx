import { BackgroundPattern, Button, cn, Field, Input, Logo } from "@operant/ui";
import { AlertCircle, ArrowRight, Banknote, Eye, EyeOff, FolderKanban, Globe, MessagesSquare, Users } from "lucide-react";
import { type ComponentProps, type FormEvent, type ReactNode, useState } from "react";
import { accountApi, errorText, signIn, useAuthConfig } from "../lib/api.ts";

const ERRORS: Record<string, string> = {
  login_expired: "Your sign-in took too long. Try again.",
  login_failed: "We couldn't complete sign-in. Try again.",
};

const PILLARS = [
  { label: "People", text: "Directory & leave", icon: Users, accent: "rgba(52, 211, 153, 0.15)", textAccent: "#34d399" },
  { label: "Work", text: "Projects & goals", icon: FolderKanban, accent: "rgba(251, 146, 60, 0.15)", textAccent: "#fb923c" },
  { label: "Sync", text: "Channels & threads", icon: MessagesSquare, accent: "rgba(96, 165, 250, 0.15)", textAccent: "#60a5fa" },
  { label: "Finance", text: "Invoices & GST", icon: Banknote, accent: "rgba(251, 191, 36, 0.15)", textAccent: "#fbbf24" },
];

/** Pages outside the app (no session needed). */
export const AUTH_PATHS = ["/signed-out", "/sign-up", "/forgot-password", "/reset-password", "/accept-invite"];

/** Where to go once signed in: back to the page they were on, unless that was a sign-in page. */
export function afterSignIn() {
  const here = window.location.pathname;
  window.location.href = AUTH_PATHS.includes(here) ? "/" : here + window.location.search;
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-600 dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-400">
      <AlertCircle className="size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

export function PasswordInput(props: Omit<ComponentProps<"input">, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className={cn("w-full pr-10", props.className)} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-quaternary hover:text-secondary"
        aria-label={shown ? "Hide password" : "Show password"}
      >
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <Button type="submit" variant="primary" className="h-10 w-full" disabled={busy}>
      {children}
    </Button>
  );
}

export const authLink = "font-medium text-primary underline-offset-4 hover:underline";

/** The split sign-in layout: a form on the left, the product on the right. */
export function AuthLayout({ title, subtitle, topRight, children }: { title: string; subtitle?: ReactNode; topRight?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full bg-[#f8fafc] text-zinc-800 antialiased dark:bg-[#0b0f19] dark:text-zinc-100">
      <section className="relative flex flex-1 flex-col justify-between p-6 sm:p-10 lg:max-w-135 xl:max-w-145">
        <header className="flex items-center justify-between">
          <a href="/" className="flex size-9 items-center justify-center rounded-full bg-zinc-900 text-white shadow-xs dark:bg-white dark:text-zinc-900" aria-label="Operant">
            <Logo className="size-5" />
          </a>
          {topRight ? <div className="text-xs text-zinc-500 dark:text-zinc-400">{topRight}</div> : null}
        </header>

        <div className="mx-auto my-auto w-full max-w-sm py-8">
          <div className="flex flex-col items-center text-center">
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl dark:text-white">{title}</h1>
            {subtitle ? <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
          </div>
          <div className="mt-6">{children}</div>
        </div>

        <footer className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>© {new Date().getFullYear()} Webrizen AI Labs Pvt. Ltd.</span>
          <span className="flex items-center gap-1.5">
            <Globe className="size-3.5" />
            <span>EN</span>
          </span>
        </footer>
      </section>

      <section className="relative hidden p-3 lg:flex lg:flex-1">
        <div className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-3xl bg-linear-to-br from-zinc-900 via-indigo-950 to-zinc-950 p-10 text-white shadow-xl xl:p-14">
          <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-indigo-500/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-sky-500/15 blur-3xl" />
          <BackgroundPattern pattern="grid" size="md" className="pointer-events-none absolute inset-0 text-white opacity-10" />

          <header className="relative flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15 backdrop-blur-md">
              <Logo className="size-5 text-white" />
            </div>
            <div className="flex flex-col -space-y-1">
              <span className="font-semibold tracking-wider text-white/90 uppercase">Operant</span>
              <p className="text-xs text-white/50">By Webrizen AI Labs.</p>
            </div>
          </header>

          <div className="relative my-auto max-w-5xl py-6">
            <h2 className="text-2xl font-semibold tracking-tight text-white xl:text-3xl">
              Run the whole company, <br />
              <span className="text-white/60">from one single place.</span>
            </h2>
            <p className="mt-3 max-w-sm text-xs leading-relaxed text-white/60">
              People, projects, GST invoicing, and real-time team chats connected within an integrated workspace.
            </p>
            <div className="mt-8 grid grid-cols-4 gap-2.5">
              {PILLARS.map((p, index) => (
                <div
                  key={p.label}
                  className={`flex items-center gap-2.5 rounded-none border border-white/10 bg-white/3 p-3 backdrop-blur-md transition hover:border-white/20 hover:bg-white/6 ${index === 0 ? "rounded-l-full" : index === 3 ? "rounded-r-full" : ""}`}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: p.accent, color: p.textAccent }}>
                    <p.icon className="size-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white/90">{p.label}</div>
                    <div className="truncate text-[10px] text-white/50">{p.text}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <footer className="relative grid grid-cols-2 gap-6 border-t border-white/10 pt-6 text-xs">
            <div>
              <div className="font-medium text-white/80">Operant Cloud</div>
              <p className="mt-0.5 text-[11px] text-white/50">Multi-tenant enterprise suite by Webrizen AI Labs.</p>
            </div>
            <div>
              <div className="font-medium text-white/80">Need Help?</div>
              <p className="mt-0.5 text-[11px] text-white/50">Contact your organization administrator or Webrizen Support.</p>
            </div>
          </footer>
        </div>
      </section>
    </div>
  );
}

/** "or" between the password form and single sign-on. */
function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-[11px] text-zinc-400 uppercase">
      <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
      or
      <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
    </div>
  );
}

export function SignInPage({ variant = "sign-in" }: { variant?: "sign-in" | "signed-out" }) {
  const { data: config } = useAuthConfig();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(ERRORS[new URLSearchParams(window.location.search).get("error") ?? ""] ?? null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await accountApi("sign-in", { email, password });
      afterSignIn();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const returnTo = variant === "signed-out" ? "/" : window.location.pathname + window.location.search;

  return (
    <AuthLayout
      title={variant === "signed-out" ? "You're signed out" : "Sign in to Operant"}
      subtitle={variant === "signed-out" ? "Sign in whenever you're ready to get back to work." : "Use your Operant account, or your Webrizen account."}
      topRight={
        config?.signUp !== false ? (
          <>
            New here?{" "}
            <a href="/sign-up" className={authLink}>
              Create an account
            </a>
          </>
        ) : null
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <AuthError>{error}</AuthError> : null}
        <Field label="Email">
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoFocus />
        </Field>
        <Field
          label={
            <span className="flex items-center justify-between">
              Password
              <a href={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ""}`} className="text-xs font-normal text-tertiary hover:text-secondary hover:underline">
                Forgot password?
              </a>
            </span>
          }
        >
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <SubmitButton busy={busy || !email || !password}>{busy ? "Signing in…" : "Sign in"}</SubmitButton>
      </form>

      {config?.sso || config?.devAuth ? (
        <>
          <Divider />
          <Button
            variant="secondary"
            className="group h-10 w-full gap-2.5"
            onClick={() => signIn(returnTo)}
          >
            {config.sso ? <img src="https://webrizen.com/icon.png" alt="" className="size-5 object-contain" /> : null}
            <span>{config.sso ? "Continue with Webrizen SSO" : "Continue with the demo account"}</span>
            <ArrowRight className="size-3.5 opacity-60 transition group-hover:translate-x-0.5" />
          </Button>
        </>
      ) : null}

      <p className="mt-8 text-center text-[11px] leading-relaxed text-zinc-400">
        By continuing, you accept our standard terms & privacy guidelines.
      </p>
    </AuthLayout>
  );
}
