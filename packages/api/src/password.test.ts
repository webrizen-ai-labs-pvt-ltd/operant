import { allPermissions, ROLE_PRESETS, type Viewer } from "@operant/core";
import { members } from "@operant/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type PasswordAccount, passwordSessionValid, reconcileMembers } from "./index.ts";
import { viewerForAccount } from "./password/service.ts";
import { captureMailer, createTestApi, viewer } from "./test-utils.ts";

/* Acme: Hana (owner, signs in with Webrizen), Mo (member, can't add people). */
const viewers: Record<string, Viewer> = {
  hana: viewer("hana", "acme", ["owner"], allPermissions()),
  mo: viewer("mo", "acme", ["member"], ROLE_PRESETS.member!),
};

// Stands in for the cloud's cookie: remembers who signed in, and lets tests act as them.
const sessions: PasswordAccount[] = [];
const signIn = (a: PasswordAccount) => {
  sessions.push(a);
  viewers[a.email] = viewerForAccount(a);
};

const { mailer, sent } = captureMailer();
let t: Awaited<ReturnType<typeof createTestApi>>;

const add = async (fullName: string, workEmail: string) =>
  (await t.call<{ employee: { id: string } }>("hana", "/employees", { fullName, workEmail })).json.employee.id;
const employee = async (id: string) => (await t.call<{ employee: { signIn: string } }>("hana", `/employees/${id}`)).json.employee;
const linkToken = () => /set-password\?token=([A-Za-z0-9_-]+)/.exec(sent.at(-1)!.html)![1]!;
const login = (email: string, password: string) => t.call<{ error?: string }>(null, "/auth/password/login", { email, password });

let priya = "";
const PRIYA_PASSWORD = "correct horse battery";

beforeAll(async () => {
  t = await createTestApi(viewers, { mailer, passwordSessions: { start: async (_c, a) => signIn(a) } });
  for (const v of ["hana", "mo"]) await t.call(v, "/me");
}, 60_000);

afterAll(async () => t?.close());

describe("inviting someone to sign in with a password", () => {
  it("emails a set-password link and remembers the role", async () => {
    priya = await add("Priya Shah", "priya@acme.test");
    const r = await t.call<{ emailed: boolean; link: string | null }>("hana", `/employees/${priya}/password-invite`, {});
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ emailed: true, link: null });
    expect(sent.at(-1)!.to).toBe("priya@acme.test");
    expect((await employee(priya)).signIn).toBe("invited");
  });

  it("needs permission to add people", async () => {
    expect((await t.call("mo", `/employees/${priya}/password-invite`, {})).status).toBe(403);
  });

  it("won't give a password to someone who signs in with Webrizen", async () => {
    const id = await add("Hana Ito", "hana@acme.test");
    const r = await t.call<{ error: string }>("hana", `/employees/${id}/password-invite`, {});
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/signs in with Webrizen/);
  });
});

describe("choosing a password from the link", () => {
  let token = "";

  it("shows who the link is for", async () => {
    token = linkToken();
    const r = await t.call<{ purpose: string; email: string; orgName: string }>(null, `/auth/password/token?token=${token}`);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ purpose: "invite", email: "priya@acme.test", orgName: "acme" });
  });

  it("rejects a short password", async () => {
    expect((await t.call(null, "/auth/password/set", { token, password: "short" })).status).toBe(400);
  });

  it("sets it, signs them in as a member with the default role, and links their profile", async () => {
    const r = await t.call(null, "/auth/password/set", { token, password: PRIYA_PASSWORD });
    expect(r.status).toBe(200);
    const account = sessions.at(-1)!;
    expect(account.userId).toMatch(/^local:/);
    expect(account.org.id).toBe("acme");
    const me = await t.call<{ user: { signIn: string }; org: { roleName: string } }>("priya@acme.test", "/me");
    expect(me.status).toBe(200);
    expect(me.json.user.signIn).toBe("password");
    expect(me.json.org.roleName).toBe("Staff");
    expect((await employee(priya)).signIn).toBe("active");
  });

  it("works only once", async () => {
    expect((await t.call(null, "/auth/password/set", { token, password: "another long password" })).status).toBe(410);
  });

  it("can't be sent again once they have a password", async () => {
    expect((await t.call("hana", `/employees/${priya}/password-invite`, {})).status).toBe(409);
  });
});

describe("signing in", () => {
  it("accepts the right password, any letter case in the email", async () => {
    expect((await login("Priya@Acme.test", PRIYA_PASSWORD)).status).toBe(200);
  });

  it("answers the same for a wrong password and an unknown email", async () => {
    const wrong = await login("priya@acme.test", "not the password");
    const unknown = await login("nobody@acme.test", "not the password");
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.json.error).toBe(unknown.json.error);
  });

  it("locks an email for a while after repeated failures", async () => {
    for (let i = 0; i < 5; i++) await login("ghost@acme.test", "guess number " + i);
    expect((await login("ghost@acme.test", "guess number 6")).status).toBe(429);
  });

  it("keeps password members when Webrizen's member list syncs", async () => {
    const { db } = t;
    const [org] = await db.select({ orgId: members.orgId }).from(members).where(eq(members.userId, "hana"));
    await reconcileMembers(db, org!.orgId, [{ userId: "hana", email: "hana@acme.test", name: "Hana", image: null, roles: ["owner"] }]);
    const [p] = await db.select({ status: members.status }).from(members).where(eq(members.userId, sessions.at(-1)!.userId));
    expect(p!.status).toBe("active");
    expect((await login("priya@acme.test", PRIYA_PASSWORD)).status).toBe(200);
  });
});

describe("forgot password", () => {
  it("answers the same for unknown emails, and sends nothing", async () => {
    const before = sent.length;
    expect((await t.call(null, "/auth/password/forgot", { email: "nobody@acme.test" })).status).toBe(200);
    expect(sent.length).toBe(before);
  });

  it("emails a link that sets a new password and ends older sessions", async () => {
    const old = sessions.at(-1)!;
    expect(await passwordSessionValid(t.db, old.userId, old.tokenVersion)).toBe(true);
    expect((await t.call(null, "/auth/password/forgot", { email: "priya@acme.test" })).status).toBe(200);
    const r = await t.call<{ purpose: string }>(null, `/auth/password/token?token=${linkToken()}`);
    expect(r.json.purpose).toBe("reset");
    expect((await t.call(null, "/auth/password/set", { token: linkToken(), password: "a brand new password" })).status).toBe(200);
    expect(await passwordSessionValid(t.db, old.userId, old.tokenVersion)).toBe(false);
    expect((await login("priya@acme.test", PRIYA_PASSWORD)).status).toBe(401);
    expect((await login("priya@acme.test", "a brand new password")).status).toBe(200);
  });
});

describe("changing the password while signed in", () => {
  it("checks the current password, then ends other sessions", async () => {
    const before = sessions.at(-1)!;
    expect((await t.call("priya@acme.test", "/auth/password/change", { current: "wrong one", password: "yet another password" })).status).toBe(422);
    expect((await t.call("priya@acme.test", "/auth/password/change", { current: "a brand new password", password: "yet another password" })).status).toBe(200);
    expect(await passwordSessionValid(t.db, before.userId, before.tokenVersion)).toBe(false);
    expect(await passwordSessionValid(t.db, sessions.at(-1)!.userId, sessions.at(-1)!.tokenVersion)).toBe(true);
  });

  it("isn't for Webrizen accounts", async () => {
    expect((await t.call("hana", "/auth/password/change", { current: "x", password: "yet another password" })).status).toBe(409);
  });
});

describe("offboarding", () => {
  it("stops sign-in, and open invitations stop working", async () => {
    const ravi = await add("Ravi Kumar", "ravi@acme.test");
    await t.call("hana", `/employees/${ravi}/password-invite`, {});
    const raviToken = linkToken();

    expect((await t.call("hana", `/employees/${priya}/offboard`, { exitDate: "2026-12-01" })).status).toBe(200);
    const r = await login("priya@acme.test", "yet another password");
    expect(r.status).toBe(401);
    expect((await t.call("priya@acme.test", "/me")).status).toBe(403);

    expect((await t.call("hana", `/employees/${ravi}/offboard`, { exitDate: "2026-12-01" })).status).toBe(200);
    expect((await t.call(null, `/auth/password/token?token=${raviToken}`)).status).toBe(404);
  });
});
