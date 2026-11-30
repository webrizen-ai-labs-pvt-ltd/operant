import { randomBytes } from "node:crypto";
import { type Db, localUsers, localUserTokens, members, orgs, signInAttempts } from "@operant/db";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { sha256Hex } from "../secrets.ts";
import { syncViewer } from "../sync.ts";
import { dummyHash, hashPassword, verifyPassword } from "./hash.ts";

/*
 * Email and password accounts, alongside Webrizen SSO (D40). An admin invites someone
 * from their employee profile; they choose a password from the emailed link and from
 * then on sign in on Operant's own sign-in page. Their member row's user id is
 * `local:<local_users.id>`, so everything else (roles, offboarding, notifications)
 * treats them like any other member. Sessions are the same encrypted JWT cookie SSO
 * uses, carrying a token version that a password change or reset bumps.
 */

export const LOCAL_USER_PREFIX = "local:";
export const isPasswordUser = (userId: string) => userId.startsWith(LOCAL_USER_PREFIX);
const localUserId = (userId: string) => userId.slice(LOCAL_USER_PREFIX.length);

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 60 * 60 * 1000;

/** Everything needed to start a session for a password user. */
export interface PasswordAccount {
  /** Their member user id: `local:<id>`. */
  userId: string;
  email: string;
  name: string;
  tokenVersion: number;
  /** The organization as the session carries it: `id` is its identity-provider id, like SSO sessions. */
  org: { id: string; name: string; slug: string; logo: string | null };
}

export class PasswordError extends Error {
  constructor(
    readonly status: 401 | 403 | 404 | 409 | 410 | 422 | 429,
    message: string,
  ) {
    super(message);
  }
}

const INVALID = "That email and password don't match. Check them and try again.";

/* ---------------- Rate limits ---------------- */

const LIMITS = {
  /** Failed sign-ins for one email, and from one address. */
  loginEmail: { max: 5, windowMs: 15 * 60 * 1000 },
  loginIp: { max: 30, windowMs: 15 * 60 * 1000 },
  /** Reset emails for one email, and from one address. */
  resetEmail: { max: 3, windowMs: 60 * 60 * 1000 },
  resetIp: { max: 10, windowMs: 60 * 60 * 1000 },
};

async function attempts(db: Db, key: string, windowMs: number) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(signInAttempts)
    .where(and(eq(signInAttempts.key, key), gt(signInAttempts.createdAt, new Date(Date.now() - windowMs))));
  return row?.n ?? 0;
}

async function recordAttempt(db: Db, key: string) {
  await db.insert(signInAttempts).values({ key });
  // Keep the table small: nothing older than a day matters.
  await db.delete(signInAttempts).where(and(eq(signInAttempts.key, key), lt(signInAttempts.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))));
}

/* ---------------- Tokens ---------------- */

/** A new one-time link token; any earlier unused token of the same kind stops working. */
async function issueToken(db: Db, userId: string, purpose: "invite" | "reset", ttlMs: number) {
  await db
    .update(localUserTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(localUserTokens.userId, userId), eq(localUserTokens.purpose, purpose), isNull(localUserTokens.usedAt)));
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + ttlMs);
  await db.insert(localUserTokens).values({ id: await sha256Hex(token), userId, purpose, expiresAt });
  return { token, expiresAt };
}

/** What a set-password link is for, if it still works. */
export async function readToken(db: Db, token: string) {
  const [row] = await db
    .select({
      purpose: localUserTokens.purpose,
      expiresAt: localUserTokens.expiresAt,
      usedAt: localUserTokens.usedAt,
      email: localUsers.email,
      name: localUsers.name,
      disabledAt: localUsers.disabledAt,
      orgName: orgs.name,
    })
    .from(localUserTokens)
    .innerJoin(localUsers, eq(localUsers.id, localUserTokens.userId))
    .leftJoin(orgs, eq(orgs.id, localUsers.orgId))
    .where(eq(localUserTokens.id, await sha256Hex(token)));
  if (!row || row.disabledAt) throw new PasswordError(404, "This link isn't valid. Ask your admin for a new one.");
  if (row.usedAt || row.expiresAt < new Date()) {
    throw new PasswordError(410, row.purpose === "invite" ? "This invitation has expired or was already used. Ask your admin to send a new one." : "This link has expired or was already used. Ask for a new one.");
  }
  return { purpose: row.purpose, email: row.email, name: row.name, orgName: row.orgName };
}

/* ---------------- Accounts ---------------- */

async function accountFor(db: Db, user: typeof localUsers.$inferSelect): Promise<PasswordAccount> {
  if (!user.orgId) throw new PasswordError(403, "This account isn't in an organization.");
  const [org] = await db.select().from(orgs).where(eq(orgs.id, user.orgId));
  if (!org?.externalId) throw new PasswordError(403, "This account isn't in an organization.");
  return {
    userId: `${LOCAL_USER_PREFIX}${user.id}`,
    email: user.email,
    name: user.name,
    tokenVersion: user.tokenVersion,
    org: { id: org.externalId, name: org.name, slug: org.slug, logo: org.logo },
  };
}

/** The viewer a password account signs in as; permissions come from their Operant role. */
export function viewerForAccount(a: PasswordAccount) {
  return {
    userId: a.userId,
    email: a.email,
    name: a.name,
    image: null,
    org: { ...a.org, roles: [], permissions: {}, useOrgRole: true },
  };
}

/**
 * Create (or refresh) an invited password account and a 7-day link to set the password.
 * The email must not already have an account elsewhere, or a password here.
 */
export async function invitePasswordUser(db: Db, input: { orgId: string; email: string; name: string }) {
  const email = input.email.trim();
  const [existing] = await db
    .select()
    .from(localUsers)
    .where(sql`lower(${localUsers.email}) = lower(${email})`);
  if (existing && existing.orgId !== input.orgId) {
    throw new PasswordError(409, `${email} already has an Operant password in another organization. Use a different email for them.`);
  }
  if (existing?.passwordHash && !existing.disabledAt) {
    throw new PasswordError(409, `${email} has already set a password. They can sign in, or use "Forgot password" on the sign-in page.`);
  }
  const user = existing
    ? (await db.update(localUsers).set({ name: input.name, disabledAt: null }).where(eq(localUsers.id, existing.id)).returning())[0]!
    : (await db.insert(localUsers).values({ orgId: input.orgId, email, name: input.name }).returning())[0]!;
  return issueToken(db, user.id, "invite", INVITE_TTL_MS);
}

/**
 * Set a password from an invitation or reset link. Signs them out everywhere else and
 * makes sure they're a member of their organization (picking up the role they were invited with).
 */
export async function setPasswordWithToken(db: Db, token: string, password: string): Promise<PasswordAccount> {
  await readToken(db, token);
  // Claim the token atomically, so a link can't be used twice at once.
  const [claimed] = await db
    .update(localUserTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(localUserTokens.id, await sha256Hex(token)), isNull(localUserTokens.usedAt), gt(localUserTokens.expiresAt, new Date())))
    .returning({ userId: localUserTokens.userId });
  if (!claimed) throw new PasswordError(410, "This link has expired or was already used.");

  const [user] = await db
    .update(localUsers)
    .set({ passwordHash: await hashPassword(password), tokenVersion: sql`${localUsers.tokenVersion} + 1`, lastSignInAt: new Date() })
    .where(eq(localUsers.id, claimed.userId))
    .returning();
  const account = await accountFor(db, user!);
  await assertMemberAccess(db, account);
  await syncViewer(db, viewerForAccount(account));
  return account;
}

/** Turned off in Operant (offboarded) or removed: no sign-in, even with the right password. */
async function assertMemberAccess(db: Db, account: PasswordAccount) {
  const [row] = await db
    .select({ status: members.status })
    .from(members)
    .innerJoin(orgs, eq(orgs.id, members.orgId))
    .where(and(eq(orgs.externalId, account.org.id), eq(members.userId, account.userId)));
  if (row && row.status !== "active") {
    throw new PasswordError(403, `Your access to Operant at ${account.org.name} has been turned off. Ask an admin there if this is a mistake.`);
  }
}

export async function signInWithPassword(db: Db, input: { email: string; password: string; ip: string }): Promise<PasswordAccount> {
  const email = input.email.trim().toLowerCase();
  const emailKey = `login:email:${email}`;
  const ipKey = `login:ip:${input.ip}`;
  if ((await attempts(db, emailKey, LIMITS.loginEmail.windowMs)) >= LIMITS.loginEmail.max || (await attempts(db, ipKey, LIMITS.loginIp.windowMs)) >= LIMITS.loginIp.max) {
    throw new PasswordError(429, "Too many attempts. Wait 15 minutes and try again, or reset your password.");
  }

  const [user] = await db
    .select()
    .from(localUsers)
    .where(sql`lower(${localUsers.email}) = ${email}`);
  // Same work whether or not the account exists, so timing doesn't reveal who has one.
  const ok = await verifyPassword(input.password, user?.passwordHash ?? (await dummyHash()));
  if (!user || !user.passwordHash || !ok || user.disabledAt) {
    await recordAttempt(db, emailKey);
    await recordAttempt(db, ipKey);
    throw new PasswordError(401, INVALID);
  }

  const account = await accountFor(db, user);
  await assertMemberAccess(db, account);
  await db.delete(signInAttempts).where(eq(signInAttempts.key, emailKey));
  await db.update(localUsers).set({ lastSignInAt: new Date() }).where(eq(localUsers.id, user.id));
  await syncViewer(db, viewerForAccount(account));
  return account;
}

/**
 * A reset link for an account that has a password, or null (unknown email, never set one,
 * or turned off). Callers answer the same either way, so this can't be used to find accounts.
 */
export async function requestPasswordReset(db: Db, input: { email: string; ip: string }) {
  const email = input.email.trim().toLowerCase();
  const emailKey = `reset:email:${email}`;
  const ipKey = `reset:ip:${input.ip}`;
  if ((await attempts(db, emailKey, LIMITS.resetEmail.windowMs)) >= LIMITS.resetEmail.max || (await attempts(db, ipKey, LIMITS.resetIp.windowMs)) >= LIMITS.resetIp.max) {
    return null;
  }
  await recordAttempt(db, emailKey);
  await recordAttempt(db, ipKey);
  const [user] = await db
    .select()
    .from(localUsers)
    .where(sql`lower(${localUsers.email}) = ${email}`);
  if (!user?.passwordHash || user.disabledAt || !user.orgId) return null;
  const { token } = await issueToken(db, user.id, "reset", RESET_TTL_MS);
  return { token, user };
}

/** Is a password session still good? False after a password change or reset, or if the account was turned off. */
export async function passwordSessionValid(db: Db, userId: string, tokenVersion: number | undefined) {
  if (!isPasswordUser(userId)) return true;
  const [user] = await db
    .select({ tokenVersion: localUsers.tokenVersion, disabledAt: localUsers.disabledAt })
    .from(localUsers)
    .where(eq(localUsers.id, localUserId(userId)));
  return Boolean(user && !user.disabledAt && user.tokenVersion === tokenVersion);
}

/** Change the password while signed in. Bumps the token version, so other sessions end. */
export async function changePassword(db: Db, userId: string, current: string, next: string) {
  const [user] = await db.select().from(localUsers).where(eq(localUsers.id, localUserId(userId)));
  if (!user?.passwordHash || !(await verifyPassword(current, user.passwordHash))) throw new PasswordError(422, "Your current password isn't right.");
  const [updated] = await db
    .update(localUsers)
    .set({ passwordHash: await hashPassword(next), tokenVersion: sql`${localUsers.tokenVersion} + 1` })
    .where(eq(localUsers.id, user.id))
    .returning();
  return accountFor(db, updated!);
}
