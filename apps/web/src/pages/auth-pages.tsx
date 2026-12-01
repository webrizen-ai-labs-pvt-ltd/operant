import { Button, Field, Input, Skeleton } from "@operant/ui";
import { useQuery } from "@tanstack/react-query";
import { MailCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { accountApi, errorText, useAuthConfig } from "../lib/api.ts";
import { AuthError, AuthLayout, afterSignIn, authLink, PasswordInput, SubmitButton } from "./sign-in.tsx";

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
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

function NewPasswordFields({ password, setPassword, confirm, setConfirm }: { password: string; setPassword: (v: string) => void; confirm: string; setConfirm: (v: string) => void }) {
  return (
    <>
      <Field label="Password" hint="At least 8 characters.">
        <PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
      </Field>
      <Field label="Confirm password" error={confirm && confirm !== password ? "The passwords don't match" : null}>
        <PasswordInput autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
      </Field>
    </>
  );
}

const passwordReady = (password: string, confirm: string) => password.length >= 8 && password === confirm;

export function SignUpPage() {
  const { data: config } = useAuthConfig();
  const [step, setStep] = useState<"details" | "code">("details");
  const [form, setForm] = useState({ name: "", organization: "", email: "", password: "" });
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const { busy, error, setError, run } = useSubmit();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (config?.signUp === false) {
    return (
      <AuthLayout title="Accounts are by invitation" subtitle="Ask an admin in your organization to invite you." topRight={<SignInInstead />}>
        <Button variant="secondary" className="h-10 w-full" onClick={() => (window.location.href = "/")}>
          Back to sign in
        </Button>
      </AuthLayout>
    );
  }

  if (step === "code") {
    return (
      <AuthLayout title="Check your email" subtitle={`We sent a 6-digit code to ${form.email}.`} topRight={<SignInInstead />}>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void run(async () => {
              await accountApi("sign-up/verify", { email: form.email, code });
              window.location.href = "/";
            });
          }}
        >
          {error ? <AuthError>{error}</AuthError> : null}
          <Field label="Code">
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="123456"
              className="text-center font-mono text-lg tracking-[0.4em]"
              autoFocus
            />
          </Field>
          <SubmitButton busy={busy || code.length !== 6}>{busy ? "Checking…" : "Create my account"}</SubmitButton>
        </form>
        <p className="mt-4 text-center text-xs text-tertiary">
          {resent ? (
            "We sent a new code."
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
                  })
                }
              >
                Send a new code
              </button>{" "}
              or{" "}
              <button type="button" className={authLink} onClick={() => (setStep("details"), setError(null))}>
                change the email
              </button>
              .
            </>
          )}
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your Operant account" subtitle="Start a new organization. You can invite your team next." topRight={<SignInInstead />}>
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
        {error ? <AuthError>{error}</AuthError> : null}
        <Field label="Your name">
          <Input autoComplete="name" value={form.name} onChange={set("name")} required autoFocus />
        </Field>
        <Field label="Organization">
          <Input autoComplete="organization" value={form.organization} onChange={set("organization")} placeholder="Sharma & Co" required />
        </Field>
        <Field label="Work email">
          <Input type="email" autoComplete="username" value={form.email} onChange={set("email")} placeholder="you@company.com" required />
        </Field>
        <NewPasswordFields password={form.password} setPassword={(v) => setForm((f) => ({ ...f, password: v }))} confirm={confirm} setConfirm={setConfirm} />
        <SubmitButton busy={busy || !form.name.trim() || form.organization.trim().length < 2 || !form.email || !passwordReady(form.password, confirm)}>
          {busy ? "Sending a code…" : "Continue"}
        </SubmitButton>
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
      <AuthLayout title="Check your email" subtitle={`If ${email} has an Operant account, we've sent it a link to set a new password. It works for an hour.`} topRight={<SignInInstead />}>
        <div className="flex justify-center">
          <MailCheck className="size-10 text-quaternary" />
        </div>
        <p className="mt-4 text-center text-xs text-tertiary">
          Signed in with Webrizen? Your password is managed in your Webrizen account instead.
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Forgot your password?" subtitle="Enter your email and we'll send you a link to set a new one." topRight={<SignInInstead />}>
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
        {error ? <AuthError>{error}</AuthError> : null}
        <Field label="Email">
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <SubmitButton busy={busy || !email}>{busy ? "Sending…" : "Send the link"}</SubmitButton>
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
      <AuthLayout title="This link doesn't work any more" subtitle={check.error ? errorText(check.error) : "The link is incomplete."} topRight={<SignInInstead />}>
        <Button variant="primary" className="h-10 w-full" onClick={() => (window.location.href = "/forgot-password")}>
          Send me a new link
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Set a new password" subtitle={check.data ? `For ${check.data.email}. You'll be signed out on your other devices.` : " "} topRight={<SignInInstead />}>
      {check.isLoading ? (
        <Skeleton className="h-40" />
      ) : (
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
          {error ? <AuthError>{error}</AuthError> : null}
          <input type="email" autoComplete="username" value={check.data?.email ?? ""} readOnly hidden />
          <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
          <SubmitButton busy={busy || !passwordReady(password, confirm)}>{busy ? "Saving…" : "Save and sign in"}</SubmitButton>
        </form>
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
      <AuthLayout title="This invitation doesn't work any more" subtitle={info.error ? errorText(info.error) : "The link is incomplete."} topRight={<SignInInstead />}>
        <Button variant="secondary" className="h-10 w-full" onClick={() => (window.location.href = "/")}>
          Go to sign in
        </Button>
      </AuthLayout>
    );
  }
  if (!info.data) {
    return (
      <AuthLayout title="Opening your invitation…">
        <Skeleton className="h-48" />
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
      subtitle={`${inv.invitedBy ? `${inv.invitedBy} invited you` : "You're invited"} to ${inv.org.name} on Operant. ${
        inv.hasAccount ? "Sign in with your Operant password to join." : "Set a password to create your account."
      }`}
    >
      <form className="space-y-4" onSubmit={accept}>
        {error ? <AuthError>{error}</AuthError> : null}
        <Field label="Email">
          <Input type="email" autoComplete="username" value={inv.email} readOnly className="text-tertiary" />
        </Field>
        {inv.hasAccount ? (
          <Field
            label={
              <span className="flex items-center justify-between">
                Password
                <a href={`/forgot-password?email=${encodeURIComponent(inv.email)}`} className="text-xs font-normal text-tertiary hover:underline">
                  Forgot password?
                </a>
              </span>
            }
          >
            <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
          </Field>
        ) : (
          <>
            <Field label="Your name">
              <Input autoComplete="name" value={yourName} onChange={(e) => setName(e.target.value)} required autoFocus />
            </Field>
            <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} />
          </>
        )}
        <SubmitButton busy={busy || (inv.hasAccount ? !password : !yourName.trim() || !passwordReady(password, confirm))}>
          {busy ? "Joining…" : `Join ${inv.org.name}`}
        </SubmitButton>
      </form>
    </AuthLayout>
  );
}
