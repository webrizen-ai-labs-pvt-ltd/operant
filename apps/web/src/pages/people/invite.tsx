import { Badge, Button, Dialog, DialogContent, Field, Input, Segmented, Select } from "@operant/ui";
import { useQuery } from "@tanstack/react-query";
import { Copy, KeyRound, MailPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "../../lib/api.ts";
import { type Employee, formatDate, PEOPLE_KEYS, useApiMutation } from "../../lib/people.ts";

/*
 * Inviting people to sign in, one of two ways. Webrizen: Operant asks Webrizen to email an
 * invitation; once they accept, they sign in with their Webrizen account. Email & password
 * (D40): Operant emails a link to choose a password, for people without a Webrizen account.
 * Either way their profile here links to them by their work email.
 */


/** Whether someone can sign in, for lists and profiles. Nothing is shown once they can. */
export function SignInBadge({ e }: { e: Pick<Employee, "signIn" | "workEmail" | "status"> }) {
  if (e.status === "offboarded" || e.signIn === "active") return null;
  if (e.signIn === "invited") return <Badge tone="collab">Invited</Badge>;
  if (e.signIn === "expired") return <Badge tone="warning">Invite expired</Badge>;
  return e.workEmail ? <Badge>Not invited</Badge> : null;
}

type Method = "webrizen" | "password";

const METHOD_TEXT: Record<Method, (email: string) => string> = {
  webrizen: (email) =>
    `Webrizen emails an invitation to ${email}. They accept it, set up their Webrizen account (email code, passkey or Google), and can then sign in to Operant. Their profile here links to them automatically.`,
  password: (email) =>
    `Operant emails ${email} a link to choose a password. They then sign in on Operant's sign-in page with that email and password, without a Webrizen account. Their profile here links to them automatically.`,
};

export function InviteDialog({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const { data } = useQuery({
    queryKey: ["invite-roles"],
    queryFn: () => api<{ roles: { id: string; name: string; isDefault: boolean }[]; available: boolean }>("employees/invite-roles"),
    staleTime: 60_000,
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Method | null>(null);
  // Webrizen when it's set up here; otherwise only a password works.
  const method: Method = chosen ?? (data?.available === false ? "password" : "webrizen");
  // Without email, the API hands back the link for the admin to share.
  const [shareLink, setShareLink] = useState<string | null>(null);
  // The default role comes first.
  const role = picked ?? data?.roles[0]?.id;
  const body = JSON.stringify(role ? { role } : {});
  const invite = useApiMutation<void, { link?: string | null }>(
    () =>
      method === "webrizen"
        ? api<{ link?: null }>(`employees/${employee.id}/invite`, { method: "POST", body })
        : api<{ emailed: boolean; link: string | null }>(`employees/${employee.id}/password-invite`, { method: "POST", body }),
    {
      invalidate: [...PEOPLE_KEYS, "employee"],
      onSuccess: (r) => {
        if (r.link) return setShareLink(r.link);
        toast.success(method === "webrizen" ? `Invitation sent to ${employee.workEmail}` : `Password link sent to ${employee.workEmail}`);
        onClose();
      },
    },
  );
  const again = employee.signIn === "invited" || employee.signIn === "expired";

  if (shareLink) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent
          title="Share this link with them"
          icon={KeyRound}
          description={`Email isn't set up for this workspace, so nothing was sent. Send ${employee.fullName} this link yourself; it lets them choose a password and works once, for 7 days.`}
          footer={
            <>
              <Button variant="ghost" onClick={onClose}>
                Done
              </Button>
              <Button
                variant="primary"
                onClick={() =>
                  void navigator.clipboard.writeText(shareLink).then(
                    () => toast.success("Link copied"),
                    () => toast.error("Couldn't copy. Select the link and copy it."),
                  )
                }
              >
                <Copy /> Copy link
              </Button>
            </>
          }
        >
          <Input readOnly value={shareLink} onFocus={(e) => e.currentTarget.select()} aria-label="Set-password link" className="font-mono text-xs" />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={again ? `Send ${employee.fullName} a new invitation` : `Invite ${employee.fullName} to Operant`}
        icon={MailPlus}
        description={METHOD_TEXT[method](employee.workEmail ?? "their work email")}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" disabled={invite.isPending || !data} onClick={() => invite.mutate(undefined)}>
              {method === "webrizen" ? <MailPlus /> : <KeyRound />} {invite.isPending ? "Sending…" : method === "webrizen" ? "Send invitation" : "Send password link"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="How they'll sign in">
            <Segmented
              aria-label="How they'll sign in"
              value={method}
              onChange={setChosen}
              items={[
                ...(data?.available === false ? [] : [{ key: "webrizen" as const, label: "Webrizen account" }]),
                { key: "password" as const, label: "Email & password" },
              ]}
            />
          </Field>
          <div className="space-y-4">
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
