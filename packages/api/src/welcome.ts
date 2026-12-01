import { type Db, employees, members, notifications, onboardingItems, onboardingRuns, orgs } from "@operant/db";
import { and, count, eq, isNull, sql } from "drizzle-orm";

/**
 * Someone signed in to an organization for the first time. Link them to their HR record (by work
 * email) straight away, and if onboarding already started for them, tell them about the steps
 * that are theirs: they were assigned before this person could sign in, so nobody told them.
 */
export async function welcomeNewMember(db: Db, orgId: string, member: { id: string; userId: string; email: string }) {
  const [already] = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.orgId, orgId), eq(employees.memberId, member.id))).limit(1);
  const [employee] =
    already
      ? [already]
      : await db
          .update(employees)
          .set({ memberId: member.id })
          .where(
            and(
              eq(employees.orgId, orgId),
              isNull(employees.memberId),
              sql`lower(${employees.workEmail}) = ${member.email.toLowerCase()}`,
              sql`${employees.status} <> 'offboarded'`,
            ),
          )
          .returning({ id: employees.id });
  if (!employee) return { linked: false, steps: 0 };

  const [open] = await db
    .select({ n: count() })
    .from(onboardingItems)
    .innerJoin(onboardingRuns, eq(onboardingRuns.id, onboardingItems.runId))
    .where(and(eq(onboardingItems.orgId, orgId), eq(onboardingItems.assigneeEmployeeId, employee.id), isNull(onboardingItems.doneAt), isNull(onboardingRuns.completedAt)));
  const steps = Number(open?.n ?? 0);
  if (steps > 0) {
    const [org] = await db.select({ name: orgs.name }).from(orgs).where(eq(orgs.id, orgId));
    await db.insert(notifications).values({
      orgId,
      recipientId: member.userId,
      type: "onboarding.welcome",
      title: `Welcome to ${org?.name ?? "the team"}! You have ${steps === 1 ? "1 first-week step" : `${steps} first-week steps`}`,
      body: "Your checklist is on your home page.",
      link: "/",
    });
  }
  return { linked: true, steps };
}

/** Whether this is someone's first sign-in to the organization (no row yet, or never seen). */
export async function firstSignIn(db: Db, orgId: string, userId: string) {
  const [row] = await db
    .select({ lastSeenAt: members.lastSeenAt })
    .from(members)
    .where(and(eq(members.orgId, orgId), eq(members.userId, userId)))
    .limit(1);
  return !row || row.lastSeenAt === null;
}
