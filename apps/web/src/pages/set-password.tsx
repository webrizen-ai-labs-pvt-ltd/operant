import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ApiError, api } from "../lib/api.ts";
import { AuthAlert, AuthInput, AuthLayout, AuthSubmit } from "./sign-in.tsx";

/*
 * Signed-out pages for email and password accounts (D40): choosing a password from an
 * invitation or reset link, and asking for a reset link. They live outside the router,
 * like the sign-in page, because there's no session to load.
 */

const MIN_PASSWORD = 10;

const errorText = (err: unknown) =>
  err instanceof ApiError ? (err.issues?.[0]?.message ?? err.message) : "We couldn't reach Operant. Try again.";

function BackToSignIn() {
  return (
    <p className="mt-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
      <a href="/" className="font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-white">
        Back to sign in
      </a>
    </p>
  );
}

function Heading({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="flex flex-col items-center text-center">
      <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-white sm:text-2xl">{title}</h1>
      <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">{lead}</p>
    </div>
  );
}

/** /set-password?token=…: from an invitation (first password) or a reset link (new password). */
export function SetPasswordPage() {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const info = useQuery({
    queryKey: ["password-token", token],
    queryFn: () => api<{ purpose: "invite" | "reset"; email: string; name: string; orgName: string | null }>(`auth/password/token?token=${encodeURIComponent(token)}`),
    enabled: token.length > 0,
    retry: false,
  });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) return setError("The two passwords don't match.");
    setPending(true);
    setError(null);
    try {
      await api("auth/password/set", { method: "POST", body: JSON.stringify({ token, password }) });
      // Signed in: on to the app.
      window.location.href = "/";
    } catch (err) {
      setError(errorText(err));
      setPending(false);
    }
  }

  if (!token || info.isError) {
    return (
      <AuthLayout>
        <Heading title="This link doesn't work" lead="It may have expired or already been used." />
        <AuthAlert>{info.isError ? errorText(info.error) : "The link is missing its code. Open it again from your email."}</AuthAlert>
        <p className="mt-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
          Forgot your password?{" "}
          <a href="/forgot-password" className="font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-white">
            Get a new link
          </a>
        </p>
        <BackToSignIn />
      </AuthLayout>
    );
  }

  if (!info.data) {
    return (
      <AuthLayout>
        <Heading title="Checking your link…" lead="One moment." />
      </AuthLayout>
    );
  }

  const invite = info.data.purpose === "invite";
  return (
    <AuthLayout>
      <Heading
        title={invite ? `Welcome, ${info.data.name.split(" ")[0]}` : "Choose a new password"}
        lead={
          invite
            ? `Choose a password to join ${info.data.orgName ?? "your organization"} on Operant. You'll sign in with ${info.data.email}.`
            : `For ${info.data.email}. You'll be signed out on your other devices.`
        }
      />
      {error && <AuthAlert>{error}</AuthAlert>}
      <form onSubmit={submit} className="mt-6 space-y-3" noValidate>
        {/* Lets password managers save the right username. */}
        <input type="email" name="email" autoComplete="username" value={info.data.email} readOnly hidden />
        <AuthInput
          label={invite ? "Password" : "New password"}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          hint={`At least ${MIN_PASSWORD} characters. A short phrase is easier to remember than symbols.`}
          required
          autoFocus
        />
        <AuthInput label="Type it again" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} required />
        <AuthSubmit disabled={pending || !password || !confirm}>{pending ? "Saving…" : invite ? "Set password and sign in" : "Save and sign in"}</AuthSubmit>
      </form>
      <BackToSignIn />
    </AuthLayout>
  );
}

/** /forgot-password: emails a reset link if the address has a password account. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api("auth/password/forgot", { method: "POST", body: JSON.stringify({ email }) });
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthLayout>
      <Heading title="Reset your password" lead="For accounts that sign in with an email and password. If you use Webrizen, reset it in your Webrizen account." />
      {sent ? (
        <AuthAlert tone="success">If {email} has an Operant password, we've emailed a link to choose a new one. It works for one hour. Check your spam folder if it doesn't arrive.</AuthAlert>
      ) : (
        <>
          {error && <AuthAlert>{error}</AuthAlert>}
          <form onSubmit={submit} className="mt-6 space-y-3" noValidate>
            <AuthInput label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} required autoFocus />
            <AuthSubmit disabled={pending || !email}>{pending ? "Sending…" : "Email me a reset link"}</AuthSubmit>
          </form>
        </>
      )}
      <BackToSignIn />
    </AuthLayout>
  );
}
