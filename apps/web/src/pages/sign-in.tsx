import { cn, Input, Logo } from "@operant/ui";
import { Eye, EyeOff, Globe, Lock, Mail, Pause, Play } from "lucide-react";
import { type ComponentProps, type FormEvent, type ReactNode, useState } from "react";
import { OperantScene } from "../components/operant-scene.tsx";
import { accountApi, errorText, signIn, useAuthConfig } from "../lib/api.ts";
import { stillSceneReason, useSceneMode } from "../lib/scene-mode.ts";
import { AuthButton, AuthError, AuthField, AuthInput, AuthPasswordInput, authLink, OrDivider, WebrizenButton } from "./auth-kit.tsx";

const ERRORS: Record<string, string> = {
  login_expired: "Your sign-in took too long. Try again.",
  login_failed: "We couldn't complete sign-in. Try again.",
};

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
  const [touched, setTouched] = useState(false);
  // The 3D scene plays unless it's turned off here or in Preferences, or this device looks
  // low-powered, or it turned out too slow while playing (then it stays still for this visit).
  const [mode, setMode] = useSceneMode();
  const [stillReason] = useState(stillSceneReason);
  const [tooSlow, setTooSlow] = useState(false);
  const animated = mode === "on" || (mode === "auto" && !stillReason && !tooSlow);
  return (
    <div className="flex min-h-dvh w-full bg-white text-zinc-800 antialiased dark:bg-[#09090b] dark:text-zinc-100">
      <section className="relative flex w-full flex-col px-6 py-6 sm:px-12 sm:py-10 lg:w-[520px] lg:shrink-0 lg:border-r lg:border-zinc-200 xl:w-[580px] dark:lg:border-white/[0.06]">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-4 focus-visible:ring-[#F46036]/25" aria-label="Operant home">
            <span className="flex size-8 items-center justify-center rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
              <Logo className="size-4.5" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-zinc-950 dark:text-white">Operant</span>
          </a>
          {topRight ? <div className="text-[13px] text-zinc-500 dark:text-zinc-400">{topRight}</div> : null}
        </header>

        <main className="mx-auto my-auto w-full max-w-[400px] py-12">
          <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-zinc-950 dark:text-white">{title}</h1>
          {subtitle ? <p className="mt-2.5 max-w-[42ch] text-[15px] leading-relaxed text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
        </main>

        <footer className="flex items-center justify-between text-[12px] text-zinc-400 dark:text-zinc-500">
          <span>© {new Date().getFullYear()} Webrizen AI Labs Pvt. Ltd.</span>
          <span className="flex items-center gap-1.5">
            <Globe className="size-3.5" aria-hidden />
            <span>English</span>
          </span>
        </footer>
      </section>

      <section className="sticky top-0 hidden h-dvh flex-1 self-start overflow-hidden bg-[#06070b] lg:block">
        <OperantScene className="absolute inset-0 size-full" animated={animated} onInteract={() => setTouched(true)} onTooSlow={() => setTooSlow(true)} />
        <div className="absolute inset-x-10 top-8 flex items-center justify-between gap-4">
          <p
            className={cn(
              "pointer-events-none text-[13px] text-white/40 transition-opacity duration-700",
              (touched || !animated) && "opacity-0",
            )}
          >
            Drag the mark to turn it. Click anywhere for a ripple.
          </p>
          <button
            type="button"
            onClick={() => setMode(animated ? "off" : "on")}
            title={animated ? "Show a still picture instead, to save battery and processing power" : "Play the 3D animation"}
            className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[12px] text-white/60 backdrop-blur-md transition-colors outline-none hover:bg-white/10 hover:text-white focus-visible:ring-4 focus-visible:ring-[#F46036]/30"
          >
            {animated ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
            {animated ? "Turn off animation" : "Turn on animation"}
          </button>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 via-black/45 to-transparent p-10 pt-32 xl:p-14 xl:pt-40">
          <p className="max-w-[16ch] text-[40px] leading-[1.04] font-semibold tracking-[-0.035em] text-white xl:text-[52px]">Run the whole company from one place.</p>
          <p className="mt-4 max-w-[44ch] text-[15px] leading-relaxed text-white/50">
            People, projects, GST invoices and your team's conversations, connected in one workspace.
          </p>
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
