import { Badge, Button, cn, Dialog, DialogContent, Field, Input, Skeleton } from "@operant/ui";
import { ArrowLeftRight, Building2, Check, Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { type AccountOrg, accountApi, errorText, useAccount } from "../lib/api.ts";

/*
 * Organizations for Operant accounts (email and password): pick one, switch, or start a new one.
 * Webrizen accounts switch organization in Webrizen instead.
 */

/** A full reload, so every cached query belongs to the new organization. */
const reload = () => (window.location.href = "/");

function OrgList({ orgs, onPick, busyId }: { orgs: AccountOrg[]; onPick: (o: AccountOrg) => void; busyId: string | null }) {
  return (
    <ul className="space-y-1.5">
      {orgs.map((o) => (
        <li key={o.id}>
          <button
            type="button"
            disabled={o.current || o.blocked || busyId !== null}
            onClick={() => onPick(o)}
            className={cn(
              "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
              o.current ? "border-brand bg-brand-primary/5" : "border-secondary hover:border-primary disabled:hover:border-secondary",
              o.blocked && "opacity-60",
            )}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-brand-solid text-sm font-bold text-white">{o.name.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold text-primary">{o.name}</span>
              <span className="block truncate text-xs text-tertiary">{o.blocked ? "Access turned off" : o.role}</span>
            </span>
            {o.current ? <Check className="size-4 text-fg-brand-primary" /> : busyId === o.id ? <span className="text-xs text-tertiary">Opening…</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

function NewOrgForm({ onCancel }: { onCancel?: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await accountApi("organizations", { name });
      reload();
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Organization name">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Sharma & Co" maxLength={80} autoFocus />
      </Field>
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" variant="primary" disabled={busy || name.trim().length < 2}>
          {busy ? "Creating…" : "Create organization"}
        </Button>
      </div>
    </form>
  );
}

function useSwitch() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const pick = async (o: AccountOrg) => {
    setBusyId(o.id);
    try {
      await accountApi("switch", { orgId: o.id });
      reload();
    } catch (err) {
      toast.error(errorText(err));
      setBusyId(null);
    }
  };
  return { busyId, pick };
}

export function OrgSwitcherDialog({ onClose }: { onClose: () => void }) {
  const { data, isLoading } = useAccount();
  const [creating, setCreating] = useState(false);
  const { busyId, pick } = useSwitch();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Switch organization" icon={ArrowLeftRight} description="The organizations your Operant account belongs to.">
        {isLoading || !data ? (
          <Skeleton className="h-32" />
        ) : creating ? (
          <NewOrgForm onCancel={() => setCreating(false)} />
        ) : (
          <div className="space-y-4">
            <OrgList orgs={data.orgs} onPick={(o) => void pick(o)} busyId={busyId} />
            {data.canCreateOrganizations ? (
              <Button variant="secondary" className="w-full" onClick={() => setCreating(true)}>
                <Plus /> New organization
              </Button>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Signed in with an Operant account, but not in an organization that works right now: pick
 * another one, or start one.
 */
export function AccountOrgPicker({ reason, onSignOut }: { reason: string; onSignOut: () => void }) {
  const { data } = useAccount();
  const { busyId, pick } = useSwitch();
  const [creating, setCreating] = useState(false);
  const usable = (data?.orgs ?? []).filter((o) => !o.blocked && !o.current);
  const removed = /no longer have access|turned off/i.test(reason);

  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="text-center">
          <Building2 className="mx-auto size-10 text-quaternary" />
          <h1 className="mt-5 text-2xl font-bold">{removed ? "You can't open this organization" : "Choose an organization"}</h1>
          <p className="mt-2 text-sm text-tertiary">
            {removed
              ? reason
              : usable.length
                ? "Pick where to work. You can switch any time from your account menu."
                : "You're not in an organization yet. Ask an admin to invite you, or start your own."}
          </p>
        </div>
        <div className="mt-6 space-y-4">
          {!data ? (
            <Skeleton className="h-24" />
          ) : creating || (!usable.length && data.canCreateOrganizations && !data.orgs.length) ? (
            <NewOrgForm onCancel={usable.length || data.orgs.length ? () => setCreating(false) : undefined} />
          ) : (
            <>
              {usable.length ? <OrgList orgs={usable} onPick={(o) => void pick(o)} busyId={busyId} /> : null}
              {data.canCreateOrganizations ? (
                <Button variant="secondary" className="w-full" onClick={() => setCreating(true)}>
                  <Plus /> New organization
                </Button>
              ) : null}
            </>
          )}
          <Button variant="ghost" className="w-full" onClick={onSignOut}>
            Sign out
          </Button>
          {data?.orgs.some((o) => o.blocked) ? (
            <div className="flex justify-center">
              <Badge tone="warning">Your access is turned off in {data.orgs.filter((o) => o.blocked).map((o) => o.name).join(", ")}</Badge>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
