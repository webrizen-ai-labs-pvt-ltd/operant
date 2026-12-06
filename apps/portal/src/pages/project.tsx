import { Avatar, Badge, cn, Meter, ProgressRing, Skeleton } from "@operant/ui";
import { Link, useParams } from "@tanstack/react-router";
import { Check, ChevronRight, FolderOpen } from "lucide-react";
import { Checklist, Conversation, FileChip } from "../components/conversation.tsx";
import { BackLink, Empty, PageSkeleton, PageTitle, Section, SignedIn, useSlug } from "../components/shell.tsx";
import { longDate, useDocuments, useProject } from "../lib/api.ts";

export function ProjectPage() {
  return (
    <SignedIn>
      <ProjectView />
    </SignedIn>
  );
}

const PROJECT_STATUS = {
  completed: { label: "Completed", tone: "people" },
  on_hold: { label: "On hold", tone: "warning" },
} as const;

function ProjectView() {
  const slug = useSlug();
  const { id } = useParams({ strict: false }) as { id: string };
  const { data, error } = useProject(slug, id);
  if (error) return <Empty title="We couldn't open this project">{error.message}</Empty>;
  if (!data) return <PageSkeleton />;
  const p = data.project;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const status = PROJECT_STATUS[p.status as keyof typeof PROJECT_STATUS] ?? { label: "In progress", tone: "collab" as const };
  const nextIdx = data.milestones.findIndex((m) => !m.completedAt);

  return (
    <div>
      <PageTitle
        back={<BackLink to="/$slug">Home</BackLink>}
        eyebrow="Project"
        title={p.name}
        description={p.description ?? undefined}
        actions={
          <Badge tone={status.tone} pill dot className="text-sm">
            {status.label}
          </Badge>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          <section className="rise rise-1 overflow-hidden rounded-2xl border border-secondary bg-primary shadow-xs">
            <div className="flex flex-wrap items-center gap-5 p-5 sm:p-6">
              <ProgressRing value={pct} size={72} stroke={6} color={p.status === "completed" ? "var(--people)" : undefined}>
                <span className="text-sm font-semibold text-primary">{pct}%</span>
              </ProgressRing>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-primary">Progress</h2>
                <p className="text-sm text-tertiary">
                  {p.total ? `${p.done} of ${p.total} steps done` : "The team is setting up the steps."}
                  {p.dueDate ? ` · due ${longDate(p.dueDate)}` : ""}
                </p>
                <Meter value={p.done} max={Math.max(1, p.total)} className="mt-3 h-1.5 max-w-sm" label="Progress" />
              </div>
            </div>
            {data.milestones.length ? (
              <ol className="border-t border-secondary px-5 py-5 sm:px-6">
                {data.milestones.map((m, i) => {
                  const done = !!m.completedAt;
                  const next = i === nextIdx;
                  const last = i === data.milestones.length - 1;
                  return (
                    <li key={m.id} className="relative flex gap-4 pb-5 last:pb-0">
                      {!last ? <span className={cn("absolute left-[11px] top-7 h-[calc(100%-1.5rem)] w-0.5", done ? "bg-brand-solid" : "bg-tertiary")} aria-hidden /> : null}
                      <span
                        className={cn(
                          "relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                          done && "bg-brand-solid text-white",
                          next && "bg-primary ring-2 ring-brand-solid",
                          !done && !next && "bg-primary ring-1 ring-primary",
                        )}
                      >
                        {done ? <Check className="size-3.5" /> : next ? <span className="size-2 rounded-full bg-brand-solid" /> : null}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                        <span className={cn("text-sm", done ? "text-tertiary" : "font-semibold text-primary")}>{m.name}</span>
                        {next ? (
                          <Badge tone="brand" pill>
                            Up next
                          </Badge>
                        ) : null}
                        <span className="ml-auto text-xs text-tertiary">{done ? `Done ${longDate(m.completedAt)}` : m.dueDate ? `Due ${longDate(m.dueDate)}` : ""}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : null}
          </section>

          <Section title="Conversation" description="Messages and files with your team.">
            <Conversation slug={slug} messages={data.messages} postPath={`portal/orgs/${slug}/projects/${id}/messages`} />
          </Section>
        </div>

        <div className="space-y-6">
          {data.team.length ? (
            <Section title="Your team">
              <ul className="space-y-3">
                {data.team.map((t) => (
                  <li key={t.name} className="flex items-center gap-3">
                    <Avatar name={t.name} src={t.image} className="size-10" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-primary">{t.name}</div>
                      {t.jobTitle ? <div className="truncate text-xs text-tertiary">{t.jobTitle}</div> : null}
                    </div>
                    {t.lead ? <Badge tone="brand">Lead</Badge> : null}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          <Section title="Documents">
            <Checklist slug={slug} items={data.documents} />
          </Section>
        </div>
      </div>
    </div>
  );
}

export function DocumentsPage() {
  const slug = useSlug();
  const { data } = useDocuments(slug);
  const needed = data?.groups.reduce((a, g) => a + g.documents.filter((d) => d.status === "requested" || d.status === "rejected").length, 0) ?? 0;
  return (
    <SignedIn>
      <PageTitle
        eyebrow="Documents"
        title="Your documents"
        description={needed ? `${needed} document${needed === 1 ? " is" : "s are"} waiting for you. Everything you and the team have shared is below.` : "Everything you've shared with the team, and what they've shared with you."}
      />
      {!data ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : data.groups.length === 0 ? (
        <Empty icon={<FolderOpen />} title="No documents yet">
          When the team asks for something, or shares a file with you, it will show up here.
        </Empty>
      ) : (
        <div className="space-y-6">
          {data.groups.map((g) => {
            const accepted = g.documents.filter((d) => d.status === "accepted").length;
            return (
              <section key={g.id} className="overflow-hidden rounded-2xl border border-secondary bg-primary shadow-xs">
                <Link
                  to={g.kind === "project" ? "/$slug/projects/$id" : "/$slug/requests/$id"}
                  params={{ slug, id: g.id }}
                  className="group flex items-center gap-3 border-b border-secondary px-5 py-4 transition-colors hover:bg-secondary/60 sm:px-6"
                >
                  <div className="min-w-0 flex-1">
                    <div className="eyebrow">{g.kind === "project" ? "Project" : "Request"}</div>
                    <h2 className="mt-0.5 truncate text-lg font-semibold text-primary">{g.title}</h2>
                  </div>
                  {g.documents.length ? (
                    <span className="hidden text-sm text-tertiary sm:block">
                      {accepted}/{g.documents.length} accepted
                    </span>
                  ) : null}
                  <ChevronRight className="size-5 text-fg-quaternary transition group-hover:translate-x-0.5" />
                </Link>
                <div className="px-5 py-2 sm:px-6">
                  {g.documents.length ? <Checklist slug={slug} items={g.documents} /> : null}
                  {g.shared.length ? (
                    <div className={g.documents.length ? "border-t border-secondary py-4" : "py-4"}>
                      <h3 className="mb-2 text-sm font-semibold text-secondary">Shared in the conversation</h3>
                      <div className="flex flex-wrap gap-2">
                        {g.shared.map((f) => (
                          <FileChip key={f.id} slug={slug} file={f} />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </SignedIn>
  );
}
