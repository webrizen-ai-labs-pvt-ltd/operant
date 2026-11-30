import { employees, members, roles } from "@operant/db";
import { and, eq, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { audit } from "../audit.ts";
import type { AppEnv } from "../context.ts";
import { sendAsOrg } from "../email/org-mail.ts";
import { renderEmail } from "../finance/email.ts";
import { notFound } from "../helpers.ts";
import { requirePermission } from "../middleware.ts";
import { defaultRole } from "../roles.ts";
import { validate } from "../validate.ts";
import { MAX_PASSWORD, MIN_PASSWORD } from "./hash.ts";
import {
  changePassword,
  invitePasswordUser,
  isPasswordUser,
  PasswordError,
  readToken,
  requestPasswordReset,
  setPasswordWithToken,
  signInWithPassword,
} from "./service.ts";

const password = z
  .string()
  .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters`)
  .max(MAX_PASSWORD, `Use at most ${MAX_PASSWORD} characters`);
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).pipe(z.string().max(254));
const token = z.string().min(20).max(200);

function clientIp(c: Context<AppEnv>) {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || c.req.header("x-real-ip") || "unknown";
}

/** PasswordError → a JSON error the sign-in pages can show. */
async function attempt<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof PasswordError) throw new HTTPException(err.status, { message: err.message });
    throw err;
  }
}

function sessions(c: Context<AppEnv>) {
  const s = c.get("deps").passwordSessions;
  if (!s) throw new HTTPException(501, { message: "Email and password sign-in isn't available here." });
  return s;
}

const setPasswordLink = (appUrl: string, t: string) => `${appUrl.replace(/\/$/, "")}/set-password?token=${encodeURIComponent(t)}`;

/** Signed-out routes: sign in, set a password from a link, ask for a reset link. */
export const passwordAuthRoutes = new Hono<AppEnv>()
  .post("/auth/password/login", validate("json", z.object({ email, password: z.string().min(1).max(MAX_PASSWORD) })), async (c) => {
    const s = sessions(c);
    const { db } = c.get("deps");
    const body = c.req.valid("json");
    const account = await attempt(() => signInWithPassword(db, { ...body, ip: clientIp(c) }));
    await s.start(c, account);
    return c.json({ ok: true });
  })

  .get("/auth/password/token", validate("query", z.object({ token })), async (c) => {
    const info = await attempt(() => readToken(c.get("deps").db, c.req.valid("query").token));
    c.header("cache-control", "no-store");
    return c.json(info);
  })

  .post("/auth/password/set", validate("json", z.object({ token, password })), async (c) => {
    const s = sessions(c);
    const { token: t, password: p } = c.req.valid("json");
    const account = await attempt(() => setPasswordWithToken(c.get("deps").db, t, p));
    await s.start(c, account);
    return c.json({ ok: true });
  })

  .post("/auth/password/forgot", validate("json", z.object({ email })), async (c) => {
    sessions(c);
    const deps = c.get("deps");
    const found = await requestPasswordReset(deps.db, { email: c.req.valid("json").email, ip: clientIp(c) });
    if (found?.user.orgId) {
      const { html, text } = renderEmail({
        greeting: `Hello ${found.user.name},`,
        lead: "Someone asked to reset your Operant password. If it was you, choose a new one with the button below. The link works for one hour. If it wasn't you, ignore this email: your password stays the same.",
        cta: { label: "Choose a new password", href: setPasswordLink(deps.appUrl, found.token) },
        signOff: "Operant",
      });
      await sendAsOrg(deps, found.user.orgId, { to: found.user.email, subject: "Reset your Operant password", html, text }).catch((err) =>
        console.error("Reset email failed", err),
      );
    }
    // The same answer whether or not the email has an account.
    return c.json({ ok: true });
  })

  /** Change the password while signed in. Other sessions end; this one carries on. */
  .post("/auth/password/change", validate("json", z.object({ current: z.string().min(1).max(MAX_PASSWORD), password })), async (c) => {
    const s = sessions(c);
    const viewer = c.get("viewer");
    if (!viewer) throw new HTTPException(401, { message: "Sign in required" });
    if (!isPasswordUser(viewer.userId)) throw new HTTPException(409, { message: "You sign in with Webrizen. Change your password in your Webrizen account." });
    const { current, password: next } = c.req.valid("json");
    const account = await attempt(() => changePassword(c.get("deps").db, viewer.userId, current, next));
    await s.start(c, account);
    return c.json({ ok: true });
  });

/** The team's side: invite an employee to sign in with an email and password. */
export const passwordInviteRoutes = new Hono<AppEnv>().post(
  "/employees/:id/password-invite",
  requirePermission("employee", "create"),
  /** role: one of the organization's role ids, or left out for the default role. */
  validate("json", z.object({ role: z.uuid().optional() })),
  async (c) => {
    const deps = c.get("deps");
    const { db } = deps;
    sessions(c);
    const org = c.get("org");
    const { role } = c.req.valid("json");
    const roleId = role ?? (await defaultRole(db, org.id))?.id ?? null;
    if (roleId) {
      const [known] = await db.select({ id: roles.id }).from(roles).where(and(eq(roles.orgId, org.id), eq(roles.id, roleId)));
      if (!known) throw new HTTPException(422, { message: "That role doesn't exist any more." });
    }
    const [e] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.orgId, org.id), eq(employees.id, c.req.param("id"))));
    if (!e) notFound("Employee not found");
    if (!e.workEmail) throw new HTTPException(422, { message: "Add their work email first. The invitation goes there." });
    if (e.status === "offboarded") throw new HTTPException(409, { message: "This person has been offboarded." });
    const [member] = await db
      .select({ userId: members.userId })
      .from(members)
      .where(and(eq(members.orgId, org.id), eq(members.status, "active"), sql`(${members.id} = ${e.memberId} or lower(${members.email}) = lower(${e.workEmail}))`))
      .limit(1);
    if (member) {
      throw new HTTPException(409, {
        message: isPasswordUser(member.userId) ? `${e.fullName} can already sign in with their password.` : `${e.fullName} already signs in with Webrizen.`,
      });
    }

    const { token: t, expiresAt } = await attempt(() => invitePasswordUser(db, { orgId: org.id, email: e.workEmail!, name: e.fullName }));
    // The role applies when they set their password and become a member.
    await db.update(employees).set({ invitedRole: roleId, invitedAt: new Date() }).where(eq(employees.id, e.id));

    const link = setPasswordLink(deps.appUrl, t);
    const inviter = c.get("viewer")?.name ?? "Your admin";
    const { html, text } = renderEmail({
      greeting: `Hello ${e.fullName},`,
      lead: `${inviter} invited you to ${org.name} on Operant. Choose a password to finish setting up your account; after that, sign in with this email and your password. The link works for 7 days.`,
      cta: { label: "Choose your password", href: link },
      signOff: org.name,
    });
    const mail = await sendAsOrg(deps, org.id, { to: e.workEmail, subject: `You're invited to ${org.name} on Operant`, html, text });
    await audit(c, "employee.password_invited", { type: "employee", id: e.id }, { email: e.workEmail, role: role ?? "default", emailed: mail.sent });
    // Without email, the admin shares the link themselves.
    return c.json({ invitedAt: new Date().toISOString(), expiresAt: expiresAt.toISOString(), emailed: mail.sent, link: mail.sent ? null : link });
  },
);
