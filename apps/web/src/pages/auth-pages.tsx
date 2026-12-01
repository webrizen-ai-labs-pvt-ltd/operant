import { Skeleton } from "@operant/ui";
import { useQuery } from "@tanstack/react-query";
import { Building2, Lock, Mail, MailCheck, User } from "lucide-react";
import { type FormEvent, useState } from "react";
import { accountApi, errorText, signIn, useAuthConfig } from "../lib/api.ts";
import {
  AuthButton,
  AuthError,
  AuthField,
  AuthInput,
  AuthPasswordInput,
  authLink,
  CodeInput,
  OrDivider,
  PasswordStrength,
  Steps,
  WebrizenButton,
} from "./auth-kit.tsx";
import { AuthLayout, afterSignIn } from "./sign-in.tsx";

/*
 * Operant account pages outside the app: create an account, forgotten password, set a new
 * password, and accept an invitation. Each one ends signed in.
 */

const query = (key: string) => new URLSearchParams(window.location.search).get(key) ?? "";

const SignInInstead = () => (
  <>
    Have an account?{" "}
    <a href="/" className={authLink}>
      Sign in
    </a>
  </>
);

/** Runs a form submission with a busy flag and an error message. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      return;
    }
    setBusy(false);
  }
  return { busy, error, setError, run };
}

const passwordReady = (password: string, confirm: string) => password.length >= 8 && password === confirm;

function NewPasswordFields({ password, setPassword, confirm, setConfirm }: { password: string; setPassword: (v: string) => void; confirm: string; setConfirm: (v: string) => void }) {
  return (
    <>
      <AuthField label="Password">
        {(id) => (
          <div className="space-y-2.5">
            <AuthPasswordInput id={id} icon={Lock} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
            <PasswordStrength password={password} />
          </div>
        )}
      </AuthField>
      <AuthField label="Confirm password" error={confirm && confirm !== password ? "The passwords don't match" : null}>
        {(id, note) => (
          <AuthPasswordInput id={id} icon={Lock} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-describedby={note} required />
        )}
      </AuthField>
    </>
  );
}

function ErrorBlock({ error }: { error: string | null }) {
  return error ? (
    <div className="mb-5">
      <AuthError>{error}</AuthError>
    </div>
  ) : null;
}

export function SignUpPage() {
  const { data: config } = useAuthConfig();
  const [step, setStep] = useState<"details" | "code">("details");
  const [form, setForm] = useState({ name: "", organization: "", email: "", password: "" });
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const { busy, error, setError, run } = useSubmit();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const verify = (value = code) =>
    run(async () => {
      await accountApi("sign-up/verify", { email: form.email, code: value });
      window.location.href = "/";
    });

  if (config?.signUp === false) {
    return (
      <AuthLayout title="Accounts are by invitation" subtitle="Ask an admin in your organization to invite you. The invitation email has a link to set your password." topRight={<SignInInstead />}>
        {config.sso ? (
          <WebrizenButton onClick={() => signIn("/")}>Continue with Webrizen</WebrizenButton>
        ) : (
          <a href="/" className={authLink}>
            Back to sign in
          </a>
        )}
      </AuthLayout>
    );
  }

  if (step === "code") {
    return (
      <AuthLayout
        title="Check your email"
        subtitle={
          <>
            We sent a 6-digit code to <span className="font-medium text-zinc-900 dark:text-white">{form.email}</span>. It works for 15 minutes.
          </>
        }
        topRight={<SignInInstead />}
      >
        <Steps current={2} total={2} />
        <ErrorBlock error={error} />
        <form
          className="space-y-5"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void verify();
          }}
        >
          <CodeInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} />
          <AuthButton busy={busy} disabled={code.length !== 6}>
            {busy ? "Creating your account" : "Create account"}
          </AuthButton>
        </form>
        <p className="mt-6 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
          {resent ? (
            "We sent a new code. Check your spam folder if it isn't there in a minute."
          ) : (
            <>
              No email?{" "}
              <button
                type="button"
                className={authLink}
                onClick={() =>
                  void run(async () => {
                    await accountApi("sign-up", form);
                    setResent(true);
                    setCode("");
                  })
                }
              >
                Send a new code
              </button>{" "}
              or{" "}
              <button type="button" className={authLink} onClick={() => (setStep("details"), setError(null), setCode(""))}>
                use a different email
              </button>
              .
            </>
          )}
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your Operant account" subtitle="Start your organization's workspace. You can invite your team once you're in." topRight={<SignInInstead />}>
      {config?.sso ? (
        <>
          <WebrizenButton onClick={() => signIn("/", "create")}>Sign up with Webrizen</WebrizenButton>
          <OrDivider />
        </>
      ) : null}
      <Steps current={1} total={2} />
      <ErrorBlock error={error} />
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void run(async () => {
            await accountApi("sign-up", form);
            setStep("code");
          });
        }}
      >
        <AuthField label="Your name">
          {(id) => <AuthInput id={id} icon={User} autoComplete="name" value={form.name} onChange={set("name")} placeholder="Asha Rao" required />}
        </AuthField>
        <AuthField label="Organization">
          {(id) => <AuthInput id={id} icon={Building2} autoComplete="organization" value={form.organization} onChange={set("organization")} placeholder="Sharma & Co" required />}
        </AuthField>
        <AuthField label="Work email" hint="We'll send a code here to confirm it's yours.">
          {(id, note) => (
            <AuthInput id={id} icon={Mail} type="email" autoComplete="username" value={form.email} onChange={set("email")} placeholder="you@company.com" aria-describedby={note} required />
          )}
        </AuthField>
        <NewPasswordFields password={form.password} setPassword={(v) => setForm((f) => ({ ...f, password: v }))} confirm={confirm} setConfirm={setConfirm} />
        <div className="pt-2">
          <AuthButton busy={busy} disabled={!form.name.trim() || form.organization.trim().length < 2 || !form.email || !passwordReady(form.password, confirm)}>
            {busy ? "Sending your code" : "Continue"}
          </AuthButton>
        </div>
      </form>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState(query("email"));
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();

  if (sent) {
    return (
      <AuthLayout
        title="Check your email"
        subtitle={
          <>
            If <span className="font-medium text-zinc-900 dark:text-white">{email}</span> has an Operant account, we've sent it a link to set a new password. The link works for an hour.
          </>
        }
        topRight={<SignInInstead />}
      >
        <div className="flex items-start gap-3 rounded-lg border border-zinc-200 p-4 text-[13px] leading-relaxed text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-zinc-400" aria-hidden />
          <p>
            Nothing arrived? Check spam, or{" "}
            <button type="button" className={authLink} onClick={() => setSent(false)}>
              try another email
            </button>
            . If you sign in with Webrizen, reset your password in your Webrizen account instead.
          </p>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password" subtitle="Enter the email you sign in with and we'll send you a link to set a new password." topRight={<SignInInstead />}>
      <ErrorBlock error={error} />
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void run(async () => {
            await accountApi("forgot", { email });
            setSent(true);
          });
        }}
      >
        <AuthField label="Email">
          {(id) => <AuthInput id={id} icon={Mail} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoFocus />}
        </AuthField>
        <div className="pt-2">
          <AuthButton busy={busy} disabled={!email}>
            {busy ? "Sending the link" : "Send reset link"}
          </AuthButton>
        </div>
      </form>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const token = query("token");
  const check = useQuery({ queryKey: ["reset", token], queryFn: () => accountApi<{ email: string }>("reset/check", { token }), retry: false, enabled: Boolean(token) });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { busy, error, run } = useSubmit();

  if (!token || check.isError) {
    return (
      <AuthLayout title="This link has expired" subtitle={check.error ? errorText(check.error) : "The link is incomplete. Open it straight from the email."} topRight={<SignInInstead />}>
        <a
          href="/forgot-password"
          className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-zinc-950 text-[15px] font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          Send a new link
        </a>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Set a new password"
      subtitle={
        check.data ? (
          <>
            For <span className="font-medium text-zinc-900 dark:text-white">{check.data.email}</span>. Your other devices will be signed out.
          </>
        ) : (
          "Checking your link…"
        )
      }
      topRight={<SignInInstead />}
    >
      {check.isLoading ? (
        <Skeleton className="h-56" />
      ) : (
        <>
          <ErrorBlock error={error} />
          <form
            className="space-y-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(async () => {
                await accountApi("reset", { token, password });
                window.location.href = "/";
              });
            }}
          >
            <input type="email" autoComplete="username" value={check.data?.email ?? ""} readOnly hidden />
            <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
            <div className="pt-2">
              <AuthButton busy={busy} disabled={!passwordReady(password, confirm)}>
                {busy ? "Saving" : "Save password and sign in"}
              </AuthButton>
            </div>
          </form>
        </>
      )}
    </AuthLayout>
  );
}

interface InvitationInfo {
  email: string;
  name: string | null;
  org: { name: string };
  invitedBy: string | null;
  hasAccount: boolean;
}

export function AcceptInvitePage() {
  const token = query("token");
  const info = useQuery({ queryKey: ["invitation", token], queryFn: () => accountApi<InvitationInfo>("invitation", { token }), retry: false, enabled: Boolean(token) });
  const [name, setName] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { busy, error, run } = useSubmit();

  if (!token || info.isError) {
    return (
      <AuthLayout title="This invitation has expired" subtitle={info.error ? errorText(info.error) : "The link is incomplete. Open it straight from the email."} topRight={<SignInInstead />}>
        <p className="text-[15px] leading-relaxed text-zinc-500 dark:text-zinc-400">Ask the person who invited you to send a new invitation. It replaces the old link.</p>
      </AuthLayout>
    );
  }
  if (!info.data) {
    return (
      <AuthLayout title="Opening your invitation" subtitle="One moment.">
        <Skeleton className="h-56" />
      </AuthLayout>
    );
  }

  const inv = info.data;
  const yourName = name ?? inv.name ?? "";
  const accept = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await accountApi("invitation/accept", { token, password, ...(inv.hasAccount ? {} : { name: yourName }) });
      afterSignIn();
    });
  };

  return (
    <AuthLayout
      title={`Join ${inv.org.name}`}
      subtitle={`${inv.invitedBy ?? "Someone"} invited you to work together on Operant. ${inv.hasAccount ? "Sign in with your Operant password to join." : "Set a password to create your account."}`}
    >
      <div className="mb-6 flex items-center gap-3 rounded-lg border border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg text-[15px] font-semibold text-white" style={{ backgroundColor: "#F46036" }}>
          {inv.org.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[15px] font-semibold text-zinc-950 dark:text-white">{inv.org.name}</div>
          <div className="truncate text-[13px] text-zinc-500 dark:text-zinc-400">{inv.email}</div>
        </div>
      </div>
      <ErrorBlock error={error} />
      <form className="space-y-4" onSubmit={accept}>
        <input type="email" autoComplete="username" value={inv.email} readOnly hidden />
        {inv.hasAccount ? (
          <AuthField
            label="Password"
            aside={
              <a href={`/forgot-password?email=${encodeURIComponent(inv.email)}`} className="text-zinc-500 underline-offset-4 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-white">
                Forgot password?
              </a>
            }
          >
            {(id) => <AuthPasswordInput id={id} icon={Lock} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />}
          </AuthField>
        ) : (
          <>
            <AuthField label="Your name">
              {(id) => <AuthInput id={id} icon={User} autoComplete="name" value={yourName} onChange={(e) => setName(e.target.value)} required autoFocus />}
            </AuthField>
            <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
          </>
        )}
        <div className="pt-2">
          <AuthButton busy={busy} disabled={inv.hasAccount ? !password : !yourName.trim() || !passwordReady(password, confirm)}>
            {busy ? "Joining" : `Join ${inv.org.name}`}
          </AuthButton>
        </div>
      </form>
    </AuthLayout>
  );
}
