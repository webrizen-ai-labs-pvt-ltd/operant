/*
 * When a quotation is accepted, the work starts: a project is created from the quote and given a lead.
 *
 * - The lead comes only from the organization's list of project leads (Settings → Roles & access),
 *   people in priority order. Of those still with the organization, the one with the least work gets it:
 *   the fewest open tasks assigned to them (as on Work → Workload); a tie goes to the higher place.
 *   With nobody on the list, the project starts without a lead.
 * - If the quote answers a client's service request, the request starts on that project too (as
 *   "Start project" on the request does), using the service's template project when it has one.
 * - Idempotent: a quote that already has a project keeps it.
 */
import { projectKeyFrom } from "@operant/core";
import { clientDocuments, clients, employees, invoiceLines, invoices, members, orgSettings, portalMessages, projects, serviceRequests, services, taskAssignees, tasks } from "@operant/db";
import { and, asc, count, eq, inArray, ne } from "drizzle-orm";
import type { ApiDeps } from "./context.ts";
import { notifyStaff } from "./portal/shared.ts";
import { freeKey, insertProject } from "./routes/work/projects.ts";

type Db = ApiDeps["db"];

export type ProjectLead = {
  employeeId: string;
  name: string;
  jobTitle: string | null;
  /** 1 for first place, and so on. */
  place: number;
  /** Offboarded people stay on the list until removed, but are never picked. */
  available: boolean;
  /** Their sign-in account, for notifications; null if they don't have one. */
  userId: string | null;
  openTasks: number;
  activeProjects: number;
};

/** The organization's project leads in their saved order, with how much each is carrying. */
export async function projectLeads(db: Db, orgId: string): Promise<ProjectLead[]> {
  const [settings] = await db.select({ ids: orgSettings.projectLeadIds }).from(orgSettings).where(eq(orgSettings.orgId, orgId));
  const ids = settings?.ids ?? [];
  if (!ids.length) return [];
  const people = await db
    .select({ employeeId: employees.id, name: employees.fullName, jobTitle: employees.jobTitle, status: employees.status, userId: members.userId, memberStatus: members.status })
    .from(employees)
    .leftJoin(members, eq(members.id, employees.memberId))
    .where(and(eq(employees.orgId, orgId), inArray(employees.id, ids)));
  const open = await db
    .select({ employeeId: taskAssignees.employeeId, n: count() })
    .from(taskAssignees)
    .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
    .where(and(eq(taskAssignees.orgId, orgId), inArray(taskAssignees.employeeId, ids), ne(tasks.status, "done")))
    .groupBy(taskAssignees.employeeId);
  const leading = await db
    .select({ employeeId: projects.leadEmployeeId, n: count() })
    .from(projects)
    .where(and(eq(projects.orgId, orgId), inArray(projects.leadEmployeeId, ids), inArray(projects.status, ["active", "paused"])))
    .groupBy(projects.leadEmployeeId);
  const byId = new Map(people.map((p) => [p.employeeId, p]));
  const openBy = new Map(open.map((r) => [r.employeeId, Number(r.n)]));
  const leadBy = new Map(leading.map((r) => [r.employeeId, Number(r.n)]));
  // Ids of people who have since been deleted drop out; the rest keep the saved order.
  return ids.flatMap((id, i) => {
    const p = byId.get(id);
    if (!p) return [];
    return [
      {
        employeeId: id,
        name: p.name,
        jobTitle: p.jobTitle,
        place: i + 1,
        available: p.status !== "offboarded",
        userId: p.memberStatus === "active" ? p.userId : null,
        openTasks: openBy.get(id) ?? 0,
        activeProjects: leadBy.get(id) ?? 0,
      },
    ];
  });
}

/** Who gets the next project: the fewest open tasks; a tie goes to the higher place on the list. */
export function pickLead(leads: ProjectLead[]) {
  return leads.filter((l) => l.available).sort((a, b) => a.openTasks - b.openTasks || a.place - b.place)[0] ?? null;
}

/**
 * Starts the project for an accepted quote, led by the least busy manager. Returns the project, or
 * null for anything that isn't a quote. A quote that already has a project returns that one.
 */
export async function startProjectFromQuote(deps: ApiDeps, orgId: string, quoteId: string, createdBy: string) {
  const { db } = deps;
  const [quote] = await db.select().from(invoices).where(and(eq(invoices.orgId, orgId), eq(invoices.id, quoteId)));
  if (!quote || quote.kind !== "quote") return null;
  if (quote.projectId) return { projectId: quote.projectId, created: false, lead: null };

  // A client's service request this quote answers, if any.
  const [request] = await db
    .select({ id: serviceRequests.id, title: serviceRequests.title, projectId: serviceRequests.projectId, status: serviceRequests.status, templateProjectId: services.templateProjectId })
    .from(serviceRequests)
    .leftJoin(services, eq(services.id, serviceRequests.serviceId))
    .where(and(eq(serviceRequests.orgId, orgId), eq(serviceRequests.quoteId, quote.id)));
  if (request?.projectId) {
    await db.update(invoices).set({ projectId: request.projectId }).where(eq(invoices.id, quote.id));
    return { projectId: request.projectId, created: false, lead: null };
  }

  const lines = await db.select({ description: invoiceLines.description }).from(invoiceLines).where(eq(invoiceLines.invoiceId, quote.id)).orderBy(asc(invoiceLines.position));
  const [client] = await db.select({ name: clients.name }).from(clients).where(eq(clients.id, quote.clientId));
  const firstLine = (d: string) => d.split("\n")[0]!.trim();
  const name = (request?.title || (lines[0] ? firstLine(lines[0].description) : "") || `${client?.name ?? "Client"} project`).slice(0, 100);
  const description = [`From quotation ${quote.number ?? ""}`.trim(), ...lines.map((l) => `• ${firstLine(l.description)}`)].join("\n").slice(0, 2000);

  const lead = pickLead(await projectLeads(db, orgId));
  const key = await freeKey(db, orgId, projectKeyFrom(name));
  const projectId = await insertProject(
    db,
    orgId,
    { name, description, clientId: quote.clientId, startDate: quote.issueDate, leadEmployeeId: lead?.employeeId ?? null },
    { key, createdBy, template: request?.templateProjectId ? { id: request.templateProjectId } : null },
  );
  await db.update(invoices).set({ projectId }).where(eq(invoices.id, quote.id));

  // The client's request moves onto the project, as "Start project" on the request does.
  if (request && request.status !== "declined" && request.status !== "withdrawn") {
    await db.update(serviceRequests).set({ projectId, status: "started" }).where(eq(serviceRequests.id, request.id));
    await db.update(portalMessages).set({ projectId }).where(eq(portalMessages.requestId, request.id));
    await db.update(clientDocuments).set({ projectId }).where(eq(clientDocuments.requestId, request.id));
    await db.insert(portalMessages).values({ orgId, requestId: request.id, projectId, authorKind: "system", body: `Work has started. This conversation continues on the project ${name}.` });
  }

  if (lead?.userId) {
    await notifyStaff(deps, orgId, [lead.userId], {
      type: "project.assigned",
      title: `You're leading ${name}`,
      body: `Started from accepted quotation ${quote.number ?? ""}`.trim(),
      link: `/work/projects/${projectId}`,
    });
  }
  return { projectId, created: true, lead: lead ? { employeeId: lead.employeeId, name: lead.name } : null };
}
