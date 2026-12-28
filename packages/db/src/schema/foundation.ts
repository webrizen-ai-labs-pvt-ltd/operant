import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { uuidv7 } from "@operant/core";

/*
 * Conventions: UUID v7 ids generated in the app, org_id on every tenant table,
 * timestamps with time zone. RLS is enabled everywhere: the API connects as the
 * table owner, so RLS only blocks Supabase's public Data API (defense in depth).
 */

const id = () => uuid("id").primaryKey().$defaultFn(uuidv7);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdateFn(() => new Date());

export const orgs = pgTable(
  "orgs",
  {
    id: id(),
    /** Webrizen SSO organization id. Null for organizations Operant manages itself (email and password sign-in). */
    externalId: text("external_id"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    logo: text("logo"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("orgs_external_id_key").on(t.externalId), uniqueIndex("orgs_slug_key").on(t.slug)],
).enableRLS();

export const orgSettings = pgTable("org_settings", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => orgs.id, { onDelete: "cascade" }),
  terms: jsonb("terms").$type<Record<string, { one: string; many: string }>>().notNull().default({}),
  enabledPillars: text("enabled_pillars")
    .array()
    .notNull()
    .default(sql`array['people','work','collab','finance']::text[]`),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  currency: text("currency").notNull().default("INR"),
  /** Working days, ISO numbering (1 = Monday … 7 = Sunday). */
  workWeek: integer("work_week").array().notNull().default(sql`array[1,2,3,4,5]::int[]`),
  /** Show this organization in the client portal's public directory. */
  portalListed: boolean("portal_listed").notNull().default(false),
  /** One line about the organization for the directory and its portal home. */
  portalTagline: text("portal_tagline"),
  /**
   * Who leads the project started when a client accepts a quotation (Settings → Roles & access):
   * employee ids in priority order. The one with the fewest open tasks gets it; ties go to the
   * higher place. Empty means nobody is assigned.
   */
  projectLeadIds: jsonb("project_lead_ids").$type<string[]>().notNull().default([]),
  updatedAt: updatedAt(),
}).enableRLS();

export const members = pgTable(
  "members",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    /** SSO `sub` (cloud) or local user id (offline). */
    userId: text("user_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    image: text("image"),
    /** The identity provider's organization role when it's owner or admin (they can do everything). */
    roles: text("roles").array().notNull().default(sql`'{}'::text[]`),
    /** Their Operant role; null means the organization's default role. Ignored for owners and admins. */
    roleId: uuid("role_id").references(() => roles.id, { onDelete: "set null" }),
    /** Any further roles they hold: what they can do is everything their roles allow, added together. */
    extraRoleIds: uuid("extra_role_ids").array().notNull().default(sql`'{}'::uuid[]`),
    /** removed: gone from the organization. blocked: still in it, but turned off in Operant (offboarding). */
    status: text("status", { enum: ["active", "removed", "blocked"] }).notNull().default("active"),
    /**
     * How they sign in. webrizen: Webrizen SSO, and Webrizen says who is in the organization.
     * local: Operant's own email and password account (local_users), managed only in Operant.
     */
    auth: text("auth", { enum: ["webrizen", "local"] }).notNull().default("webrizen"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("members_org_user_key").on(t.orgId, t.userId), index("members_org_idx").on(t.orgId)],
).enableRLS();

export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_events_org_created_idx").on(t.orgId, t.createdAt)],
).enableRLS();

export const attachments = pgTable(
  "attachments",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    /** What the file is attached to, e.g. ("task", "<uuid>"). */
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    fileKey: text("file_key").notNull(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("attachments_owner_idx").on(t.orgId, t.ownerType, t.ownerId)],
).enableRLS();

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    recipientId: text("recipient_id").notNull(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_recipient_idx").on(t.orgId, t.recipientId, t.createdAt)],
).enableRLS();

/** Gap-free per-org counters (invoice numbers etc.), incremented under a row lock. */
export const sequences = pgTable(
  "sequences",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    nextValue: bigint("next_value", { mode: "number" }).notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.key] })],
).enableRLS();

/** Delivered webhook ids, so duplicate deliveries are ignored. */
export const webhookReceipts = pgTable("webhook_receipts", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  type: text("type").notNull(),
  receivedAt: createdAt(),
}).enableRLS();

/* ---------- Operant's own accounts: email and password ---------- */

/** One account per email, across organizations. Memberships are members rows with auth = local. */
export const localUsers = pgTable(
  "local_users",
  {
    id: id(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    /** Set once they've proven the address (sign-up code, invitation or reset link). */
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    /** Wrong passwords in a row; resets on success. Sign-in pauses at lockedUntil. */
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    /** The organization they were last in, opened on their next sign-in. */
    lastOrgId: uuid("last_org_id").references(() => orgs.id, { onDelete: "set null" }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("local_users_email_key").on(sql`lower(${t.email})`)],
).enableRLS();

export const localSessions = pgTable(
  "local_sessions",
  {
    /** SHA-256 of the session token; the raw token only lives in the cookie. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => localUsers.id, { onDelete: "cascade" }),
    /** The organization this session is working in. */
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("local_sessions_user_idx").on(t.userId)],
).enableRLS();

/**
 * One-time codes and links for accounts (only a hash is kept): sign-up codes, password resets.
 * A pending sign-up keeps what was entered in data until the code is confirmed.
 */
export const localTokens = pgTable(
  "local_tokens",
  {
    id: id(),
    purpose: text("purpose", { enum: ["sign_up", "reset_password"] }).notNull(),
    email: text("email").notNull(),
    userId: uuid("user_id").references(() => localUsers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    data: jsonb("data").$type<Record<string, string>>().notNull().default({}),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("local_tokens_email_idx").on(t.purpose, sql`lower(${t.email})`, t.createdAt), uniqueIndex("local_tokens_hash_key").on(t.tokenHash)],
).enableRLS();

/** Invitations to an organization with an Operant account (email and password). */
export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name"),
    /** Their Operant role; null means the default role. */
    roleId: uuid("role_id").references(() => roles.id, { onDelete: "set null" }),
    /** Join as an admin (organizations Operant manages itself only). */
    admin: boolean("admin").notNull().default(false),
    invitedBy: text("invited_by"),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("invitations_token_key").on(t.tokenHash), index("invitations_org_idx").on(t.orgId, sql`lower(${t.email})`)],
).enableRLS();

/**
 * Roles ticked (Settings → Roles & access) for an email that hasn't joined yet. They apply when that
 * person first signs in, ahead of the role on their invitation, and the row is then deleted.
 */
export const pendingRoles = pgTable(
  "pending_roles",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    /** Lower case. */
    email: text("email").notNull(),
    /** Empty means the default role. */
    roleIds: uuid("role_ids").array().notNull().default(sql`'{}'::uuid[]`),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.email] })],
).enableRLS();

/** Each organization's own roles: a name and what it can do. Owners and admins don't need one. */
export const roles = pgTable(
  "roles",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    permissions: jsonb("permissions").$type<Record<string, string[]>>().notNull().default({}),
    isSystem: boolean("is_system").notNull().default(false),
    /** Given to people who join without a role. Exactly one per organization. */
    isDefault: boolean("is_default").notNull().default(false),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("roles_org_key_key").on(t.orgId, t.key)],
).enableRLS();
