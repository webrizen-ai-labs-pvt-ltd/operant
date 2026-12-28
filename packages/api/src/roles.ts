import { type PermissionSet, STARTER_ROLES } from "@operant/core";
import { type Db, employees, invitations, members, pendingRoles, roles } from "@operant/db";
import { and, asc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";

/*
 * Each organization's own roles. Owners and admins (from Webrizen) can do everything; everyone
 * else has one or more Operant roles, whose permissions add up, or the organization's default role
 * until someone picks one.
 */

/** Give an organization the starter roles if it has none yet. Idempotent. */
export async function ensureOrgRoles(db: Db, orgId: string) {
  const [any] = await db.select({ id: roles.id }).from(roles).where(eq(roles.orgId, orgId)).limit(1);
  if (any) return;
  await db
    .insert(roles)
    .values(
      STARTER_ROLES.map((r, i) => ({
        orgId,
        key: r.key,
        name: r.name,
        description: r.description,
        permissions: r.permissions as Record<string, string[]>,
        isDefault: Boolean(r.isDefault),
        position: i,
      })),
    )
    .onConflictDoNothing();
}

/** The organization's default role (seeding the starter roles first if needed). */
export async function defaultRole(db: Db, orgId: string) {
  const find = () =>
    db
      .select({ id: roles.id, name: roles.name, permissions: roles.permissions })
      .from(roles)
      .where(eq(roles.orgId, orgId))
      .orderBy(sql`${roles.isDefault} desc`, asc(roles.position))
      .limit(1);
  let [row] = await find();
  if (!row) {
    await ensureOrgRoles(db, orgId);
    [row] = await find();
  }
  return row ?? null;
}

/** Everything several roles allow, together. */
function combine(list: PermissionSet[]): PermissionSet {
  const out: Record<string, string[]> = {};
  for (const p of list) for (const [resource, actions] of Object.entries(p)) out[resource] = [...new Set([...(out[resource] ?? []), ...(actions ?? [])])];
  return out;
}

/** The roles (names and combined permissions) a non-admin member has right now. */
export async function memberRole(db: Db, orgId: string, userId: string): Promise<{ name: string; permissions: PermissionSet } | null> {
  const rows = await db
    .select({ name: roles.name, permissions: roles.permissions })
    .from(members)
    .innerJoin(roles, and(eq(roles.orgId, members.orgId), sql`(${roles.id} = ${members.roleId} or ${roles.id} = any(${members.extraRoleIds}))`))
    .where(and(eq(members.orgId, orgId), eq(members.userId, userId)))
    .orderBy(asc(roles.position), asc(roles.name));
  if (!rows.length) return defaultRole(db, orgId);
  return { name: rows.map((r) => r.name).join(", "), permissions: combine(rows.map((r) => r.permissions)) };
}

/** How a list of roles is stored on a member: the first one, then the rest. */
export const memberRoleColumns = (ids: string[]) => ({ roleId: ids[0] ?? null, extraRoleIds: ids.slice(1) });

/** Check that every id is one of the organization's roles; returns them once each, in the organization's order. */
export async function orderedRoles(db: Db, orgId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await db.select({ id: roles.id }).from(roles).where(and(eq(roles.orgId, orgId), inArray(roles.id, ids))).orderBy(asc(roles.position), asc(roles.name));
  return rows.map((r) => r.id);
}

/**
 * The roles new members start with, by email: the ones ticked for that email in Roles & access,
 * else the one chosen when they were invited from People.
 */
export async function startingRoles(db: Db, orgId: string) {
  const start = new Map([...(await invitedRoles(db, orgId))].map(([email, id]) => [email, [id]]));
  for (const p of await db.select().from(pendingRoles).where(eq(pendingRoles.orgId, orgId))) start.set(p.email, p.roleIds);
  return start;
}

/** The ticked roles moved onto the member (or no longer apply), so forget them for this email. */
export async function clearPendingRoles(db: Pick<Db, "delete">, orgId: string, emails: string[]) {
  if (!emails.length) return;
  await db.delete(pendingRoles).where(and(eq(pendingRoles.orgId, orgId), inArray(pendingRoles.email, emails.map((e) => e.toLowerCase()))));
}

/** Inviting someone whose roles were already ticked adds the invitation's role to those, so neither choice is lost. */
export async function addToPendingRoles(db: Db, orgId: string, email: string, roleId: string | null) {
  if (!roleId) return;
  await db
    .update(pendingRoles)
    .set({ roleIds: sql`array_append(${pendingRoles.roleIds}, ${roleId}::uuid)`, updatedAt: new Date() })
    .where(and(eq(pendingRoles.orgId, orgId), eq(pendingRoles.email, email.toLowerCase()), sql`not (${roleId}::uuid = any(${pendingRoles.roleIds}))`));
}

export interface PendingPerson {
  email: string;
  name: string;
  /** Empty means they'll get the default role. */
  roleIds: string[];
  invited: boolean;
}

/** Emails Operant knows but that haven't joined yet: from HR records and open invitations, with the roles waiting for them. */
export async function pendingPeople(db: Db, orgId: string): Promise<PendingPerson[]> {
  const [records, invites, joined, ticked] = await Promise.all([
    db
      .select({ email: employees.workEmail, name: employees.fullName, invitedAt: employees.invitedAt })
      .from(employees)
      .where(and(eq(employees.orgId, orgId), isNotNull(employees.workEmail), isNull(employees.memberId), ne(employees.status, "offboarded"))),
    db
      .select({ email: invitations.email, name: invitations.name, roleId: invitations.roleId })
      .from(invitations)
      .where(and(eq(invitations.orgId, orgId), eq(invitations.admin, false), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      .orderBy(asc(invitations.createdAt)),
    db.select({ email: members.email, status: members.status }).from(members).where(eq(members.orgId, orgId)),
    startingRoles(db, orgId),
  ]);
  const anyMember = new Set(joined.map((m) => m.email.toLowerCase()));
  const inOrg = new Set(joined.filter((m) => m.status !== "removed").map((m) => m.email.toLowerCase()));
  const people = new Map<string, PendingPerson>();
  for (const r of records) {
    const email = r.email!.toLowerCase();
    if (!anyMember.has(email)) people.set(email, { email, name: r.name, roleIds: ticked.get(email) ?? [], invited: Boolean(r.invitedAt) });
  }
  for (const i of invites) {
    const email = i.email.toLowerCase();
    if (inOrg.has(email)) continue;
    people.set(email, { email, name: people.get(email)?.name ?? i.name ?? email, roleIds: ticked.get(email) ?? (i.roleId ? [i.roleId] : []), invited: true });
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Roles chosen when inviting people from Operant, by email: they apply when that person first
 * shows up as a member. Only roles that still exist count.
 */
export async function invitedRoles(db: Db, orgId: string) {
  const rows = await db
    .select({ email: sql<string>`lower(${employees.workEmail})`, roleId: roles.id })
    .from(employees)
    .innerJoin(roles, and(eq(roles.orgId, employees.orgId), sql`${roles.id}::text = ${employees.invitedRole}`))
    .where(and(eq(employees.orgId, orgId), isNotNull(employees.workEmail), isNotNull(employees.invitedRole)));
  return new Map(rows.map((r) => [r.email, r.roleId]));
}
