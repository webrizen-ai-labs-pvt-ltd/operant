import { Button, Card, Field, Input } from "@operant/ui";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { accountApi, errorText, type Me } from "../lib/api.ts";
import { PasswordInput } from "./sign-in.tsx";

/*
 * Preferences → Account, for Operant accounts (email and password). Webrizen accounts manage
 * their name and sign-in in Webrizen.
 */

function NameForm({ me }: { me: Me }) {
  const qc = useQueryClient();
  const [name, setName] = useState(me.user.name);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await accountApi("account", { name }, "PATCH");
      await qc.invalidateQueries({ queryKey: ["me"] });
      toast.success("Name saved");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <Field label="Name" className="min-w-56 flex-1">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />
      </Field>
      <Field label="Email" className="min-w-56 flex-1">
        <Input value={me.user.email} readOnly className="text-tertiary" autoComplete="username" />
      </Field>
      <Button type="submit" disabled={busy || !name.trim() || name.trim() === me.user.name}>
        Save
      </Button>
    </form>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await accountApi("password", { current, password });
      setCurrent("");
      setPassword("");
      setConfirm("");
      toast.success("Password changed. Your other devices are signed out.");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Current password">
        <PasswordInput value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="New password" hint="At least 8 characters.">
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password" error={confirm && confirm !== password ? "The passwords don't match" : null}>
          <PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy || !current || password.length < 8 || password !== confirm}>
          {busy ? "Saving…" : "Change password"}
        </Button>
      </div>
    </form>
  );
}

export function AccountCard({ me }: { me: Me }) {
  const [busy, setBusy] = useState(false);
  if (me.user.auth !== "local") {
    return (
      <Card className="p-6">
        <h2 className="text-lg font-bold">Account</h2>
        <p className="mt-1 text-sm text-tertiary">
          You sign in with Webrizen as {me.user.email}. Your name, password and sign-in methods are managed in your Webrizen account.
        </p>
      </Card>
    );
  }
  return (
    <Card className="space-y-6 p-6">
      <div>
        <h2 className="text-lg font-bold">Account</h2>
        <p className="mt-1 text-sm text-tertiary">Your Operant account. It's the same in every organization you belong to.</p>
      </div>
      <NameForm me={me} />
      <div className="border-t border-secondary pt-5">
        <h3 className="mb-3 text-sm font-semibold">Password</h3>
        <PasswordForm />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-secondary pt-5">
        <div>
          <h3 className="text-sm font-semibold">Other devices</h3>
          <p className="text-sm text-tertiary">Sign out everywhere except this browser.</p>
        </div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await accountApi("sign-out-others", {});
              toast.success("Signed out on your other devices");
            } catch (err) {
              toast.error(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          Sign out other devices
        </Button>
      </div>
    </Card>
  );
}
