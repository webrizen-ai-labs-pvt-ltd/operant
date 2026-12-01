import { Badge, Button, Dialog, DialogContent, Field, Input, Select } from "@operant/ui";
import { useQuery } from "@tanstack/react-query";
import { Copy, MailPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "../../lib/api.ts";
import { type Employee, formatDate, PEOPLE_KEYS, useApiMutation } from "../../lib/people.ts";

/*
 * Inviting people to sign in, at their work email: with an Operant account (they set a password
 * from the emailed link), or through Webrizen where the organization is a Webrizen one. Either
 * way their profile here links to them by that email.
 */


/** Whether someone can sign in, for lists and profiles. Nothing is shown once they can. */
export function SignInBadge({ e }: { e: Pick<Employee, "signIn" | "workEmail" | "status"> }) {
  if (e.status === "offboarded" || e.signIn === "active") return null;
  if (e.signIn === "invited") return <Badge tone="collab">Invited</Badge>;
  if (e.signIn === "expired") return <Badge tone="warning">Invite expired</Badge>;
  return e.workEmail ? <Badge>Not invited</Badge> : null;
}

type Via = "webrizen" | "operant";

const VIA_TEXT: Record<Via, { label: string; describe: (email: string) => string }> = {
  operant: {
    label: "Operant account (email and password)",
    describe: (email) => `We email ${email} a link. They set a password and can sign in straight away. Their profile here links to them automatically.`,
  },
  webrizen: {
    label: "Webrizen account",
    describe: (email) =>
      `Webrizen emails an invitation to ${email}. They accept it, set up their Webrizen account (email code, passkey or Google), and can then sign in to Operant. Their profile here links to them automatically.`,
  },
};

export function InviteDialog({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const { data } = useQuery({
    queryKey: ["invite-roles"],
    queryFn: () => api<{ roles: { id: string; name: string; isDefault: boolean }[]; methods: Via[] }>("employees/invite-roles"),
    staleTime: 60_000,
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedVia, setVia] = useState<Via | null>(null);
  const [link, setLink] = useState<string | null>(null);
  // The default role and the preferred way come first.
  const role = picked ?? data?.roles[0]?.id;
  const via = pickedVia ?? data?.methods[0] ?? "operant";
  const invite = useApiMutation(
    () => api<{ link?: string }>(`employees/${employee.id}/invite`, { method: "POST", body: JSON.stringify({ ...(role ? { role } : {}), via }) }),
    {
      invalidate: [...PEOPLE_KEYS, "employee", "invitations"],
      success: `Invitation sent to ${employee.workEmail}`,
      // Operant invitations come with a link that can be shared another way too.
      onSuccess: (r) => (r.link ? setLink(r.link) : onClose()),
    },
  );
  const again = employee.signIn === "invited" || employee.signIn === "expired";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={link ? `${employee.fullName} is invited` : again ? `Send ${employee.fullName} a new invitation` : `Invite ${employee.fullName} to Operant`}
        icon={MailPlus}
        description={link ? "You can also send them this link yourself. It works for 7 days." : VIA_TEXT[via].describe(employee.workEmail ?? "their work email")}
        footer={
          link ? (
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button variant="primary" disabled={invite.isPending || !data} onClick={() => invite.mutate(undefined)}>
                <MailPlus /> {invite.isPending ? "Sending…" : "Send invitation"}
              </Button>
            </>
          )
        }
      >
        {link ? (
          <div className="flex gap-2">
            <Input value={link} readOnly className="flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"))}>
              <Copy /> Copy
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {(data?.methods.length ?? 0) > 1 ? (
              <Field label="Sign in with">
                <Select value={via} onChange={(ev) => setVia(ev.target.value as Via)}>
                  {data!.methods.map((m) => (
                    <option key={m} value={m}>
                      {VIA_TEXT[m].label}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label="Role" hint="What they can do in Operant. You can change it any time under Settings → Roles & access.">
              <Select value={role ?? ""} onChange={(ev) => setPicked(ev.target.value)}>
                {(data?.roles ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            {again && employee.invitedAt ? (
              <p className="text-xs text-tertiary">
                Last invited {formatDate(employee.invitedAt.slice(0, 10))}. The new invitation replaces it, and is valid for 7 days.
              </p>
            ) : (
              <p className="text-xs text-tertiary">The invitation is valid for 7 days. You can send a new one any time.</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
