import { cleanPermissions, isOrgAdminRole, PERMISSIONS } from "@operant/core";
import { employees, members, orgSettings, pendingRoles, roles } from "@operant/db";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { audit } from "../audit.ts";
import type { AppEnv } from "../context.ts";
import { notFound } from "../helpers.ts";
import { requirePermission } from "../middleware.ts";
import { pickLead, projectLeads } from "../quote-projects.ts";
import { ensureOrgRoles, memberRoleColumns, orderedRoles, pendingPeople } from "../roles.ts";
import { orgManagedByOperant } from "../accounts/service.ts";
import { validate } from "../validate.ts";

/*
 * Settings → Roles & access. Each organization defines its own roles (a name and what it can
 * do) and gives one to each person. Organization owners and admins come from Webrizen and can
 * always do everything.
 */

const roleInput = z.object({
  name: z.string().trim().min(1, "Give the role a name").max(60),
  description: z.string().trim().max(240).nullish(),
  permissions: z.record(z.string(), z.array(z.string())),
});

function keyFor(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "role"
  );
}

type Db = AppEnv["Variables"]["deps"]["db"];

async function roleIn(db: Db, orgId: string, id: string) {
  const [row] = await db.select().from(roles).where(and(eq(roles.orgId, orgId), eq(roles.id, id))).limit(1);
  if (!row) notFound("Role not found");
  return row;
}

async function uniqueKey(db: Db, orgId: string, name: string) {
  const base = keyFor(name);
  const taken = new Set((await db.select({ key: roles.key }).from(roles).where(eq(roles.orgId, orgId))).map((r) => r.key));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

const roleList = z.array(z.uuid()).max(50);

/** The given roles, once each and in the organization's order; refuses any it doesn't have. */
async function rolesIn(db: Db, orgId: string, ids: string[]) {
  const found = await orderedRoles(db, orgId, ids);
  if (found.length !== new Set(ids).size) throw new HTTPException(422, { message: "One of those roles doesn't exist any more." });
  return found;
}

export const roleRoutes = new Hono<AppEnv>()
  /** Every role with how many people have it, plus the permission catalogue for the editor. */
  .get("/roles", async (c) => {
    const { db } = c.get("deps");
    const org = c.get("org");
    await ensureOrgRoles(db, org.id);
    const [rows, holders] = await Promise.all([
      db.select().from(roles).where(eq(roles.orgId, org.id)).orderBy(asc(roles.position), asc(roles.name)),
      db
        .select({ roleId: members.roleId, extra: members.extraRoleIds })
        .from(members)
        .where(and(eq(members.orgId, org.id), eq(members.status, "active"), sql`not (${members.roles} && array['owner','admin']::text[])`)),
    ]);
    // Someone with several roles counts in each; someone with none counts in the default role.
    const holds = (m: (typeof holders)[number], r: (typeof rows)[number]) => (m.roleId || m.extra.length ? m.roleId === r.id || m.extra.includes(r.id) : r.isDefault);
    return c.json({
      roles: rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        permissions: r.permissions,
        isDefault: r.isDefault,
        people: holders.filter((m) => holds(m, r)).length,
      })),
      catalogue: PERMISSIONS,
    });
  })

  .post("/roles", requirePermission("settings", "manage"), validate("json", roleInput), async (c) => {
    const { db } = c.get("deps");
    const org = c.get("org");
    const v = c.req.valid("json");
    const [{ max } = { max: 0 }] = await db.select({ max: sql<number>`coalesce(max(${roles.position}), -1)::int` }).from(roles).where(eq(roles.orgId, org.id));
    const [row] = await db
      .insert(roles)
      .values({
        orgId: org.id,
        key: await uniqueKey(db, org.id, v.name),
        name: v.name,
        description: v.description ?? null,
        permissions: cleanPermissions(v.permissions),
        position: Number(max) + 1,
      })
      .returning({ id: roles.id });
    await audit(c, "role.created", { type: "role", id: row!.id }, { name: v.name });
    return c.json({ id: row!.id }, 201);
  })

  .patch("/roles/:id", requirePermission("settings", "manage"), validate("json", roleInput.partial()), async (c) => {
    const { db } = c.get("deps");
    const org = c.get("org");
    const role = await roleIn(db, org.id, c.req.param("id"));
    const v = c.req.valid("json");
    await db
      .update(roles)
      .set({
        ...(v.name !== undefined ? { name: v.name } : {}),
        ...(v.description !== undefined ? { description: v.description ?? null } : {}),
        ...(v.permissions !== undefined ? { permissions: cleanPermissions(v.permissions) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(roles.id, role.id));
    await audit(c, "role.updated", { type: "role", id: role.id }, { fields: Object.keys(v) });
    return c.json({ ok: true });
  })

  /** New people (and anyone without a role) get the default role. */
  .post("/roles/:id/default", requirePermission("settings", "manage"), async (c) => {
    const { db } = c.get("deps");
    const org = c.get("org");
    const role = await roleIn(db, org.id, c.req.param("id"));
    await db.transaction(async (tx) => {
      await tx.update(roles).set({ isDefault: false }).where(eq(roles.orgId, org.id));
      await tx.update(roles).set({ isDefault: true }).where(eq(roles.id, role.id));
    });
    await audit(c, "role.made_default", { type: "role", id: role.id }, { name: role.name });
    return c.json({ ok: true });
  })

  /** People who had the role fall back to the default role. */
  .delete("/roles/:id", requirePermission("settings", "manage"), async (c) => {
    const { db } = c.get("deps");
    const org = c.get("org");
    const role = await roleIn(db, org.id, c.req.param("id"));
    if (role.isDefault) throw new HTTPException(409, { message: "This is the default role. Make another role the default first." });
    await db.transaction(async (tx) => {
      // The foreign key clears members.role_id; the lists are ours to tidy.
      await tx.update(members).set({ extraRoleIds: sql`array_remove(${members.extraRoleIds}, ${role.id}::uuid)` }).where(and(eq(members.orgId, org.id), sql`${role.id}::uuid = any(${members.extraRoleIds})`));
      await tx.update(pendingRoles).set({ roleIds: sql`array_remove(${pendingRoles.roleIds}, ${role.id}::uuid)` }).where(and(eq(pendingRoles.orgId, org.id), sql`${role.id}::uuid = any(${pendingRoles.roleIds})`));
      await tx.delete(roles).where(eq(roles.id, role.id));
    });
    await audit(c, "role.deleted", { type: "role", id: role.id }, { name: role.name });
    return c.json({ ok: true });
  })

  /** Everyone in the organization, with their roles and whether Operant access is on; and emails that haven't joined yet. */
  .get("/access", requirePermission("settings", "manage"), async (c) => {
    const { db } = c.get("deps");
    const org = c.get("org");
    const rows = await db
      .select({
        id: members.id,
        userId: members.userId,
        name: members.name,
        email: members.email,
        image: members.image,
        roles: members.roles,
        roleId: members.roleId,
        extraRoleIds: members.extraRoleIds,
        status: members.status,
        auth: members.auth,
        lastSeenAt: members.lastSeenAt,
      })
      .from(members)
      .where(and(eq(members.orgId, org.id), inArray(members.status, ["active", "blocked"])))
      .orderBy(members.name)
      .limit(2000);
    return c.json({
      members: rows.map(({ roleId, extraRoleIds, ...m }) => ({
        ...m,
        /** Empty means the default role. */
        roleIds: roleId ? [roleId, ...extraRoleIds] : extraRoleIds,
        orgRole: m.roles.includes("owner") ? "owner" : m.roles.includes("admin") ? "admin" : "member",
      })),
      pending: await pendingPeople(db, org.id),
    });
  })

  /** Tick roles for an email that hasn't joined yet; they apply when that person first signs in. */
  .put(
    "/access/pending",
    requirePermission("settings", "manage"),
    validate("json", z.object({ email: z.email().transform((e) => e.toLowerCase()), roleIds: roleList })),
    async (c) => {
      const { db } = c.get("deps");
      const org = c.get("org");
      const v = c.req.valid("json");
      if (!(await pendingPeople(db, org.id)).some((p) => p.email === v.email)) {
        throw new HTTPException(404, { message: "That email isn't waiting to join. Refresh the page and try again." });
      }
      const roleIds = await rolesIn(db, org.id, v.roleIds);
      await db
        .insert(pendingRoles)
        .values({ orgId: org.id, email: v.email, roleIds })
        .onConflictDoUpdate({ target: [pendingRoles.orgId, pendingRoles.email], set: { roleIds, updatedAt: new Date() } });
      await audit(c, "member.role_changed", { type: "invitation", id: v.email }, { email: v.email, roleIds });
      return c.json({ ok: true });
    },
  )

  .patch(
    "/access/:memberId",
    requirePermission("settings", "manage"),
    validate("json", z.object({ roleIds: roleList.optional(), roleId: z.uuid().nullable().optional(), blocked: z.boolean().optional(), admin: z.boolean().optional() })),
    async (c) => {
      const { db } = c.get("deps");
      const org = c.get("org");
      const viewer = c.get("viewer")!;
      const v = c.req.valid("json");
      const [m] = await db
        .select({ id: members.id, userId: members.userId, email: members.email, roles: members.roles, status: members.status, auth: members.auth })
        .from(members)
        .where(and(eq(members.orgId, org.id), eq(members.id, c.req.param("memberId"))))
        .limit(1);
      if (!m) notFound("Person not found");
      const self = m.userId === viewer.userId;
      const operantOrg = await orgManagedByOperant(db, org.id);

      if (v.admin !== undefined) {
        // Only organizations Operant runs itself have Operant admins; Webrizen's come from Webrizen.
        if (!operantOrg) throw new HTTPException(409, { message: "Admins for this organization are set in Webrizen." });
        if (!isOrgAdminRole(viewer.org?.roles ?? [])) throw new HTTPException(403, { message: "Only the owner and admins can change who is an admin." });
        if (self) throw new HTTPException(409, { message: "You can't change your own admin access." });
        if (m.roles.includes("owner")) throw new HTTPException(409, { message: "The owner always has full access." });
        if (m.status === "removed") throw new HTTPException(409, { message: "They've left the organization." });
      } else if (isOrgAdminRole(m.roles)) {
        throw new HTTPException(409, {
          message: operantOrg
            ? "Owners and admins can do everything in Operant. Remove their admin access first."
            : "Owners and admins can do everything in Operant. Change their organization role in Webrizen.",
        });
      }
      // roleIds: everything they hold. roleId: just that one role.
      const wanted = v.roleIds ?? (v.roleId !== undefined ? (v.roleId ? [v.roleId] : []) : undefined);
      const roleIds = wanted && (await rolesIn(db, org.id, wanted));
      if (v.blocked !== undefined) {
        if (self) throw new HTTPException(409, { message: "You can't turn off your own access." });
        if (m.status === "removed") throw new HTTPException(409, { message: "They've left the organization." });
      }
      await db
        .update(members)
        .set({
          ...(roleIds ? memberRoleColumns(roleIds) : {}),
          ...(v.blocked !== undefined ? { status: v.blocked ? ("blocked" as const) : ("active" as const) } : {}),
          ...(v.admin !== undefined ? { roles: v.admin ? ["admin"] : [] } : {}),
          updatedAt: new Date(),
        })
        .where(eq(members.id, m.id));
      if (roleIds) await audit(c, "member.role_changed", { type: "member", id: m.id }, { email: m.email, roleIds });
      if (v.blocked !== undefined) await audit(c, v.blocked ? "member.blocked" : "member.unblocked", { type: "member", id: m.id }, { email: m.email });
      if (v.admin !== undefined) await audit(c, v.admin ? "member.made_admin" : "member.admin_removed", { type: "member", id: m.id }, { email: m.email });
      return c.json({ ok: true });
    },
  )

  /* ---------------- Project leads: who gets work from accepted quotations ---------------- */

  // Anyone can see the list (and whether it's set up); creating a quotation warns when it's empty.
  .get("/project-leads", async (c) => {
    const leads = await projectLeads(c.get("deps").db, c.get("org").id);
    const next = pickLead(leads);
    return c.json({ leads: leads.map(({ userId: _, ...l }) => l), next: next ? { employeeId: next.employeeId, name: next.name } : null });
  })

  .put(
    "/project-leads",
    requirePermission("settings", "manage"),
    validate("json", z.object({ employeeIds: z.array(z.uuid()).max(50, "Up to 50 people") })),
    async (c) => {
      const { db } = c.get("deps");
      const org = c.get("org");
      const { employeeIds } = c.req.valid("json");
      if (new Set(employeeIds).size !== employeeIds.length) throw new HTTPException(422, { message: "Someone is on the list twice" });
      if (employeeIds.length) {
        const found = await db
          .select({ id: employees.id })
          .from(employees)
          .where(and(eq(employees.orgId, org.id), inArray(employees.id, employeeIds), ne(employees.status, "offboarded")));
        if (found.length !== employeeIds.length) throw new HTTPException(422, { message: "Pick people who are with the organization" });
      }
      await db
        .insert(orgSettings)
        .values({ orgId: org.id, projectLeadIds: employeeIds })
        .onConflictDoUpdate({ target: orgSettings.orgId, set: { projectLeadIds: employeeIds, updatedAt: new Date() } });
      await audit(c, "settings.project_leads_changed", { type: "org", id: org.id }, { count: employeeIds.length });
      return c.json({ ok: true });
    },
  );
