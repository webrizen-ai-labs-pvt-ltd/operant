import { BackgroundPattern, cn, Input, Logo } from "@operant/ui";
import { Banknote, Eye, EyeOff, FolderKanban, Globe, Lock, Mail, MessagesSquare, Users } from "lucide-react";
import { type ComponentProps, type FormEvent, type ReactNode, useState } from "react";
import { accountApi, errorText, signIn, useAuthConfig } from "../lib/api.ts";
import { AuthButton, AuthError, AuthField, AuthInput, AuthPasswordInput, authLink, OrDivider, WebrizenButton } from "./auth-kit.tsx";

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

export { AuthError, authLink };

/** Where to go once signed in: back to the page they were on, unless that was a sign-in page. */
export function afterSignIn() {
  const here = window.location.pathname;
  window.location.href = AUTH_PATHS.includes(here) ? "/" : here + window.location.search;
}

/** The split sign-in layout: a form on the left, the product on the right. */
export function AuthLayout({ title, subtitle, topRight, children }: { title: string; subtitle?: ReactNode; topRight?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full bg-white text-zinc-800 antialiased dark:bg-[#0b0f19] dark:text-zinc-100">
      <section className="relative flex flex-1 flex-col justify-between px-6 py-6 sm:px-12 sm:py-10 lg:max-w-135 xl:max-w-145">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-4 focus-visible:ring-[#F46036]/25" aria-label="Operant home">
            <span className="flex size-8 items-center justify-center rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
              <Logo className="size-4.5" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-zinc-950 dark:text-white">Operant</span>
          </a>
          {topRight ? <div className="text-[13px] text-zinc-500 dark:text-zinc-400">{topRight}</div> : null}
        </header>

        <main className="mx-auto my-auto w-full max-w-[380px] py-10">
          <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-zinc-950 dark:text-white">{title}</h1>
          {subtitle ? <p className="mt-2.5 max-w-[40ch] text-[15px] leading-relaxed text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
        </main>

        <footer className="flex items-center justify-between text-[12px] text-zinc-400">
          <span>© {new Date().getFullYear()} Webrizen AI Labs Pvt. Ltd.</span>
          <span className="flex items-center gap-1.5">
            <Globe className="size-3.5" aria-hidden />
            <span>English</span>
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
  const sso = config?.sso || config?.devAuth;

  return (
    <AuthLayout
      title={variant === "signed-out" ? "You're signed out" : "Sign in to Operant"}
      subtitle={variant === "signed-out" ? "Sign in again whenever you're ready to get back to work." : "Welcome back. Use your Webrizen account or your email and password."}
      topRight={
        config?.signUp !== false ? (
          <>
            New to Operant?{" "}
            <a href="/sign-up" className={authLink}>
              Create an account
            </a>
          </>
        ) : null
      }
    >
      {error ? (
        <div className="mb-5">
          <AuthError>{error}</AuthError>
        </div>
      ) : null}

      {config === undefined ? (
        <div className="h-[92px]" aria-hidden />
      ) : sso ? (
        <>
          <WebrizenButton demo={!config.sso} onClick={() => signIn(returnTo)}>
            {config.sso ? "Continue with Webrizen" : "Continue with the demo account"}
          </WebrizenButton>
          <OrDivider />
        </>
      ) : null}

      <form onSubmit={submit} className="space-y-4" noValidate>
        <AuthField label="Email">
          {(id) => <AuthInput id={id} icon={Mail} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required />}
        </AuthField>
        <AuthField
          label="Password"
          aside={
            <a href={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ""}`} className="text-zinc-500 underline-offset-4 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-white">
              Forgot password?
            </a>
          }
        >
          {(id) => <AuthPasswordInput id={id} icon={Lock} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
        </AuthField>
        <div className="pt-2">
          <AuthButton busy={busy} disabled={!email || !password}>
            {busy ? "Signing in" : "Sign in"}
          </AuthButton>
        </div>
      </form>

      <p className="mt-8 text-[12px] leading-relaxed text-zinc-400">By continuing you accept Operant's terms and privacy policy.</p>
    </AuthLayout>
  );
}

/** The app-styled password field, for settings pages inside Operant. */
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

export { AuthField, AuthInput, AuthPasswordInput };
