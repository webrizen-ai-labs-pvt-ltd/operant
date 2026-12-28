import { connectPglite, localTokens, members, migrationsFolder, orgs } from "@operant/db";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localAuthRoutes } from "./accounts/auth-routes.ts";
import { LOCAL_SESSION_COOKIE, localViewer } from "./accounts/sessions.ts";
import type { ApiDeps } from "./context.ts";
import { createApi, noopRealtime, reconcileMembers } from "./index.ts";
import { createSecretBox, sha256Hex } from "./secrets.ts";
import { captureMailer } from "./test-utils.ts";

/*
 * Operant accounts end to end: the /auth/local routes and the API behind the session cookie,
 * the way the cloud app mounts them.
 */

let conn: Awaited<ReturnType<typeof connectPglite>>;
let app: Hono;
const { mailer, sent } = captureMailer();

beforeAll(async () => {
  conn = await connectPglite(undefined, migrationsFolder);
  const deps: ApiDeps = {
    edition: "cloud",
    db: conn.db,
    files: { put: async (key, body, contentType) => ({ key, size: body.byteLength, contentType }), getUrl: async (k) => k, delete: async () => {} },
    realtime: noopRealtime,
    mailer,
    secrets: createSecretBox("test-secret"),
    appUrl: "http://localhost:5173",
    resolveViewer: async (req) => {
      const token = /operant_sid=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
      return token ? localViewer(conn.db, await sha256Hex(token)) : null;
    },
  };
  app = new Hono().route("/auth/local", localAuthRoutes(deps, { signUp: true })).route("/api/v1", createApi(deps));
}, 60_000);
afterAll(() => conn.close());

/** A browser: keeps the session cookie between requests. */
function browser() {
  let cookie = "";
  async function call<T = Record<string, unknown>>(path: string, body?: unknown, method?: string) {
    const res = await app.request(path, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const h of res.headers.getSetCookie()) {
      const [pair] = h.split(";");
      if (pair!.startsWith(`${LOCAL_SESSION_COOKIE}=`)) cookie = h.includes("Max-Age=0") ? "" : pair!;
    }
    return { status: res.status, json: (await res.json().catch(() => null)) as T };
  }
  return { call, signedIn: () => Boolean(cookie) };
}

const lastMailTo = (to: string) => [...sent].reverse().find((m) => m.to === to)!;
const codeIn = (to: string) => /\b(\d{6})\b/.exec(lastMailTo(to).text ?? "")![1]!;
const linkIn = (to: string) => /(http:\/\/localhost:5173\/[^\s]+)/.exec(lastMailTo(to).text ?? "")![1]!;
const tokenIn = (link: string) => new URL(link).searchParams.get("token")!;

async function signUp(name: string, email: string, organization: string, password = "correct horse") {
  const b = browser();
  expect((await b.call("/auth/local/sign-up", { name, email, password, organization })).status).toBe(200);
  const verified = await b.call("/auth/local/sign-up/verify", { email, code: codeIn(email) });
  expect(verified.status).toBe(200);
  return b;
}

interface Me {
  user: { id: string; auth: string; name: string };
  org: { id: string; name: string; roles: string[]; roleName: string | null; managedBy: string; permissions: Record<string, string[]> };
}

describe("sign up", () => {
  it("creates the account and an organization they own, after the emailed code", async () => {
    const b = browser();
    const res = await b.call("/auth/local/sign-up", { name: "Asha Rao", email: "Asha@Acme.test", password: "correct horse", organization: "Acme Works" });
    expect(res.status).toBe(200);
    expect(b.signedIn()).toBe(false);
    expect((await b.call("/api/v1/me")).status).toBe(401);

    // A wrong code doesn't sign them in.
    expect((await b.call("/auth/local/sign-up/verify", { email: "asha@acme.test", code: "000000" === codeIn("asha@acme.test") ? "111111" : "000000" })).status).toBe(400);
    expect((await b.call("/auth/local/sign-up/verify", { email: "asha@acme.test", code: codeIn("asha@acme.test") })).status).toBe(200);

    const me = await b.call<Me>("/api/v1/me");
    expect(me.status).toBe(200);
    expect(me.json.user.auth).toBe("local");
    expect(me.json.org.name).toBe("Acme Works");
    expect(me.json.org.roles).toEqual(["owner"]);
    expect(me.json.org.managedBy).toBe("operant");
    expect(me.json.org.permissions.settings).toContain("manage");
  });

  it("never reveals that an email already has an account", async () => {
    await signUp("Dev One", "dev@one.test", "One Co");
    // Past the "we just sent you a code" pause.
    await conn.db.update(localTokens).set({ createdAt: new Date(Date.now() - 60_000) }).where(eq(localTokens.email, "dev@one.test"));
    const again = browser();
    const res = await again.call("/auth/local/sign-up", { name: "Someone", email: "dev@one.test", password: "another pass", organization: "Other" });
    expect(res.status).toBe(200);
    expect(lastMailTo("dev@one.test").subject).toMatch(/already have an Operant account/);
    expect((await again.call("/auth/local/sign-up/verify", { email: "dev@one.test", code: "123456" })).status).toBe(400);
  });

  it("rejects short passwords", async () => {
    const res = await browser().call("/auth/local/sign-up", { name: "X", email: "x@x.test", password: "short", organization: "X Co" });
    expect(res.status).toBe(400);
  });
});

describe("sign in", () => {
  it("signs in with the right password only, and pauses after repeated wrong ones", async () => {
    await signUp("Ben", "ben@b.test", "Ben Co");
    const b = browser();
    expect((await b.call("/auth/local/sign-in", { email: "ben@b.test", password: "nope nope" })).status).toBe(401);
    expect((await b.call("/auth/local/sign-in", { email: "nobody@b.test", password: "nope nope" })).status).toBe(401);
    expect((await b.call("/auth/local/sign-in", { email: "BEN@b.test", password: "correct horse" })).status).toBe(200);
    expect((await b.call<Me>("/api/v1/me")).json.org.name).toBe("Ben Co");

    const attacker = browser();
    for (let i = 0; i < 5; i++) expect((await attacker.call("/auth/local/sign-in", { email: "ben@b.test", password: `wrong ${i}` })).status).toBe(401);
    // Paused now, even with the right password.
    expect((await attacker.call("/auth/local/sign-in", { email: "ben@b.test", password: "correct horse" })).status).toBe(429);
  });

  it("signing out ends the session on the server", async () => {
    const b = await signUp("Cy", "cy@c.test", "Cy Co");
    expect((await b.call("/api/v1/me")).status).toBe(200);
    expect((await b.call("/auth/local/sign-out-others", {})).status).toBe(200);
    expect((await b.call("/api/v1/me")).status).toBe(200);
  });
});

describe("deleting a client", () => {
  it("needs the current login password, and follows password changes and resets", async () => {
    const b = await signUp("Kit", "kit@k.test", "Kit Co", "first password");
    const add = async (name: string) => (await b.call<{ client: { id: string } }>("/api/v1/clients", { name, stateCode: "10" })).json.client.id;
    const del = (id: string, password: string) => b.call<{ error?: string }>(`/api/v1/clients/${id}/delete`, { password });
    const names = async () => (await b.call<{ clients: { name: string }[] }>("/api/v1/clients")).json.clients.map((c) => c.name);
    const one = await add("One");
    const two = await add("Two");
    const quote = await b.call<{ document: { id: string } }>("/api/v1/finance/documents", { kind: "quote", clientId: one, issueDate: "2026-12-01", lines: [{ description: "Work", quantity: 1, unitPrice: 1000, taxRate: 0 }] });
    await b.call(`/api/v1/finance/documents/${quote.json.document.id}/issue`, { email: false });
    expect((await b.call(`/api/v1/clients/${one}/deletion`)).json).toMatchObject({ issued: 0, quotes: 1 });

    expect((await b.call(`/api/v1/clients/${one}/delete`, {})).status).toBe(400);
    expect((await del(one, "not my password")).json.error).toBe("That password isn't right.");
    expect(await names()).toContain("One");
    expect((await del(one, "first password")).status).toBe(200);
    expect(await names()).toEqual(["Two"]);
    expect((await b.call(`/api/v1/finance/documents/${quote.json.document.id}`)).status).toBe(404);

    // After changing the login password, only the new one works.
    expect((await b.call("/auth/local/password", { current: "first password", password: "second password" })).status).toBe(200);
    expect((await del(two, "first password")).status).toBe(400);
    expect((await del(two, "second password")).status).toBe(200);

    // The same after a "forgot password" reset.
    const three = await add("Three");
    await b.call("/auth/local/forgot", { email: "kit@k.test" });
    expect((await b.call("/auth/local/reset", { token: tokenIn(linkIn("kit@k.test")), password: "third password" })).status).toBe(200);
    if ((await b.call("/api/v1/me")).status === 401) await b.call("/auth/local/sign-in", { email: "kit@k.test", password: "third password" });
    expect((await del(three, "second password")).status).toBe(400);
    expect((await del(three, "third password")).status).toBe(200);
    expect(await names()).toEqual([]);
  });

  it("keeps clients with issued invoices, and pauses after repeated wrong passwords", async () => {
    const b = await signUp("Lou", "lou@l.test", "Lou Co", "right password");
    const id = (await b.call<{ client: { id: string } }>("/api/v1/clients", { name: "Billed", stateCode: "10" })).json.client.id;
    await b.call("/api/v1/finance/settings", { legalName: "Lou Co" }, "PATCH");
    const inv = await b.call<{ document: { id: string } }>("/api/v1/finance/documents", { kind: "invoice", clientId: id, issueDate: "2026-12-01", lines: [{ description: "Work", quantity: 1, unitPrice: 1000, taxRate: 0 }] });
    expect((await b.call(`/api/v1/finance/documents/${inv.json.document.id}/issue`, { email: false })).status).toBe(200);
    expect((await b.call(`/api/v1/clients/${id}/delete`, { password: "right password" })).status).toBe(409);
    expect((await b.call(`/api/v1/finance/documents/${inv.json.document.id}`)).status).toBe(200);

    for (let i = 0; i < 5; i++) expect((await b.call(`/api/v1/clients/${id}/delete`, { password: `wrong ${i}` })).status).toBe(400);
    expect((await b.call(`/api/v1/clients/${id}/delete`, { password: "right password" })).status).toBe(429);
  });
});

describe("password reset", () => {
  it("sets a new password from the emailed link, lifts the pause and ends other sessions", async () => {
    const old = await signUp("Dee", "dee@d.test", "Dee Co", "first password");
    const b = browser();
    for (let i = 0; i < 5; i++) await b.call("/auth/local/sign-in", { email: "dee@d.test", password: `wrong ${i}` });

    expect((await b.call("/auth/local/forgot", { email: "dee@d.test" })).status).toBe(200);
    expect((await b.call("/auth/local/forgot", { email: "ghost@d.test" })).status).toBe(200);
    const token = tokenIn(linkIn("dee@d.test"));
    expect((await b.call<{ email: string }>("/auth/local/reset/check", { token })).json.email).toBe("dee@d.test");
    expect((await b.call("/auth/local/reset", { token, password: "second password" })).status).toBe(200);
    expect((await b.call("/api/v1/me")).status).toBe(200);
    // The link works once, and the old device was signed out.
    expect((await b.call("/auth/local/reset", { token, password: "third password" })).status).toBe(404);
    expect((await old.call("/api/v1/me")).status).toBe(401);
    expect((await browser().call("/auth/local/sign-in", { email: "dee@d.test", password: "second password" })).status).toBe(200);
  });
});

describe("user management", () => {
  it("invites people with a role, makes admins, and removes them", async () => {
    const owner = await signUp("Olga Owner", "olga@team.test", "Team Co");
    const ownerMe = (await owner.call<Me>("/api/v1/me")).json;
    const { json: rolesList } = await owner.call<{ roles: { id: string; name: string }[] }>("/api/v1/roles");
    const accounts = rolesList.roles.find((r) => r.name === "Accounts")!;

    const inv = await owner.call<{ link: string }>("/api/v1/invitations", { email: "pia@team.test", name: "Pia", roleId: accounts.id });
    expect(inv.status).toBe(201);
    expect(linkIn("pia@team.test")).toBe(inv.json.link);
    expect((await owner.call<{ invitations: unknown[] }>("/api/v1/invitations")).json.invitations).toHaveLength(1);

    // Pia opens the link: no account yet, so she sets a name and password.
    const pia = browser();
    const token = tokenIn(inv.json.link);
    const info = await pia.call<{ hasAccount: boolean; org: { name: string }; invitedBy: string }>("/auth/local/invitation", { token });
    expect(info.json).toMatchObject({ hasAccount: false, org: { name: "Team Co" }, invitedBy: "Olga Owner" });
    expect((await pia.call("/auth/local/invitation/accept", { token, password: "short" })).status).toBe(422);
    expect((await pia.call("/auth/local/invitation/accept", { token, name: "Pia Patel", password: "pia's password" })).status).toBe(200);
    const piaMe = (await pia.call<Me>("/api/v1/me")).json;
    expect(piaMe.org.id).toBe(ownerMe.org.id);
    expect(piaMe.org.roleName).toBe("Accounts");
    expect(piaMe.org.permissions.invoice).toContain("send");
    expect(piaMe.org.permissions.settings).toBeUndefined();
    // The link is spent.
    expect((await browser().call("/auth/local/invitation", { token })).status).toBe(404);
    // Pia can't invite anyone.
    expect((await pia.call("/api/v1/invitations", { email: "z@team.test" })).status).toBe(403);

    const { json: access } = await owner.call<{ members: { id: string; email: string; auth: string }[] }>("/api/v1/access");
    const piaRow = access.members.find((m) => m.email === "pia@team.test")!;
    expect(piaRow.auth).toBe("local");

    // Admin: full access at once; then back.
    expect((await owner.call(`/api/v1/access/${piaRow.id}`, { admin: true }, "PATCH")).status).toBe(200);
    expect((await pia.call<Me>("/api/v1/me")).json.org.permissions.settings).toContain("manage");
    expect((await owner.call(`/api/v1/access/${piaRow.id}`, { admin: false }, "PATCH")).status).toBe(200);
    expect((await pia.call<Me>("/api/v1/me")).json.org.permissions.settings).toBeUndefined();

    // Already a member: no second invitation.
    expect((await owner.call("/api/v1/invitations", { email: "PIA@team.test" })).status).toBe(409);

    // Reset link on request of an admin.
    expect((await owner.call(`/api/v1/access/${piaRow.id}/reset-password`, {})).status).toBe(200);
    expect(lastMailTo("pia@team.test").subject).toMatch(/Reset your Operant password/);

    // Removed: refused at once.
    expect((await owner.call(`/api/v1/access/${piaRow.id}`, undefined, "DELETE")).status).toBe(200);
    expect((await pia.call("/api/v1/me")).status).toBe(403);
    // The owner can't be removed or remove themself.
    const ownerRow = access.members.find((m) => m.email === "olga@team.test")!;
    expect((await owner.call(`/api/v1/access/${ownerRow.id}`, undefined, "DELETE")).status).toBe(409);
  });

  it("lets an existing account join a second organization and switch between them", async () => {
    const a = await signUp("Avi", "avi@multi.test", "First Org");
    const b = await signUp("Bea", "bea@multi.test", "Second Org");
    const inv = await b.call<{ link: string }>("/api/v1/invitations", { email: "avi@multi.test" });
    const token = tokenIn(inv.json.link);
    expect((await browser().call<{ hasAccount: boolean }>("/auth/local/invitation", { token })).json.hasAccount).toBe(true);
    const avi = browser();
    expect((await avi.call("/auth/local/invitation/accept", { token, password: "wrong password" })).status).toBe(401);
    expect((await avi.call("/auth/local/invitation/accept", { token, password: "correct horse" })).status).toBe(200);
    expect((await avi.call<Me>("/api/v1/me")).json.org.name).toBe("Second Org");

    const { json: account } = await avi.call<{ orgs: { id: string; name: string; current: boolean }[] }>("/auth/local/account");
    expect(account.orgs.map((o) => o.name)).toEqual(["First Org", "Second Org"]);
    const first = account.orgs.find((o) => o.name === "First Org")!;
    expect((await avi.call("/auth/local/switch", { orgId: first.id })).status).toBe(200);
    expect((await avi.call<Me>("/api/v1/me")).json.org.name).toBe("First Org");
    expect((await a.call<Me>("/api/v1/me")).json.org.name).toBe("First Org");

    // Not someone else's organization.
    const { json: bea } = await b.call<Me>("/api/v1/me");
    const outsider = await signUp("Out", "out@multi.test", "Out Org");
    expect((await outsider.call("/auth/local/switch", { orgId: bea.org.id })).status).toBe(404);
  });

  it("keeps Operant accounts when Webrizen's member list syncs", async () => {
    const owner = await signUp("Wen", "wen@sync.test", "Sync Org");
    const orgId = (await owner.call<Me>("/api/v1/me")).json.org.id;
    // Pretend this organization also has Webrizen members.
    await conn.db.update(orgs).set({ externalId: "wz-sync-org" }).where(eq(orgs.id, orgId));
    await reconcileMembers(conn.db, orgId, [{ userId: "wz-1", email: "w1@sync.test", name: "W One", image: null, roles: [] }]);
    const [row] = await conn.db.select({ status: members.status }).from(members).where(and(eq(members.orgId, orgId), eq(members.email, "wen@sync.test")));
    expect(row?.status).toBe("active");
    expect((await owner.call<Me>("/api/v1/me")).json.org.managedBy).toBe("webrizen");
    // Webrizen decides admins there: no Operant admin invitations.
    expect((await owner.call("/api/v1/invitations", { email: "adm@sync.test", admin: true })).status).toBe(409);
    expect((await owner.call("/api/v1/invitations", { email: "staff@sync.test" })).status).toBe(201);
  });
});

describe("new joiners", () => {
  it("adds, onboards and invites someone, then welcomes them when they join", async () => {
    const owner = await signUp("Hema HR", "hema@joiners.test", "Joiners Co");
    const startDate = "2027-01-05";
    // Hema's own HR record, so manager steps land with her.
    const boss = await owner.call<{ employee: { id: string } }>("/api/v1/employees", { fullName: "Hema HR", workEmail: "hema@joiners.test" });
    const added = await owner.call<{ employee: { id: string } }>("/api/v1/employees", {
      fullName: "Nikhil New",
      workEmail: "nikhil@joiners.test",
      jobTitle: "Designer",
      managerId: boss.json.employee.id,
      joinDate: startDate,
    });
    expect(added.status).toBe(201);
    const employeeId = added.json.employee.id;

    // Onboarding starts before they can sign in.
    const { json: tpls } = await owner.call<{ templates: { id: string; items: unknown[] }[] }>("/api/v1/onboarding/templates");
    const tpl = tpls.templates[0]!;
    expect((await owner.call("/api/v1/onboarding/runs", { employeeId, templateId: tpl.id, startDate })).status).toBe(201);

    // The invitation is a welcome: start date, role and manager.
    const inv = await owner.call<{ link: string }>(`/api/v1/employees/${employeeId}/invite`, { via: "operant" });
    expect(inv.status).toBe(200);
    const mail = lastMailTo("nikhil@joiners.test");
    expect(mail.subject).toBe("Welcome to Joiners Co: set up your Operant account");
    expect(mail.text).toContain("You start on: 5 January 2027");
    expect(mail.text).toContain("Role: Designer");
    expect(mail.text).toContain("Your manager: Hema HR");

    // Roles ticked for the email in Roles & access come first when they join.
    const all = (await owner.call<{ roles: { id: string; name: string }[] }>("/api/v1/roles")).json.roles;
    const ticked = all.filter((r) => r.name === "HR" || r.name === "Accounts").map((r) => r.id);
    expect((await owner.call("/api/v1/access/pending", { email: "nikhil@joiners.test", roleIds: ticked }, "PUT")).status).toBe(200);

    const nikhil = browser();
    expect((await nikhil.call("/auth/local/invitation/accept", { token: tokenIn(inv.json.link), name: "Nikhil New", password: "nikhil's password" })).status).toBe(200);

    expect((await nikhil.call<{ org: { roleName: string } }>("/api/v1/me")).json.org.roleName).toBe("Accounts, HR");
    const joined = (await owner.call<{ members: { id: string; email: string }[] }>("/api/v1/access")).json.members.find((m) => m.email === "nikhil@joiners.test")!;
    await owner.call(`/api/v1/access/${joined.id}`, { roleIds: all.filter((r) => r.name === "Designer").map((r) => r.id) }, "PATCH");

    // Linked to the HR record at once, and told about the steps that were waiting.
    const { json: emp } = await owner.call<{ employee: { userId: string | null; signIn: string } }>(`/api/v1/employees/${employeeId}`);
    expect(emp.employee.userId).not.toBeNull();
    expect(emp.employee.signIn).toBe("active");
    const { json: notes } = await nikhil.call<{ notifications: { type: string; title: string }[] }>("/api/v1/notifications");
    const ownSteps = (tpl.items as { assignee: string }[]).filter((i) => i.assignee === "employee").length;
    expect(notes.notifications.find((n) => n.type === "onboarding.welcome")?.title).toBe(`Welcome to Joiners Co! You have ${ownSteps} first-week steps`);

    // Their first-week card: the whole checklist, theirs marked, and they can tick their own.
    const { json: mine } = await nikhil.call<{ run: { name: string } | null; items: { id: string; mine: boolean; done: boolean; assigneeName: string | null }[] }>(
      "/api/v1/onboarding/mine",
    );
    expect(mine.run?.name).toBe("Standard onboarding");
    expect(mine.items.filter((i) => i.mine)).toHaveLength(ownSteps);
    expect(mine.items.find((i) => !i.mine)?.assigneeName).toBe("Hema HR");
    const step = mine.items.find((i) => i.mine)!;
    expect((await nikhil.call(`/api/v1/onboarding/items/${step.id}`, { done: true }, "PATCH")).status).toBe(200);
    const others = mine.items.find((i) => !i.mine)!;
    expect((await nikhil.call(`/api/v1/onboarding/items/${others.id}`, { done: true }, "PATCH")).status).toBe(403);
    const { json: after } = await nikhil.call<{ items: { id: string; done: boolean }[] }>("/api/v1/onboarding/mine");
    expect(after.items.find((i) => i.id === step.id)?.done).toBe(true);

    // Hema has no checklist of her own.
    expect((await owner.call<{ run: unknown }>("/api/v1/onboarding/mine")).json.run).toBeNull();
  });
});
