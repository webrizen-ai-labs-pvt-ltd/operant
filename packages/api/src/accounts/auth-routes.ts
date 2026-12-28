import { uuidv7, type Viewer } from "@operant/core";
import { invitations, localSessions, localTokens, localUsers, members } from "@operant/db";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { ApiDeps, AppEnv } from "../context.ts";
import { deliver, renderEmail } from "../finance/email.ts";
import { sha256Hex } from "../secrets.ts";
import { validate } from "../validate.ts";
import { welcomeNewMember } from "../welcome.ts";
import { burnPasswordCheck, emailSchema, hashPassword, passwordSchema, personName, verifyPassword } from "./password.ts";
import {
  accountOrgs,
  addLocalMember,
  appLink,
  createOrganization,
  findAccount,
  memberWithEmail,
  openInvitation,
  pickOrg,
  sendPasswordReset,
} from "./service.ts";
import { endAllSessions, localSessionId, sessionAccount, startLocalSession } from "./sessions.ts";

/*
 * Operant's own sign-in: email and password accounts, next to Webrizen SSO. Mounted by each
 * edition at /auth/local. Everything here is JSON (so browsers can't post it cross-site).
 */

const CODE_MINUTES = 15;
const MAX_CODE_ATTEMPTS = 5;
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;

const WRONG_LOGIN = "That email and password don't match. Try again, or reset your password.";
const orgName = z.string().trim().min(2, "Enter your organization's name").max(80);

type Account = typeof localUsers.$inferSelect;

export interface LocalAuthOptions {
  /** Let anyone create an account and a new organization (otherwise: invitations only). */
  signUp: boolean;
}

function minutesLeft(until: Date) {
  return Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
}

/**
 * Check a password, counting wrong ones: after a few in a row sign-in pauses for a while
 * (longer each time). Resetting the password lifts the pause.
 */
async function checkPassword(deps: ApiDeps, user: Account, password: string) {
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new HTTPException(429, {
      message: `Too many wrong passwords. Try again in ${minutesLeft(user.lockedUntil)} minutes, or reset your password.`,
    });
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const failed = user.failedLogins + 1;
    const lockedUntil = failed >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60_000 * 2 ** Math.min(failed - LOCK_AFTER, 4)) : null;
    await deps.db.update(localUsers).set({ failedLogins: failed, lockedUntil }).where(eq(localUsers.id, user.id));
    throw new HTTPException(401, { message: WRONG_LOGIN });
  }
  if (user.disabledAt) throw new HTTPException(403, { message: "This account has been turned off." });
  if (user.failedLogins || user.lockedUntil) {
    await deps.db.update(localUsers).set({ failedLogins: 0, lockedUntil: null }).where(eq(localUsers.id, user.id));
  }
}

/**
 * Ask for the login password again before something that can't be undone. It's checked against the
 * account itself, never a copy, so a changed or reset password counts at once. Wrong attempts count
 * towards the same pause as signing in. People who sign in with Webrizen have no password here.
 */
export async function confirmPassword(deps: ApiDeps, viewer: Viewer, password: string) {
  if (viewer.auth !== "local") {
    throw new HTTPException(403, { message: "You sign in with Webrizen, so Operant can't check your password." });
  }
  const [user] = await deps.db.select().from(localUsers).where(eq(localUsers.id, viewer.userId)).limit(1);
  if (!user) throw new HTTPException(403, { message: "Your account couldn't be checked. Sign in again and retry." });
  try {
    await checkPassword(deps, user, password);
  } catch (err) {
    if (err instanceof HTTPException && err.status === 401) throw new HTTPException(400, { message: "That password isn't right." });
    throw err;
  }
}

/** The signed-in Operant account, or 401. */
async function requireAccount(c: Context<AppEnv>) {
  const id = await localSessionId(c);
  const s = id ? await sessionAccount(c.get("deps").db, id) : null;
  if (!s) throw new HTTPException(401, { message: "Sign in required" });
  return s;
}

const secureCookies = (deps: ApiDeps) => deps.appUrl.startsWith("https://");

export function localAuthRoutes(deps: ApiDeps, opts: LocalAuthOptions) {
  const secure = secureCookies(deps);
  const { db } = deps;

  const routes = (
    new Hono<AppEnv>()
      .use(async (c, next) => {
        c.set("deps", deps);
        c.header("cache-control", "no-store");
        await next();
      })

      /* ---------- Sign in ---------- */

      .post("/sign-in", validate("json", z.object({ email: emailSchema, password: z.string().min(1).max(200) })), async (c) => {
        const { email, password } = c.req.valid("json");
        const user = await findAccount(db, email);
        if (!user) {
          await burnPasswordCheck(password);
          throw new HTTPException(401, { message: WRONG_LOGIN });
        }
        await checkPassword(deps, user, password);
        const orgId = await pickOrg(db, user);
        await startLocalSession(c, db, { userId: user.id, orgId, secure });
        return c.json({ ok: true, hasOrganization: Boolean(orgId) });
      })

      /* ---------- Sign up: details, then the code we email ---------- */

      .post(
        "/sign-up",
        validate("json", z.object({ name: personName, email: emailSchema, password: passwordSchema, organization: orgName })),
        async (c) => {
          if (!opts.signUp) throw new HTTPException(403, { message: "New accounts are by invitation only here. Ask your admin for an invite." });
          const v = c.req.valid("json");
          const [recent] = await db
            .select({ id: localTokens.id })
            .from(localTokens)
            .where(and(eq(localTokens.purpose, "sign_up"), sql`lower(${localTokens.email}) = ${v.email}`, gt(localTokens.createdAt, new Date(Date.now() - 30_000))))
            .limit(1);
          if (recent) throw new HTTPException(429, { message: "We just sent you a code. Wait a few seconds before asking for another." });

          // Same answer either way, so this can't be used to find out who has an account.
          const existing = await findAccount(db, v.email);
          if (existing) {
            const { html, text } = renderEmail({
              greeting: `Hi ${existing.name.split(" ")[0]},`,
              lead: "Someone tried to create an Operant account with this email, but you already have one. Sign in instead, or reset your password if you've forgotten it.",
              cta: { label: "Sign in to Operant", href: appLink(deps, "/") },
              signOff: "Operant",
            });
            await deliver(deps.mailer, { to: v.email, subject: "You already have an Operant account", html, text });
            // Recorded only to rate-limit repeat attempts; it can never be confirmed.
            await db.insert(localTokens).values({ purpose: "sign_up", email: v.email, tokenHash: await sha256Hex(uuidv7()), expiresAt: new Date(), usedAt: new Date() });
            return c.json({ ok: true });
          }

          const id = uuidv7();
          const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
          await db.insert(localTokens).values({
            id,
            purpose: "sign_up",
            email: v.email,
            tokenHash: await deps.secrets.sign(`sign-up:${id}:${code}`),
            data: { name: v.name, organization: v.organization, passwordHash: await hashPassword(v.password) },
            expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
          });
          const { html, text } = renderEmail({
            greeting: `Hi ${v.name.split(" ")[0]},`,
            lead: `Your code to finish creating your Operant account is ${code}. It works for ${CODE_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
            rows: [["Code", code]],
            signOff: "Operant",
          });
          const mail = await deliver(deps.mailer, { to: v.email, subject: `${code} is your Operant code`, html, text });
          if (!mail.sent && mail.reason === "failed") throw new HTTPException(502, { message: "We couldn't send the email. Try again in a moment." });
          return c.json({ ok: true });
        },
      )

      .post(
        "/sign-up/verify",
        validate("json", z.object({ email: emailSchema, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") })),
        async (c) => {
          const { email, code } = c.req.valid("json");
          const wrong = () => new HTTPException(400, { message: "That code isn't right, or it has expired. Ask for a new one." });
          const [pending] = await db
            .select()
            .from(localTokens)
            .where(and(eq(localTokens.purpose, "sign_up"), sql`lower(${localTokens.email}) = ${email}`, isNull(localTokens.usedAt), gt(localTokens.expiresAt, new Date())))
            .orderBy(desc(localTokens.createdAt))
            .limit(1);
          if (!pending || pending.attempts >= MAX_CODE_ATTEMPTS) throw wrong();
          if (pending.tokenHash !== (await deps.secrets.sign(`sign-up:${pending.id}:${code}`))) {
            await db.update(localTokens).set({ attempts: pending.attempts + 1 }).where(eq(localTokens.id, pending.id));
            throw wrong();
          }
          const used = await db
            .update(localTokens)
            .set({ usedAt: new Date() })
            .where(and(eq(localTokens.id, pending.id), isNull(localTokens.usedAt)))
            .returning({ id: localTokens.id });
          if (!used.length) throw wrong();
          if (await findAccount(db, email)) throw new HTTPException(409, { message: "You already have an account. Sign in instead." });

          const d = pending.data;
          const [user] = await db
            .insert(localUsers)
            .values({ email, name: d.name ?? email, passwordHash: d.passwordHash!, emailVerifiedAt: new Date() })
            .returning();
          const org = await createOrganization(db, { name: d.organization ?? `${d.name ?? "My"}'s organization`, owner: user! });
          await startLocalSession(c, db, { userId: user!.id, orgId: org.id, secure });
          return c.json({ ok: true });
        },
      )

      /* ---------- Forgotten password ---------- */

      .post("/forgot", validate("json", z.object({ email: emailSchema })), async (c) => {
        const { email } = c.req.valid("json");
        const user = await findAccount(db, email);
        // Always the same answer, so this can't be used to find out who has an account.
        if (user && !user.disabledAt) {
          const mail = await sendPasswordReset(deps, user);
          if (!mail.sent && mail.reason === "failed") throw new HTTPException(502, { message: "We couldn't send the email. Try again in a moment." });
        }
        return c.json({ ok: true });
      })

      .post("/reset/check", validate("json", z.object({ token: z.string().min(10).max(200) })), async (c) => {
        const t = await resetToken(c.req.valid("json").token);
        return c.json({ email: t.email });
      })

      .post("/reset", validate("json", z.object({ token: z.string().min(10).max(200), password: passwordSchema })), async (c) => {
        const { token, password } = c.req.valid("json");
        const t = await resetToken(token);
        const [user] = await db.select().from(localUsers).where(eq(localUsers.id, t.userId!)).limit(1);
        if (!user || user.disabledAt) throw new HTTPException(403, { message: "This account has been turned off." });
        await db
          .update(localUsers)
          .set({
            passwordHash: await hashPassword(password),
            emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
            failedLogins: 0,
            lockedUntil: null,
            updatedAt: new Date(),
          })
          .where(eq(localUsers.id, user.id));
        // Every reset link for the account stops working, and every session ends.
        await db.update(localTokens).set({ usedAt: new Date() }).where(and(eq(localTokens.userId, user.id), isNull(localTokens.usedAt)));
        await endAllSessions(db, user.id);
        await startLocalSession(c, db, { userId: user.id, orgId: await pickOrg(db, user), secure });
        return c.json({ ok: true });
      })

      /* ---------- Invitations ---------- */

      .post("/invitation", validate("json", z.object({ token: z.string().min(10).max(200) })), async (c) => {
        const inv = await openInvitation(db, c.req.valid("json").token);
        if (!inv) throw new HTTPException(404, { message: "This invitation has expired or was withdrawn. Ask for a new one." });
        const account = await findAccount(db, inv.email);
        const [inviter] = inv.invitedBy
          ? await db.select({ name: members.name }).from(members).where(and(eq(members.orgId, inv.orgId), eq(members.userId, inv.invitedBy))).limit(1)
          : [];
        return c.json({ email: inv.email, name: account?.name ?? inv.name, org: { name: inv.orgName }, invitedBy: inviter?.name ?? null, hasAccount: Boolean(account) });
      })

      .post(
        "/invitation/accept",
        validate("json", z.object({ token: z.string().min(10).max(200), name: personName.optional(), password: z.string().min(1).max(200) })),
        async (c) => {
          const v = c.req.valid("json");
          const inv = await openInvitation(db, v.token);
          if (!inv) throw new HTTPException(404, { message: "This invitation has expired or was withdrawn. Ask for a new one." });
          const already = await memberWithEmail(db, inv.orgId, inv.email);
          if (already?.auth === "webrizen") {
            throw new HTTPException(409, { message: `You're already in ${inv.orgName} through Webrizen. Use "Continue with Webrizen SSO" to sign in.` });
          }

          let user = await findAccount(db, inv.email);
          if (user) {
            await checkPassword(deps, user, v.password);
          } else {
            const password = passwordSchema.safeParse(v.password);
            if (!password.success) throw new HTTPException(422, { message: password.error.issues[0]!.message });
            if (!v.name) throw new HTTPException(422, { message: "Enter your name" });
            const [created] = await db
              .insert(localUsers)
              .values({ email: inv.email, name: v.name, passwordHash: await hashPassword(password.data), emailVerifiedAt: new Date() })
              .returning();
            user = created!;
          }
          const accepted = await db
            .update(invitations)
            .set({ acceptedAt: new Date() })
            .where(and(eq(invitations.id, inv.id), isNull(invitations.acceptedAt)))
            .returning({ id: invitations.id });
          if (!accepted.length) throw new HTTPException(409, { message: "This invitation was already used." });
          await addLocalMember(db, { orgId: inv.orgId, user: user!, roleId: inv.roleId, admin: inv.admin });
          const [member] = await db
            .select({ id: members.id })
            .from(members)
            .where(and(eq(members.orgId, inv.orgId), eq(members.userId, user!.id)))
            .limit(1);
          if (member) await welcomeNewMember(db, inv.orgId, { id: member.id, userId: user!.id, email: inv.email });
          if (!user!.emailVerifiedAt) await db.update(localUsers).set({ emailVerifiedAt: new Date() }).where(eq(localUsers.id, user!.id));
          await startLocalSession(c, db, { userId: user!.id, orgId: inv.orgId, secure });
          return c.json({ ok: true });
        },
      )

      /* ---------- The signed-in account ---------- */

      .get("/account", async (c) => {
        const s = await requireAccount(c);
        const list = await accountOrgs(db, s.user.id);
        return c.json({
          user: s.user,
          canCreateOrganizations: opts.signUp,
          orgs: list.map((o) => ({
            id: o.id,
            name: o.name,
            slug: o.slug,
            current: o.id === s.orgId,
            blocked: o.status === "blocked",
            role: o.roles.includes("owner") ? "Owner" : o.roles.includes("admin") ? "Admin" : (o.roleName ?? "Member"),
          })),
        });
      })

      .patch("/account", validate("json", z.object({ name: personName })), async (c) => {
        const s = await requireAccount(c);
        const { name } = c.req.valid("json");
        await db.update(localUsers).set({ name, updatedAt: new Date() }).where(eq(localUsers.id, s.user.id));
        await db.update(members).set({ name, updatedAt: new Date() }).where(and(eq(members.userId, s.user.id), eq(members.auth, "local")));
        return c.json({ ok: true });
      })

      .post("/switch", validate("json", z.object({ orgId: z.uuid() })), async (c) => {
        const s = await requireAccount(c);
        const { orgId } = c.req.valid("json");
        const target = (await accountOrgs(db, s.user.id)).find((o) => o.id === orgId);
        if (!target) throw new HTTPException(404, { message: "You're not in that organization." });
        if (target.status === "blocked") throw new HTTPException(403, { message: `Your access to Operant at ${target.name} has been turned off.` });
        await db.update(localSessions).set({ orgId }).where(eq(localSessions.id, s.sessionId));
        await db.update(localUsers).set({ lastOrgId: orgId }).where(eq(localUsers.id, s.user.id));
        return c.json({ ok: true });
      })

      .post("/organizations", validate("json", z.object({ name: orgName })), async (c) => {
        const s = await requireAccount(c);
        if (!opts.signUp) throw new HTTPException(403, { message: "New organizations can't be created here." });
        const org = await createOrganization(db, { name: c.req.valid("json").name, owner: s.user });
        await db.update(localSessions).set({ orgId: org.id }).where(eq(localSessions.id, s.sessionId));
        await db.update(localUsers).set({ lastOrgId: org.id }).where(eq(localUsers.id, s.user.id));
        return c.json({ ok: true, id: org.id }, 201);
      })

      .post("/password", validate("json", z.object({ current: z.string().min(1).max(200), password: passwordSchema })), async (c) => {
        const s = await requireAccount(c);
        const v = c.req.valid("json");
        const [user] = await db.select().from(localUsers).where(eq(localUsers.id, s.user.id)).limit(1);
        try {
          await checkPassword(deps, user!, v.current);
        } catch (err) {
          if (err instanceof HTTPException && err.status === 401) throw new HTTPException(400, { message: "Your current password isn't right." });
          throw err;
        }
        await db.update(localUsers).set({ passwordHash: await hashPassword(v.password), updatedAt: new Date() }).where(eq(localUsers.id, s.user.id));
        // Other devices sign in again with the new password.
        await endAllSessions(db, s.user.id, s.sessionId);
        return c.json({ ok: true });
      })

      .post("/sign-out-others", async (c) => {
        const s = await requireAccount(c);
        await endAllSessions(db, s.user.id, s.sessionId);
        return c.json({ ok: true });
      })
  );

  routes.onError((err, c) => {
    if (err instanceof HTTPException) return err.res ?? c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: "Something went wrong" }, 500);
  });
  return routes;

  async function resetToken(token: string) {
    const [t] = await db
      .select({ id: localTokens.id, email: localTokens.email, userId: localTokens.userId })
      .from(localTokens)
      .where(
        and(
          eq(localTokens.purpose, "reset_password"),
          eq(localTokens.tokenHash, await sha256Hex(token)),
          isNull(localTokens.usedAt),
          gt(localTokens.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!t?.userId) throw new HTTPException(404, { message: "This link has expired or was already used. Ask for a new one." });
    return t;
  }
}
