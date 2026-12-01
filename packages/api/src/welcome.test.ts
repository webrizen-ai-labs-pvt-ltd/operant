import { allPermissions } from "@operant/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApi, viewer } from "./test-utils.ts";

/* A Webrizen member signing in for the first time gets the same welcome as an invited account. */

let t: Awaited<ReturnType<typeof createTestApi>>;

beforeAll(async () => {
  t = await createTestApi({
    boss: viewer("boss", "wel-org", ["owner"], allPermissions()),
    neha: viewer("neha", "wel-org", [], {}, "neha@wel.test"),
  });
}, 60_000);
afterAll(() => t.close());

describe("first sign-in through Webrizen", () => {
  it("links the HR record and points them to waiting onboarding steps, once", async () => {
    await t.call("boss", "/me");
    const added = await t.call<{ employee: { id: string } }>("boss", "/employees", { fullName: "Neha Joiner", workEmail: "neha@wel.test", joinDate: "2027-02-01" });
    const { json: tpls } = await t.call<{ templates: { id: string }[] }>("boss", "/onboarding/templates");
    expect((await t.call("boss", "/onboarding/runs", { employeeId: added.json.employee.id, templateId: tpls.templates[0]!.id, startDate: "2027-02-01" })).status).toBe(201);

    // Neha's first request creates her membership.
    expect((await t.call("neha", "/me")).status).toBe(200);
    const welcome = async () =>
      (await t.call<{ notifications: { type: string }[] }>("neha", "/notifications")).json.notifications.filter((n) => n.type === "onboarding.welcome");
    expect(await welcome()).toHaveLength(1);
    const { json: emp } = await t.call<{ employee: { userId: string | null } }>("boss", `/employees/${added.json.employee.id}`);
    expect(emp.employee.userId).toBe("neha");

    // Later requests don't welcome her again.
    await t.call("neha", "/me");
    expect(await welcome()).toHaveLength(1);
    expect((await t.call<{ items: { mine: boolean }[] }>("neha", "/onboarding/mine")).json.items.some((i) => i.mine)).toBe(true);
  });
});
