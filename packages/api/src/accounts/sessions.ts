import { allPermissions, isOrgAdminRole, type Viewer } from "@operant/core";
import { type Db, localSessions, localUsers, members, orgs } from "@operant/db";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { randomToken, sha256Hex } from "../secrets.ts";

/*
 * Sessions for Operant accounts live in the database (only a hash of the token is stored), so
 * signing out, resetting a password or turning someone off ends their sessions at once.
 */

export const LOCAL_SESSION_COOKIE = "operant_sid";
const SESSION_DAYS = 30;
/** How often a session's last use (and expiry) is written: not on every request. */
const TOUCH_EVERY_MS = 10 * 60_000;

const days = (n: number) => new Date(Date.now() + n * 86_400_000);

function clientIp(c: Context) {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}

export async function startLocalSession(c: Context, db: Db, opts: { userId: string; orgId: string | null; secure: boolean }) {
  const token = randomToken();
  await db.insert(localSessions).values({
    id: await sha256Hex(token),
    userId: opts.userId,
    orgId: opts.orgId,
    expiresAt: days(SESSION_DAYS),
    lastUsedAt: new Date(),
    ip: clientIp(c),
    userAgent: c.req.header("user-agent")?.slice(0, 400) ?? null,
  });
  if (opts.orgId) await db.update(localUsers).set({ lastOrgId: opts.orgId }).where(eq(localUsers.id, opts.userId));
  setCookie(c, LOCAL_SESSION_COOKIE, token, { httpOnly: true, secure: opts.secure, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86_400 });
}

/** The session id (token hash) from the request's cookie, if any. */
export async function localSessionId(c: Context) {
  const token = getCookie(c, LOCAL_SESSION_COOKIE);
  return token ? sha256Hex(token) : null;
}

export async function endLocalSession(c: Context, db: Db) {
  const id = await localSessionId(c);
  if (id) await db.delete(localSessions).where(eq(localSessions.id, id));
  deleteCookie(c, LOCAL_SESSION_COOKIE, { path: "/" });
}

/** The signed-in account behind a session id, or null when it's expired or turned off. */
export async function sessionAccount(db: Db, sessionId: string) {
  const [row] = await db
    .select({
      sessionId: localSessions.id,
      orgId: localSessions.orgId,
      lastUsedAt: localSessions.lastUsedAt,
      user: { id: localUsers.id, email: localUsers.email, name: localUsers.name },
    })
    .from(localSessions)
    .innerJoin(localUsers, eq(localUsers.id, localSessions.userId))
    .where(and(eq(localSessions.id, sessionId), gt(localSessions.expiresAt, new Date()), isNull(localUsers.disabledAt)))
    .limit(1);
  return row ?? null;
}

/**
 * The viewer for an Operant account session. Their organization and owner/admin markers are read
 * fresh on every request, so changes made by an admin apply at once.
 */
export async function localViewer(db: Db, sessionId: string): Promise<Viewer | null> {
  const s = await sessionAccount(db, sessionId);
  if (!s) return null;

  const now = Date.now();
  if (!s.lastUsedAt || now - s.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    await db
      .update(localSessions)
      .set({ lastUsedAt: new Date(now), expiresAt: days(SESSION_DAYS) })
      .where(and(eq(localSessions.id, s.sessionId), or(isNull(localSessions.lastUsedAt), lt(localSessions.lastUsedAt, new Date(now - TOUCH_EVERY_MS)))));
    if (s.orgId) {
      await db
        .update(members)
        .set({ lastSeenAt: new Date(now) })
        .where(and(eq(members.orgId, s.orgId), eq(members.userId, s.user.id)));
    }
  }

  const base: Viewer = { userId: s.user.id, email: s.user.email, name: s.user.name, image: null, org: null, auth: "local" };
  if (!s.orgId) return base;

  const [m] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug, logo: orgs.logo, roles: members.roles, image: members.image })
    .from(members)
    .innerJoin(orgs, eq(orgs.id, members.orgId))
    .where(and(eq(members.orgId, s.orgId), eq(members.userId, s.user.id), eq(members.auth, "local")))
    .limit(1);
  if (!m) return base;

  const admin = isOrgAdminRole(m.roles);
  return {
    ...base,
    image: m.image,
    org: {
      id: m.id,
      name: m.name,
      slug: m.slug,
      logo: m.logo,
      roles: m.roles,
      permissions: admin ? allPermissions() : {},
      useOrgRole: !admin,
      local: true,
    },
  };
}

/** Sign someone out everywhere (password reset, turned off), optionally keeping one session. */
export async function endAllSessions(db: Db, userId: string, keepSessionId?: string | null) {
  await db
    .delete(localSessions)
    .where(and(eq(localSessions.userId, userId), keepSessionId ? sql`${localSessions.id} <> ${keepSessionId}` : undefined));
}
