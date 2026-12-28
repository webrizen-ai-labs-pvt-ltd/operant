import { type Db, employees, invitations, localTokens, localUsers, members, orgSettings, orgs, pendingRoles, roles } from "@operant/db";
import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { ApiDeps } from "../context.ts";
import { seedOrgDefaults } from "../defaults.ts";
import { sendAsOrg } from "../email/org-mail.ts";
import { deliver, type MailResult, renderEmail } from "../finance/email.ts";
import { clearPendingRoles, memberRoleColumns } from "../roles.ts";
import { randomToken, sha256Hex } from "../secrets.ts";

/*
 * Operant accounts (email and password) and the organizations they belong to. An account is
 * one per email; each organization it can open is a members row with auth = "local".
 */

export const INVITE_DAYS = 7;
export const RESET_MINUTES = 60;

export const appLink = (deps: ApiDeps, path: string) => `${deps.appUrl.replace(/\/$/, "")}${path}`;

export async function findAccount(db: Db, email: string) {
  const [row] = await db
    .select()
    .from(localUsers)
    .where(sql`lower(${localUsers.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);
  return row ?? null;
}

/** Whether Operant manages this organization itself (no Webrizen organization behind it). */
export async function orgManagedByOperant(db: Db, orgId: string) {
  const [row] = await db.select({ externalId: orgs.externalId }).from(orgs).where(eq(orgs.id, orgId)).limit(1);
  return Boolean(row && row.externalId === null);
}

function slugify(name: string) {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "org";
}

/** A new organization run by Operant, with the account as its owner. */
export async function createOrganization(db: Db, input: { name: string; owner: { id: string; email: string; name: string } }) {
  const base = slugify(input.name);
  let org: { id: string; name: string; slug: string } | undefined;
  // Slugs are unique across Webrizen and Operant organizations; a short suffix keeps them apart.
  for (let i = 0; !org && i < 5; i++) {
    const slug = `${base}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4) || "x"}`;
    [org] = await db.insert(orgs).values({ name: input.name, slug }).onConflictDoNothing().returning({ id: orgs.id, name: orgs.name, slug: orgs.slug });
  }
  if (!org) throw new Error("Couldn't pick an address for the organization");
  await db.insert(orgSettings).values({ orgId: org.id }).onConflictDoNothing();
  await seedOrgDefaults(db, org.id);
  await db.insert(members).values({
    orgId: org.id,
    userId: input.owner.id,
    email: input.owner.email,
    name: input.owner.name,
    roles: ["owner"],
    auth: "local",
    lastSeenAt: new Date(),
  });
  return org;
}

/** Put an account in an organization (or back in it), with a role or as an admin. */
export async function addLocalMember(
  db: Db,
  input: { orgId: string; user: { id: string; email: string; name: string }; roleId: string | null; admin: boolean },
) {
  // Roles ticked for this email in Roles & access come before the one on the invitation.
  const [ticked] = await db
    .select({ roleIds: pendingRoles.roleIds })
    .from(pendingRoles)
    .where(and(eq(pendingRoles.orgId, input.orgId), eq(pendingRoles.email, input.user.email.toLowerCase())));
  const values = {
    email: input.user.email,
    name: input.user.name,
    roles: input.admin ? ["admin"] : [],
    ...memberRoleColumns(input.admin ? [] : (ticked?.roleIds ?? (input.roleId ? [input.roleId] : []))),
    status: "active" as const,
    auth: "local" as const,
    lastSeenAt: new Date(),
  };
  await db
    .insert(members)
    .values({ orgId: input.orgId, userId: input.user.id, ...values })
    .onConflictDoUpdate({ target: [members.orgId, members.userId], set: { ...values, updatedAt: new Date() } });
  await clearPendingRoles(db, input.orgId, [input.user.email]);
}

/** The organizations an account can open, newest membership last. */
export async function accountOrgs(db: Db, userId: string) {
  const roleNames = sql<string | null>`(select string_agg(r.name, ', ' order by r.position) from roles r where r.id = ${members.roleId} or r.id = any(${members.extraRoleIds}))`;
  return db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug, logo: orgs.logo, status: members.status, roles: members.roles, roleName: roleNames })
    .from(members)
    .innerJoin(orgs, eq(orgs.id, members.orgId))
    .where(and(eq(members.userId, userId), eq(members.auth, "local"), inArray(members.status, ["active", "blocked"])))
    .orderBy(asc(members.createdAt));
}

/** Where to land after signing in: the last organization they used, else their first one. */
export async function pickOrg(db: Db, user: { id: string; lastOrgId: string | null }) {
  const list = (await accountOrgs(db, user.id)).filter((o) => o.status === "active");
  return list.find((o) => o.id === user.lastOrgId)?.id ?? list[0]?.id ?? null;
}

/** An open invitation by its link token. */
export async function openInvitation(db: Db, token: string) {
  const [row] = await db
    .select({
      id: invitations.id,
      orgId: invitations.orgId,
      orgName: orgs.name,
      email: invitations.email,
      name: invitations.name,
      roleId: invitations.roleId,
      admin: invitations.admin,
      invitedBy: invitations.invitedBy,
    })
    .from(invitations)
    .innerJoin(orgs, eq(orgs.id, invitations.orgId))
    .where(
      and(
        eq(invitations.tokenHash, await sha256Hex(token)),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Someone already in the organization with this email, signing in either way. */
export async function memberWithEmail(db: Db, orgId: string, email: string) {
  const [row] = await db
    .select({ id: members.id, status: members.status, auth: members.auth })
    .from(members)
    .where(and(eq(members.orgId, orgId), sql`lower(${members.email}) = ${email.toLowerCase()}`, inArray(members.status, ["active", "blocked"])))
    .orderBy(desc(members.updatedAt))
    .limit(1);
  return row ?? null;
}

export interface InviteInput {
  orgId: string;
  orgName: string;
  email: string;
  name?: string | null;
  roleId: string | null;
  admin: boolean;
  inviter: { id: string; name: string };
}

/**
 * Invite someone to the organization with an Operant account. Replaces any open invitation for
 * the same email. Returns the link too, so it can be shared another way.
 */
export async function sendInvitation(deps: ApiDeps, input: InviteInput): Promise<{ id: string; link: string; expiresAt: Date; mail: MailResult }> {
  const email = input.email.trim().toLowerCase();
  const token = randomToken();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  await deps.db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(and(eq(invitations.orgId, input.orgId), sql`lower(${invitations.email}) = ${email}`, isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
  const [row] = await deps.db
    .insert(invitations)
    .values({
      orgId: input.orgId,
      email,
      name: input.name?.trim() || null,
      roleId: input.roleId,
      admin: input.admin,
      invitedBy: input.inviter.id,
      tokenHash: await sha256Hex(token),
      expiresAt,
    })
    .returning({ id: invitations.id });
  const link = appLink(deps, `/accept-invite?token=${token}`);
  const mail = await emailInvitation(deps, { orgId: input.orgId, orgName: input.orgName, to: email, name: input.name ?? null, inviterName: input.inviter.name, link });
  return { id: row!.id, link, expiresAt, mail };
}

/** "5 January 2027" */
const longDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** What their HR record says about a new joiner, for a welcome rather than a bare invitation. */
async function joinerDetails(db: Db, orgId: string, email: string) {
  const manager = alias(employees, "manager");
  const [row] = await db
    .select({ fullName: employees.fullName, jobTitle: employees.jobTitle, joinDate: employees.joinDate, managerName: manager.fullName })
    .from(employees)
    .leftJoin(manager, eq(manager.id, employees.managerId))
    .where(and(eq(employees.orgId, orgId), sql`lower(${employees.workEmail}) = ${email.toLowerCase()}`, sql`${employees.status} <> 'offboarded'`))
    .limit(1);
  return row ?? null;
}

export async function emailInvitation(deps: ApiDeps, i: { orgId: string; orgName: string; to: string; name: string | null; inviterName: string; link: string }) {
  const hasAccount = Boolean(await findAccount(deps.db, i.to));
  const joiner = await joinerDetails(deps.db, i.orgId, i.to);
  const name = i.name ?? joiner?.fullName ?? null;
  const action = hasAccount ? "Sign in with your Operant account to join." : "Set a password to create your account.";
  const today = new Date().toISOString().slice(0, 10);
  const starting = joiner?.joinDate && joiner.joinDate >= today;

  const { html, text } = joiner
    ? renderEmail({
        greeting: name ? `Hi ${name.split(" ")[0]},` : "Hello,",
        lead: `Welcome to ${i.orgName}! ${i.inviterName} has set you up on Operant, where the team runs its people, work and finance. ${action} Your first-week checklist will be waiting for you. The link works for ${INVITE_DAYS} days.`,
        rows: [
          ...(joiner.joinDate ? ([[starting ? "You start on" : "Joined", longDate(joiner.joinDate)]] as [string, string][]) : []),
          ...(joiner.jobTitle ? ([["Role", joiner.jobTitle]] as [string, string][]) : []),
          ...(joiner.managerName ? ([["Your manager", joiner.managerName]] as [string, string][]) : []),
        ],
        cta: { label: hasAccount ? `Join ${i.orgName}` : "Set your password", href: i.link },
        signOff: i.orgName,
        footnote: "If you weren't expecting this, you can ignore it.",
      })
    : renderEmail({
        greeting: name ? `Hi ${name.split(" ")[0]},` : "Hello,",
        lead: `${i.inviterName} invited you to ${i.orgName} on Operant, where the team runs its people, work and finance. ${action} The invitation works for ${INVITE_DAYS} days.`,
        cta: { label: `Join ${i.orgName}`, href: i.link },
        signOff: "Operant",
        footnote: "If you weren't expecting this, you can ignore it.",
      });
  const subject = joiner ? `Welcome to ${i.orgName}: set up your Operant account` : `${i.inviterName} invited you to ${i.orgName} on Operant`;
  return sendAsOrg(deps, i.orgId, { to: i.to, subject, html, text });
}

/** Email a password reset link. Rate limited to one a minute per account. */
export async function sendPasswordReset(deps: ApiDeps, user: { id: string; email: string; name: string }, opts: { byAdmin?: string } = {}) {
  const [recent] = await deps.db
    .select({ id: localTokens.id })
    .from(localTokens)
    .where(and(eq(localTokens.purpose, "reset_password"), eq(localTokens.userId, user.id), gt(localTokens.createdAt, new Date(Date.now() - 60_000))))
    .limit(1);
  if (recent) return { sent: false as const, reason: "recent" as const };
  const token = randomToken();
  await deps.db.insert(localTokens).values({
    purpose: "reset_password",
    email: user.email,
    userId: user.id,
    tokenHash: await sha256Hex(token),
    expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000),
  });
  const { html, text } = renderEmail({
    greeting: `Hi ${user.name.split(" ")[0]},`,
    lead: opts.byAdmin
      ? `${opts.byAdmin} asked Operant to send you a link to set a new password. It works for ${RESET_MINUTES} minutes.`
      : `Someone (hopefully you) asked to reset the password for your Operant account. The link works for ${RESET_MINUTES} minutes. If it wasn't you, you can ignore this email: your password stays the same.`,
    cta: { label: "Set a new password", href: appLink(deps, `/reset-password?token=${token}`) },
    signOff: "Operant",
  });
  return deliver(deps.mailer, { to: user.email, subject: "Reset your Operant password", html, text });
}
