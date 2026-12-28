import { isOrgAdminRole } from "@operant/core";
import { invitations, localSessions, localUsers, members, roles } from "@operant/db";
import { addToPendingRoles } from "../roles.ts";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { emailSchema } from "../accounts/password.ts";
import { appLink, emailInvitation, INVITE_DAYS, memberWithEmail, orgManagedByOperant, sendInvitation, sendPasswordReset } from "../accounts/service.ts";
import { audit } from "../audit.ts";
import type { AppEnv } from "../context.ts";
import { notFound } from "../helpers.ts";
import { requirePermission } from "../middleware.ts";
import { randomToken, sha256Hex } from "../secrets.ts";
import { validate } from "../validate.ts";

/*
 * Settings → Roles & access, for people with Operant accounts (email and password): invitations,
 * password resets and taking someone out of the organization. Webrizen members are managed in
 * Webrizen; this works next to them in any organization.
 */

type Db = AppEnv["Variables"]["deps"]["db"];

async function checkRole(db: Db, orgId: string, roleId: string | null | undefined) {
  if (!roleId) return null;
  const [r] = await db.select({ id: roles.id }).from(roles).where(and(eq(roles.orgId, orgId), eq(roles.id, roleId))).limit(1);
  if (!r) throw new HTTPException(422, { message: "That role doesn't exist any more." });
  return r.id;
}

async function localMember(db: Db, orgId: string, memberId: string) {
  const [m] = await db
    .select({ id: members.id, userId: members.userId, email: members.email, name: members.name, roles: members.roles, status: members.status, auth: members.auth })
    .from(members)
    .where(and(eq(members.orgId, orgId), eq(members.id, memberId)))
    .limit(1);
  if (!m) notFound("Person not found");
  if (m.auth !== "local") throw new HTTPException(409, { message: "They sign in with Webrizen, so their account is managed there." });
  return m;
}

export const userRoutes = new Hono<AppEnv>()
  /** Open invitations (not yet accepted or withdrawn), newest first. */
  .get("/invitations", requirePermission("settings", "manage"), async (c) => {
    const { db } = c.get("deps");
    const rows = await db
      .select({
        id: invitations.id,
        email: invitations.email,
        name: invitations.name,
        roleId: invitations.roleId,
        roleName: roles.name,
        admin: invitations.admin,
        expiresAt: invitations.expiresAt,
        createdAt: invitations.createdAt,
        invitedByName: members.name,
      })
      .from(invitations)
      .leftJoin(roles, eq(roles.id, invitations.roleId))
      .leftJoin(members, and(eq(members.orgId, invitations.orgId), eq(members.userId, invitations.invitedBy)))
      .where(and(eq(invitations.orgId, c.get("org").id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      .orderBy(desc(invitations.createdAt))
      .limit(500);
    return c.json({ invitations: rows.map((r) => ({ ...r, expired: r.expiresAt < new Date() })) });
  })

  .post(
    "/invitations",
    requirePermission("settings", "manage"),
    validate(
      "json",
      z.object({
        email: emailSchema,
        name: z.string().trim().max(120).nullish(),
        /** One of the organization's roles; left out for the default role. */
        roleId: z.uuid().nullish(),
        admin: z.boolean().default(false),
      }),
    ),
    async (c) => {
      const deps = c.get("deps");
      const org = c.get("org");
      const viewer = c.get("viewer")!;
      const v = c.req.valid("json");
      if (v.admin) {
        if (!(await orgManagedByOperant(deps.db, org.id))) throw new HTTPException(409, { message: "Admins for this organization are set in Webrizen." });
        if (!isOrgAdminRole(viewer.org?.roles ?? [])) throw new HTTPException(403, { message: "Only the owner and admins can invite admins." });
      }
      const existing = await memberWithEmail(deps.db, org.id, v.email);
      if (existing) {
        throw new HTTPException(409, {
          message: existing.status === "blocked" ? `${v.email} is in ${org.name}, with access turned off. Turn it back on instead.` : `${v.email} is already in ${org.name}.`,
        });
      }
      const roleId = v.admin ? null : await checkRole(deps.db, org.id, v.roleId);
      const result = await sendInvitation(deps, {
        orgId: org.id,
        orgName: org.name,
        email: v.email,
        name: v.name,
        roleId,
        admin: v.admin,
        inviter: { id: viewer.userId, name: viewer.name },
      });
      await addToPendingRoles(deps.db, org.id, v.email, roleId);
      await audit(c, "member.invited", { type: "invitation", id: result.id }, { email: v.email, admin: v.admin, roleId });
      return c.json({ id: result.id, link: result.link, expiresAt: result.expiresAt, emailed: result.mail.sent }, 201);
    },
  )

  /** A fresh link (the old one stops working), emailed again. */
  .post("/invitations/:id/resend", requirePermission("settings", "manage"), async (c) => {
    const deps = c.get("deps");
    const org = c.get("org");
    const token = randomToken();
    const [row] = await deps.db
      .update(invitations)
      .set({ tokenHash: await sha256Hex(token), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000), createdAt: new Date() })
      .where(and(eq(invitations.orgId, org.id), eq(invitations.id, c.req.param("id")), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      .returning({ id: invitations.id, email: invitations.email, name: invitations.name, expiresAt: invitations.expiresAt });
    if (!row) notFound("Invitation not found");
    const link = appLink(deps, `/accept-invite?token=${token}`);
    const mail = await emailInvitation(deps, { orgId: org.id, orgName: org.name, to: row.email, name: row.name, inviterName: c.get("viewer")!.name, link });
    await audit(c, "member.invite_resent", { type: "invitation", id: row.id }, { email: row.email });
    return c.json({ link, expiresAt: row.expiresAt, emailed: mail.sent });
  })

  .delete("/invitations/:id", requirePermission("settings", "manage"), async (c) => {
    const { db } = c.get("deps");
    const [row] = await db
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.orgId, c.get("org").id), eq(invitations.id, c.req.param("id")), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      .returning({ id: invitations.id, email: invitations.email });
    if (!row) notFound("Invitation not found");
    await audit(c, "member.invite_withdrawn", { type: "invitation", id: row.id }, { email: row.email });
    return c.json({ ok: true });
  })

  /** Email someone with an Operant account a link to set a new password. */
  .post("/access/:memberId/reset-password", requirePermission("settings", "manage"), async (c) => {
    const deps = c.get("deps");
    const org = c.get("org");
    const m = await localMember(deps.db, org.id, c.req.param("memberId"));
    const [user] = await deps.db.select().from(localUsers).where(eq(localUsers.id, m.userId)).limit(1);
    if (!user) notFound("Account not found");
    const mail = await sendPasswordReset(deps, user, { byAdmin: c.get("viewer")!.name });
    if (!mail.sent && mail.reason === "recent") throw new HTTPException(429, { message: "We just sent them a link. Wait a minute before sending another." });
    if (!mail.sent && mail.reason === "failed") throw new HTTPException(502, { message: "We couldn't send the email. Try again in a moment." });
    await audit(c, "member.password_reset_sent", { type: "member", id: m.id }, { email: m.email });
    return c.json({ ok: true, emailed: mail.sent });
  })

  /** Take someone with an Operant account out of the organization. Their account stays theirs. */
  .delete("/access/:memberId", requirePermission("settings", "manage"), async (c) => {
    const { db } = c.get("deps");
    const org = c.get("org");
    const viewer = c.get("viewer")!;
    const m = await localMember(db, org.id, c.req.param("memberId"));
    if (m.userId === viewer.userId) throw new HTTPException(409, { message: "You can't remove yourself." });
    if (m.roles.includes("owner")) throw new HTTPException(409, { message: "The owner can't be removed." });
    if (m.roles.includes("admin") && !isOrgAdminRole(viewer.org?.roles ?? [])) throw new HTTPException(403, { message: "Only the owner and admins can remove an admin." });
    await db.update(members).set({ status: "removed", roles: [], updatedAt: new Date() }).where(eq(members.id, m.id));
    // Sessions working in this organization stop at once (requests are refused anyway).
    await db.update(localSessions).set({ orgId: null }).where(and(eq(localSessions.userId, m.userId), eq(localSessions.orgId, org.id)));
    await audit(c, "member.removed", { type: "member", id: m.id }, { email: m.email });
    return c.json({ ok: true });
  });

