import { z } from "zod";

const optional = z.string().trim().optional().transform((v) => (v ? v : undefined));

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  APP_URL: z.url().default("http://localhost:5173"),
  /** The client portal app (its own site). */
  PORTAL_URL: z.url().default("http://localhost:5175"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  /** Encrypts stored gateway secrets. Defaults to SESSION_SECRET; set separately so sessions can rotate. */
  ENCRYPTION_KEY: optional.pipe(z.string().min(32, "ENCRYPTION_KEY must be at least 32 characters").optional()),

  WEBRIZEN_SSO_ISSUER: z.url().default("https://accounts.webrizen.com/api/auth"),
  WEBRIZEN_SSO_CLIENT_ID: optional,
  WEBRIZEN_SSO_CLIENT_SECRET: optional,

  DATABASE_URL: optional,
  PGLITE_DIR: z.string().default(".data/pglite"),
  LOCAL_FILES_DIR: z.string().default(".data/files"),

  SUPABASE_URL: optional,
  SUPABASE_SECRET_KEY: optional,
  SUPABASE_STORAGE_BUCKET: z.string().default("operant"),
  SUPABASE_JWT_SECRET: optional,
  SUPABASE_PUBLISHABLE_KEY: optional,

  RESEND_API_KEY: optional,
  /** Operant's own mail server. When SMTP_HOST is set, Operant's emails go through it instead of Resend. */
  SMTP_HOST: optional,
  SMTP_PORT: optional.transform((v) => (v ? Number(v) : undefined)).pipe(z.number().int().min(1).max(65535).optional()),
  /** ssl (usually 465), starttls (usually 587), or none (a local relay only). Defaults by port. */
  SMTP_SECURITY: optional.pipe(z.enum(["ssl", "starttls", "none"]).optional()),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  /** Same as SMTP_PASSWORD, the name many other apps use. */
  SMTP_PASS: optional,
  EMAIL_FROM: z.string().default("Operant <no-reply@webrizen.com>"),

  CRON_SECRET: optional,
  /** Anyone can create an Operant account and organization with email and password. "false": invitations only. */
  PASSWORD_SIGN_UP: z
    .string()
    .optional()
    .transform((v) => v !== "false" && v !== "0"),
  DEV_AUTH: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
});

export type Env = z.infer<typeof schema> & {
  isProd: boolean;
  ssoConfigured: boolean;
  devAuth: boolean;
};

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  const env = parsed.data;
  const isProd = env.NODE_ENV === "production";
  const ssoConfigured = Boolean(env.WEBRIZEN_SSO_CLIENT_ID && env.WEBRIZEN_SSO_CLIENT_SECRET);
  // Webrizen SSO is optional: people can always sign in with an Operant account (email and password).
  if (isProd && !ssoConfigured) console.warn("Webrizen SSO isn't configured: only email and password sign-in is available");
  if (isProd && !env.DATABASE_URL) throw new Error("DATABASE_URL is required in production");
  const smtpPassword = env.SMTP_PASSWORD ?? env.SMTP_PASS;
  if (env.SMTP_HOST && env.SMTP_USER && !smtpPassword) {
    console.error("SMTP_USER is set but SMTP_PASSWORD isn't: the mail server will refuse every email until it is.");
  }
  return { ...env, SMTP_PASSWORD: smtpPassword, isProd, ssoConfigured, devAuth: env.DEV_AUTH && !isProd };
}
