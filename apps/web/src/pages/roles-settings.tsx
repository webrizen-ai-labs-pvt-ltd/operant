import { can, isOrgAdminRole } from "@operant/core";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  cn,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Textarea,
} from "@operant/ui";
import { useQuery } from "@tanstack/react-query";
import { Copy, KeyRound, MailPlus, MoreHorizontal, Plus, RotateCw, ShieldCheck, ShieldOff, Star, Trash2, UserCheck, UserMinus, UserX } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "../components/app-shell.tsx";
import { api, type Me } from "../lib/api.ts";
import { useApiMutation } from "../lib/people.ts";

/*
 * Settings → Roles & access. Each business makes its own roles here and gives one to each
 * person. People join through Webrizen (where the organization is a Webrizen one) or with an
 * Operant account (email and password) they're invited to from here. Owners and admins can
 * always do everything.
 */

type Perms = Record<string, string[]>;
interface Role {
  id: string;
  name: string;
  description: string | null;
  permissions: Perms;
  isDefault: boolean;
  people: number;
}
interface Person {
  id: string;
  userId: string;
  name: string;
  email: string;
  image: string | null;
  roleId: string | null;
  status: "active" | "blocked";
  orgRole: "owner" | "admin" | "member";
  /** webrizen: signs in with Webrizen SSO. local: an Operant account (email and password). */
  auth: "webrizen" | "local";
}
interface Invitation {
  id: string;
  email: string;
  name: string | null;
  roleName: string | null;
  admin: boolean;
  expiresAt: string;
  expired: boolean;
  invitedByName: string | null;
}

const KEYS = ["roles", "access", "invitations", "me"];

async function copy(text: string, what = "Link copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(what);
  } catch {
    window.prompt("Copy this link", text);
  }
}

/** What each permission means, in plain words. */
const AREAS: { resource: string; label: string; actions: Record<string, string> }[] = [
  { resource: "employee", label: "People", actions: { read: "See profiles", create: "Add people and invite them", update: "Edit profiles", archive: "Offboard people" } },
  { resource: "department", label: "Departments and teams", actions: { read: "See them", manage: "Set them up" } },
  { resource: "leave", label: "Leave", actions: { read: "See leave", request: "Request leave", approve: "Approve leave" } },
  { resource: "project", label: "Projects", actions: { read: "See projects", create: "Start projects", update: "Edit projects", archive: "Archive projects" } },
  { resource: "task", label: "Tasks", actions: { read: "See tasks", create: "Create tasks", update: "Update tasks", assign: "Assign tasks", delete: "Delete tasks" } },
  { resource: "channel", label: "Channels", actions: { read: "Read channels", create: "Start channels", manage: "Manage any channel" } },
  { resource: "client", label: "Clients", actions: { read: "See clients", create: "Add clients", update: "Edit clients" } },
  { resource: "invoice", label: "Invoices and quotes", actions: { read: "See them", create: "Create", update: "Edit", send: "Send", void: "Cancel" } },
  { resource: "payment", label: "Payments", actions: { read: "See payments", record: "Record payments", refund: "Refund" } },
  { resource: "report", label: "Reports", actions: { read_work: "Work reports", read_finance: "Finance reports" } },
  { resource: "audit", label: "Audit log", actions: { read: "See the audit log" } },
  { resource: "settings", label: "Settings", actions: { manage: "Change settings, roles and access" } },
];

const count = (p: Perms) => Object.values(p).reduce((n, a) => n + a.length, 0);

function RoleDialog({ role, onClose }: { role: Role | "new"; onClose: () => void }) {
  const existing = role === "new" ? null : role;
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [perms, setPerms] = useState<Perms>(existing?.permissions ?? {});
  const save = useApiMutation(
    () =>
      api(existing ? `roles/${existing.id}` : "roles", {
        method: existing ? "PATCH" : "POST",
        body: JSON.stringify({ name: name.trim(), description: description.trim() || null, permissions: perms }),
      }),
    { invalidate: KEYS, success: existing ? "Role saved" : `${name.trim()} role created`, onSuccess: onClose },
  );
  const toggle = (resource: string, action: string, on: boolean) =>
    setPerms((cur) => {
      const next = new Set(cur[resource] ?? []);
      if (on) next.add(action);
      else next.delete(action);
      // Doing anything with something means you can see it.
      if (on && action !== "read" && AREAS.find((a) => a.resource === resource)?.actions.read) next.add("read");
      return { ...cur, [resource]: [...next] };
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={existing ? `Edit ${existing.name}` : "New role"}
        icon={KeyRound}
        description="Pick what people with this role can do. Owners and admins can always do everything."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => save.mutate(undefined)} disabled={!name.trim() || save.isPending}>
              {existing ? "Save role" : "Create role"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Site supervisor" maxLength={60} autoFocus />
          </Field>
          <Field label="What it's for (optional)">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={240} />
          </Field>
          <div className="max-h-[45vh] space-y-3 overflow-y-auto pr-1">
            {AREAS.map((area) => (
              <div key={area.resource} className="rounded-lg bg-secondary px-4 py-3">
                <div className="mb-2 text-sm font-semibold">{area.label}</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {Object.entries(area.actions).map(([action, label]) => (
                    <Checkbox
                      key={action}
                      label={label}
                      isSelected={(perms[area.resource] ?? []).includes(action)}
                      onChange={(on) => toggle(area.resource, action, on)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RolesCard({ roles, canManage }: { roles: Role[]; canManage: boolean }) {
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const makeDefault = useApiMutation((id: string) => api(`roles/${id}/default`, { method: "POST" }), { invalidate: KEYS, success: "Default role changed" });
  const remove = useApiMutation((id: string) => api(`roles/${id}`, { method: "DELETE" }), { invalidate: KEYS, success: "Role deleted" });

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Roles</h2>
          <p className="mt-1 text-sm text-tertiary">Your own roles, with what each can do. People who join without a role get the default one.</p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="size-4" /> New role
          </Button>
        ) : null}
      </div>
      <ul className="mt-4 divide-y divide-secondary">
        {roles.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold">{r.name}</span>
                {r.isDefault ? (
                  <Badge tone="brand" pill>
                    Default
                  </Badge>
                ) : null}
              </div>
              <div className="truncate text-sm text-tertiary">
                {r.description ? `${r.description} · ` : ""}
                {r.people} {r.people === 1 ? "person" : "people"} · {count(r.permissions)} permissions
              </div>
            </div>
            {canManage ? (
              <div className="flex gap-1">
                {!r.isDefault ? (
                  <Button size="sm" variant="ghost" onClick={() => makeDefault.mutate(r.id)} title="Make this the default role">
                    <Star className="size-4" />
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
                  Edit
                </Button>
                {!r.isDefault ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Delete role"
                    onClick={() => {
                      if (confirm(`Delete ${r.name}? ${r.people ? `${r.people} ${r.people === 1 ? "person goes" : "people go"} back to the default role.` : ""}`)) remove.mutate(r.id);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {editing ? <RoleDialog role={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

function InvitePersonDialog({ roles, me, onClose }: { roles: Role[]; me: Me; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [roleId, setRoleId] = useState(roles.find((r) => r.isDefault)?.id ?? roles[0]?.id ?? "");
  const [admin, setAdmin] = useState(false);
  const [sent, setSent] = useState<{ link: string; emailed: boolean } | null>(null);
  const canMakeAdmins = me.org.managedBy === "operant" && isOrgAdminRole(me.org.roles);
  const invite = useApiMutation(
    () =>
      api<{ link: string; emailed: boolean }>("invitations", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), name: name.trim() || null, roleId: admin ? null : roleId || null, admin }),
      }),
    { invalidate: KEYS, onSuccess: (r) => setSent(r) },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={sent ? `${email.trim()} is invited` : "Invite someone"}
        icon={MailPlus}
        description={
          sent
            ? sent.emailed
              ? "We emailed them a link. They set a password and land in your organization. You can also share the link yourself."
              : "Email isn't set up here, so share this link with them yourself. They set a password and land in your organization."
            : `They get an Operant account (email and password) and join ${me.org.name}. The link works for 7 days.`
        }
        footer={
          sent ? (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setSent(null);
                  setEmail("");
                  setName("");
                }}
              >
                Invite someone else
              </Button>
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button variant="primary" disabled={!email.trim() || invite.isPending} onClick={() => invite.mutate(undefined)}>
                <MailPlus /> {invite.isPending ? "Sending…" : "Send invitation"}
              </Button>
            </>
          )
        }
      >
        {sent ? (
          <div className="flex gap-2">
            <Input value={sent.link} readOnly className="flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={() => void copy(sent.link)}>
              <Copy /> Copy
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <Field label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" autoFocus />
            </Field>
            <Field label="Name (optional)">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </Field>
            {!admin ? (
              <Field label="Role" hint="What they can do in Operant. You can change it any time.">
                <Select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                      {r.isDefault ? " (default)" : ""}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {canMakeAdmins ? (
              <Checkbox label="Make them an admin" hint="Admins can do everything, including managing people and settings." isSelected={admin} onChange={setAdmin} />
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function InvitationsCard() {
  const { data } = useQuery({ queryKey: ["invitations"], queryFn: () => api<{ invitations: Invitation[] }>("invitations") });
  const resend = useApiMutation((id: string) => api<{ link: string; emailed: boolean }>(`invitations/${id}/resend`, { method: "POST" }), {
    invalidate: KEYS,
    onSuccess: (r) => (r.emailed ? toast.success("Sent again with a fresh link") : void copy(r.link, "Email isn't set up here, so the fresh link is copied")),
  });
  const withdraw = useApiMutation((id: string) => api(`invitations/${id}`, { method: "DELETE" }), { invalidate: KEYS, success: "Invitation withdrawn" });
  const list = data?.invitations ?? [];
  if (!list.length) return null;

  return (
    <Card className="p-6">
      <h2 className="text-lg font-bold">Invitations</h2>
      <p className="mt-1 text-sm text-tertiary">Waiting for people to set their password. Links work for 7 days; sending again makes a fresh one.</p>
      <ul className="mt-4 divide-y divide-secondary">
        {list.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 py-3">
            <Avatar name={i.name ?? i.email} className="size-8" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{i.name ?? i.email}</div>
              <div className="truncate text-sm text-tertiary">
                {i.name ? `${i.email} · ` : ""}
                {i.admin ? "Admin" : (i.roleName ?? "Default role")}
                {i.invitedByName ? ` · invited by ${i.invitedByName}` : ""}
              </div>
            </div>
            {i.expired ? <Badge tone="warning">Expired</Badge> : <Badge tone="collab">Invited</Badge>}
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" title="Send again with a fresh link" disabled={resend.isPending} onClick={() => resend.mutate(i.id)}>
                <RotateCw className="size-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                title="Withdraw the invitation"
                onClick={() => {
                  if (confirm(`Withdraw the invitation to ${i.email}? The link stops working.`)) withdraw.mutate(i.id);
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Actions for one person: admin access, a password reset link, taking them out. */
function PersonMenu({ m, me }: { m: Person; me: Me }) {
  const viewerIsAdmin = isOrgAdminRole(me.org.roles);
  const setAdmin = useApiMutation((admin: boolean) => api(`access/${m.id}`, { method: "PATCH", body: JSON.stringify({ admin }) }), {
    invalidate: KEYS,
    success: m.orgRole === "admin" ? `${m.name} is no longer an admin` : `${m.name} is now an admin`,
  });
  const reset = useApiMutation(() => api<{ emailed: boolean }>(`access/${m.id}/reset-password`, { method: "POST" }), {
    invalidate: [],
    onSuccess: (r) =>
      r.emailed ? toast.success(`We emailed ${m.name} a link to set a new password`) : toast.message("Email isn't set up here, so the link was only written to the server log."),
  });
  const remove = useApiMutation(() => api(`access/${m.id}`, { method: "DELETE" }), { invalidate: KEYS, success: `${m.name} was removed` });

  // Operant admins exist only where Operant runs the organization; Webrizen's are set in Webrizen.
  const adminToggle = me.org.managedBy === "operant" && viewerIsAdmin && m.orgRole !== "owner";
  const local = m.auth === "local";
  const canRemove = local && m.orgRole !== "owner" && (m.orgRole !== "admin" || viewerIsAdmin);
  if (!adminToggle && !local) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={`More for ${m.name}`}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {adminToggle ? (
          <DropdownMenuItem onSelect={() => setAdmin.mutate(m.orgRole !== "admin")}>
            {m.orgRole === "admin" ? <ShieldOff /> : <ShieldCheck />}
            {m.orgRole === "admin" ? "Remove admin access" : "Make admin"}
          </DropdownMenuItem>
        ) : null}
        {local ? (
          <DropdownMenuItem onSelect={() => reset.mutate(undefined)}>
            <KeyRound />
            Email a password reset link
          </DropdownMenuItem>
        ) : null}
        {canRemove ? (
          <DropdownMenuItem
            onSelect={() => {
              if (confirm(`Remove ${m.name} from ${me.org.name}? They're signed out of it at once. Their Operant account stays theirs.`)) remove.mutate(undefined);
            }}
          >
            <UserMinus />
            Remove from {me.org.name}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PeopleCard({ roles, me }: { roles: Role[]; me: Me }) {
  const { data, isLoading } = useQuery({ queryKey: ["access"], queryFn: () => api<{ members: Person[] }>("access") });
  const [q, setQ] = useState("");
  const [inviting, setInviting] = useState(false);
  const setRole =useApiMutation(({ id, roleId }: { id: string; roleId: string }) => api(`access/${id}`, { method: "PATCH", body: JSON.stringify({ roleId }) }), {
    invalidate: KEYS,
    success: "Role changed. It applies straight away.",
  });
  const setBlocked = useApiMutation(({ id, blocked }: { id: string; blocked: boolean }) => api(`access/${id}`, { method: "PATCH", body: JSON.stringify({ blocked }) }), {
    invalidate: KEYS,
  });
  const defaultRole = roles.find((r) => r.isDefault);
  const people = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.members ?? []).filter((m) => !needle || m.name.toLowerCase().includes(needle) || m.email.toLowerCase().includes(needle));
  }, [data, q]);

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">People</h2>
          <p className="mt-1 text-sm text-tertiary">
            {me.org.managedBy === "webrizen"
              ? `Everyone in ${me.org.name} on Webrizen can open Operant, and you can invite others with an Operant account. Choose what each person can do, or turn their access off.`
              : "Everyone you invite gets an Operant account. Choose what each person can do, or turn their access off."}
          </p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" className="flex-1 sm:w-48" />
          <Button size="sm" variant="primary" onClick={() => setInviting(true)}>
            <MailPlus /> Invite
          </Button>
        </div>
      </div>
      {inviting ? <InvitePersonDialog roles={roles} me={me} onClose={() => setInviting(false)} /> : null}
      {isLoading ? (
        <Skeleton className="mt-4 h-40" />
      ) : people.length === 0 ? (
        <EmptyState title="No one here yet" description="Invite your team with the Invite button." />
      ) : (
        <ul className="mt-4 divide-y divide-secondary">
          {people.map((m) => {
            const admin = m.orgRole !== "member";
            const self = m.userId === me.user.id;
            return (
              <li key={m.id} className={cn("flex flex-wrap items-center gap-3 py-3", m.status === "blocked" && "opacity-60")}>
                <Avatar name={m.name} src={m.image} className="size-8" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">
                    {m.name}
                    {self ? <span className="text-tertiary"> (you)</span> : null}
                  </div>
                  <div className="truncate text-sm text-tertiary">
                    {m.email}
                    {me.org.managedBy === "webrizen" ? <span className="text-quaternary"> · {m.auth === "local" ? "Email & password" : "Webrizen"}</span> : null}
                  </div>
                </div>
                {admin ? (
                  <Badge tone="brand" pill title={m.auth === "webrizen" ? "Set in Webrizen. Owners and admins can do everything." : "Owners and admins can do everything."}>
                    <ShieldCheck className="mr-1 size-3.5" />
                    {m.orgRole === "owner" ? "Owner" : "Admin"}
                  </Badge>
                ) : (
                  <>
                    {m.status === "blocked" ? <Badge tone="warning">Access off</Badge> : null}
                    <Select
                      aria-label={`Role for ${m.name}`}
                      className="w-44"
                      value={m.roleId ?? defaultRole?.id ?? ""}
                      onChange={(e) => setRole.mutate({ id: m.id, roleId: e.target.value })}
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                          {r.isDefault && !m.roleId ? " (default)" : ""}
                        </option>
                      ))}
                    </Select>
                    {!self ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        title={m.status === "blocked" ? "Turn access back on" : "Turn off their access to Operant"}
                        onClick={() => setBlocked.mutate({ id: m.id, blocked: m.status !== "blocked" })}
                      >
                        {m.status === "blocked" ? <UserCheck className="size-4" /> : <UserX className="size-4" />}
                      </Button>
                    ) : null}
                  </>
                )}
                {!self ? <PersonMenu m={m} me={me} /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function RolesSettingsPage({ me }: { me: Me }) {
  const canManage = can(me.org.permissions, "settings", "manage");
  const { data, isLoading } = useQuery({ queryKey: ["roles"], queryFn: () => api<{ roles: Role[] }>("roles") });

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 sm:p-8">
      <PageHeader
        title="Roles & access"
        description={
          me.org.managedBy === "webrizen"
            ? "Who can do what in Operant. People join through Webrizen, or with an Operant account you invite them to; everything about their access here is up to you."
            : "Who can do what in Operant. Invite your team, give each person a role, and turn access off when someone leaves."
        }
      />
      {isLoading || !data ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <RolesCard roles={data.roles} canManage={canManage} />
          {canManage ? <PeopleCard roles={data.roles} me={me} /> : null}
          {canManage ? <InvitationsCard /> : null}
        </>
      )}
    </div>
  );
}
