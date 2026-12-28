import { allPermissions } from "@operant/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApi, viewer } from "./test-utils.ts";

/*
 * Accepting a quote starts its project. Its lead comes only from the organization's list of project
 * leads (Settings → Roles & access): the one with the fewest open tasks, a tie going to the higher place.
 * Acme: Boss (owner), Mia, Max and Sue (members); Ann and Bob have HR records but no accounts.
 * Solo: an organization that never set up its list.
 */
const viewers = {
  boss: viewer("boss", "acme", ["owner"], allPermissions()),
  mia: viewer("mia", "acme", [], {}),
  max: viewer("max", "acme", [], {}),
  sue: viewer("sue", "acme", [], {}),
  solo: viewer("solo", "solo", ["owner"], allPermissions()),
};

let t: Awaited<ReturnType<typeof createTestApi>>;
const emp: Record<string, string> = {};
let clientId = "";

type Detail = { document: { status: string }; project: { id: string; name: string } | null };
type Project = { project: { name: string; clientId: string | null; startDate: string | null; leadEmployeeId: string | null; description: string | null } };
type Leads = { leads: { employeeId: string; name: string; place: number; openTasks: number }[]; next: { name: string } | null };

const line = (description: string, rupees: number) => ({ description, quantity: 1, unitPrice: rupees * 100, taxRate: 18, hsnSac: "998314" });
const setLeads = (names: string[], who = "boss") => t.call(who, "/project-leads", { employeeIds: names.map((n) => emp[n]) }, "PUT");

/** Creates and sends a quote, then accepts it the way staff do (the "Accepted" button). */
async function acceptedQuote(who: string, client: string, description: string) {
  const id = (await t.call<{ document: { id: string } }>(who, "/finance/documents", { kind: "quote", clientId: client, issueDate: "2026-11-20", lines: [line(description, 5000)] })).json.document.id;
  await t.call(who, `/finance/documents/${id}/issue`, { email: false });
  const res = await t.call<{ project: { id: string; created: boolean; leadName: string | null } | null }>(who, `/finance/documents/${id}/quote-status`, { status: "accepted" });
  return { id, res };
}

/** Gives someone open tasks on a scratch project. */
async function busy(name: string, n: number) {
  const project = (await t.call<{ project: { id: string } }>("boss", "/projects", { name: `${name}'s backlog` })).json.project.id;
  for (let i = 1; i <= n; i++) await t.call("boss", "/tasks", { projectId: project, title: `Task ${i}`, assigneeIds: [emp[name]] });
}

beforeAll(async () => {
  t = await createTestApi(viewers);
  for (const v of Object.keys(viewers)) await t.call(v, "/me");
  const access = (await t.call<{ members: { id: string; userId: string }[] }>("boss", "/access")).json.members;
  for (const name of ["mia", "max", "sue", "ann", "bob"]) {
    const memberId = access.find((m) => m.userId === name)?.id;
    emp[name] = (await t.call<{ employee: { id: string } }>("boss", "/employees", { fullName: name[0]!.toUpperCase() + name.slice(1), workEmail: `${name}@acme.test`, memberId })).json.employee.id;
  }
  await busy("mia", 2); // Mia: 2 open tasks. Max, Sue, Ann, Bob: none.
  clientId = (await t.call<{ client: { id: string } }>("boss", "/clients", { name: "Rahul Shop", stateCode: "10", country: "IN", currency: "INR" })).json.client.id;
}, 60_000);

afterAll(async () => t?.close());

describe("project leads list", () => {
  it("starts empty, and only admins can set it, with real people, once each", async () => {
    expect((await t.call<Leads>("boss", "/project-leads")).json).toEqual({ leads: [], next: null });
    expect((await setLeads(["mia", "max"], "mia")).status).toBe(403);
    expect((await t.call("boss", "/project-leads", { employeeIds: [emp.mia, emp.mia] }, "PUT")).status).toBe(422);
    expect((await t.call("boss", "/project-leads", { employeeIds: ["00000000-0000-7000-8000-000000000000"] }, "PUT")).status).toBe(422);
    expect((await setLeads(["mia", "max"])).status).toBe(200);
    // Anyone in the organization can read it (creating a quotation checks it), in the saved order.
    const leads = (await t.call<Leads>("sue", "/project-leads")).json;
    expect(leads.leads.map((l) => [l.name, l.place, l.openTasks])).toEqual([
      ["Mia", 1, 2],
      ["Max", 2, 0],
    ]);
    expect(leads.next?.name).toBe("Max");
  });
});

describe("projects from accepted quotes", () => {
  it("starts a project from the quote, led by the person on the list with the least work", async () => {
    const { id, res } = await acceptedQuote("boss", clientId, "Website design\nHome and about pages");
    expect(res.status).toBe(200);
    // Sue has no tasks at all, but she isn't on the list, so she's never picked.
    expect(res.json.project).toMatchObject({ created: true, leadName: "Max" });

    const detail = (await t.call<Detail>("boss", `/finance/documents/${id}`)).json;
    expect(detail.project?.name).toBe("Website design");
    const p = (await t.call<Project>("boss", `/projects/${detail.project!.id}`)).json.project;
    expect(p).toMatchObject({ name: "Website design", clientId, startDate: "2026-11-20", leadEmployeeId: emp.max });
    expect(p.description).toContain("• Website design");

    const notes = (await t.call<{ notifications: { title: string }[] }>("max", "/notifications")).json.notifications;
    expect(notes.some((n) => n.title === "You're leading Website design")).toBe(true);
  });

  it("doesn't start a second project when the same quote is accepted again", async () => {
    const { id } = await acceptedQuote("boss", clientId, "Logo refresh");
    const first = (await t.call<Detail>("boss", `/finance/documents/${id}`)).json.project!.id;
    await t.call("boss", `/finance/documents/${id}/quote-status`, { status: "sent" });
    const again = await t.call<{ project: { id: string; created: boolean } }>("boss", `/finance/documents/${id}/quote-status`, { status: "accepted" });
    expect(again.json.project).toMatchObject({ id: first, created: false });
  });

  it("goes to whoever has fewer open tasks, whatever their place", async () => {
    await busy("max", 3); // Max: 3, Mia: 2.
    const { res } = await acceptedQuote("boss", clientId, "Brochure");
    expect(res.json.project).toMatchObject({ created: true, leadName: "Mia" });
  });

  it("breaks a tie by place on the list, and works for people without an account", async () => {
    expect((await setLeads(["bob", "ann"])).status).toBe(200); // both have no tasks
    expect((await acceptedQuote("boss", clientId, "Catalogue")).res.json.project).toMatchObject({ leadName: "Bob" });
    expect((await setLeads(["ann", "bob"])).status).toBe(200);
    expect((await acceptedQuote("boss", clientId, "Flyers")).res.json.project).toMatchObject({ leadName: "Ann" });
  });

  it("starts the project without a lead when nobody is on the list", async () => {
    const solo = (await t.call<{ client: { id: string } }>("solo", "/clients", { name: "Solo Client", stateCode: "10", country: "IN", currency: "INR" })).json.client.id;
    const { id, res } = await acceptedQuote("solo", solo, "Consulting");
    expect(res.json.project).toMatchObject({ created: true, leadName: null });
    const projectId = (await t.call<Detail>("solo", `/finance/documents/${id}`)).json.project!.id;
    expect((await t.call<Project>("solo", `/projects/${projectId}`)).json.project.leadEmployeeId).toBeNull();
  });

  it("does nothing for declined quotes", async () => {
    const id = (await t.call<{ document: { id: string } }>("boss", "/finance/documents", { kind: "quote", clientId, issueDate: "2026-11-20", lines: [line("Declined work", 100)] })).json.document.id;
    await t.call("boss", `/finance/documents/${id}/issue`, { email: false });
    const res = await t.call<{ project: unknown }>("boss", `/finance/documents/${id}/quote-status`, { status: "declined" });
    expect(res.json.project).toBeNull();
    expect((await t.call<Detail>("boss", `/finance/documents/${id}`)).json.project).toBeNull();
  });
});
