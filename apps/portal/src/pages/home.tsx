import { Badge, Button, cn, Meter, Skeleton } from "@operant/ui";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BellDot,
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  FileUp,
  FolderKanban,
  Inbox,
  Mail,
  Phone,
  ReceiptText,
  Send,
  Upload,
} from "lucide-react";
import type { ReactNode } from "react";
import { UploadButton } from "../components/conversation.tsx";
import {
  Empty,
  OrgMark,
  PageSkeleton,
  Section,
  useSlug,
} from "../components/shell.tsx";
import {
  type Home,
  longDate,
  money,
  STATUS,
  useBilling,
  useDocuments,
  useHome,
  useMe,
  useOrgPage,
} from "../lib/api.ts";
import { ServiceCatalog } from "./services.tsx";

type AttentionItem = Home["attention"][number];

/** Signed out: what the firm offers. Signed in: what's going on and what needs the client. */
export function OrgHomePage() {
  const slug = useSlug();
  const { data: me, isLoading } = useMe(slug);
  if (isLoading) return <PageSkeleton />;
  return me ? <Dashboard /> : <Landing />;
}

const HOW = [
  [
    "Request a service",
    "Pick what you need and tell us a little about it. No payment up front.",
  ],
  [
    "Share and discuss",
    "Upload documents securely and talk to the people working with you.",
  ],
  [
    "Follow the work",
    "See progress as it happens, approve quotes and pay invoices online.",
  ],
] as const;

function Landing() {
  const slug = useSlug();
  const { data } = useOrgPage(slug);
  if (!data) return <PageSkeleton />;
  const { org } = data;
  return (
    <div className="space-y-14">
      <section className="rise relative overflow-hidden rounded-3xl border border-secondary bg-primary shadow-xs">
        <div
          className="dot-grid pointer-events-none absolute inset-0"
          aria-hidden
        />
        <div className="relative grid gap-10 p-6 sm:p-10 lg:grid-cols-[1fr_320px] lg:p-12">
          <div>
            <OrgMark
              name={org.name}
              logo={org.logo}
              className="size-16 rounded-2xl text-lg"
            />
            <h1 className="mt-6 max-w-2xl text-balance text-display-sm font-semibold tracking-tight text-primary sm:text-display-md">
              {org.name}
            </h1>
            <p className="mt-4 max-w-xl text-lg text-tertiary">
              {org.tagline ??
                "Request a service, share documents and follow the work, all in one place."}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button variant="primary" size="lg" asChild>
                <Link to="/$slug/sign-in" params={{ slug }}>
                  Sign in with email <ArrowRight />
                </Link>
              </Button>
              <Button size="lg" asChild>
                <a href="#services">See {data.services.length} services</a>
              </Button>
            </div>
            <p className="mt-3 text-sm text-tertiary">
              New here? Signing in creates your account. No password needed.
            </p>
          </div>

          {org.email || org.phone ? (
            <aside className="h-fit rounded-2xl border border-secondary bg-secondary/60 p-5 backdrop-blur-sm">
              <div className="eyebrow">Talk to us</div>
              <ul className="mt-3 space-y-1">
                {org.email ? (
                  <li>
                    <a
                      href={`mailto:${org.email}`}
                      className="flex min-h-11 items-center gap-3 rounded-lg text-sm font-medium text-secondary hover:text-primary"
                    >
                      <Mail className="size-4 text-fg-quaternary" />{" "}
                      <span className="truncate">{org.email}</span>
                    </a>
                  </li>
                ) : null}
                {org.phone ? (
                  <li>
                    <a
                      href={`tel:${org.phone.replace(/\s/g, "")}`}
                      className="flex min-h-11 items-center gap-3 rounded-lg text-sm font-medium text-secondary hover:text-primary"
                    >
                      <Phone className="size-4 text-fg-quaternary" />{" "}
                      {org.phone}
                    </a>
                  </li>
                ) : null}
              </ul>
            </aside>
          ) : null}
        </div>

        <ol className="relative grid border-t border-secondary bg-secondary/40 sm:grid-cols-3">
          {HOW.map(([t, d], i) => (
            <li
              key={t}
              className={cn(
                "flex gap-4 p-6 sm:p-8",
                i > 0 && "border-t border-secondary sm:border-l sm:border-t-0",
              )}
            >
              <span className="font-mono text-sm font-medium text-brand-secondary">
                0{i + 1}
              </span>
              <div>
                <div className="font-semibold text-primary">{t}</div>
                <p className="mt-1 text-sm text-tertiary">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="services" className="scroll-mt-24">
        <div className="mb-6">
          <div className="eyebrow mb-2">What we do</div>
          <h2 className="text-display-xs font-semibold text-primary">
            Services
          </h2>
        </div>
        <ServiceCatalog services={data.services} />
      </section>
    </div>
  );
}

function Dashboard() {
  const slug = useSlug();
  const { data: me } = useMe(slug);
  const { data } = useHome(slug);
  const first = me?.user.name?.split(" ")[0];
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const active = data?.projects.filter((p) => p.status !== "completed") ?? [];
  const openRequests =
    data?.requests.filter(
      (r) => !r.projectId && !["declined", "withdrawn"].includes(r.status),
    ) ?? [];

  return (
    <div>
      <div className="rise mb-8 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <div className="eyebrow mb-2">
            {new Date().toLocaleDateString("en-IN", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </div>
          <h1 className="text-display-xs font-semibold text-primary sm:text-display-sm">
            {greeting}
            {first ? `, ${first}` : ""}
          </h1>
          <p className="mt-2 text-md text-tertiary">
            {data ? summary(data) : " "}
          </p>
        </div>
        {/* On desktop the sidebar carries this button. */}
        <Button variant="primary" size="lg" className="lg:hidden" asChild>
          <Link to="/$slug/services" params={{ slug }}>
            <Send /> Request a service
          </Link>
        </Button>
      </div>

      {!data ? (
        <PageSkeleton />
      ) : (
        <div className="space-y-6">
          <div className="rise rise-1 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatLink
              to="/$slug"
              hash="attention"
              icon={<BellDot />}
              label="Needs you"
              value={String(data.attention.length)}
              hint={
                data.attention.length ? "Quotes and invoices" : "All caught up"
              }
              accent={data.attention.length > 0}
            />
            <StatLink
              to="/$slug"
              hash="work"
              icon={<FolderKanban />}
              label="Work in progress"
              value={String(active.length)}
              hint={
                active.length
                  ? `${active.reduce((a, p) => a + p.done, 0)} steps done so far`
                  : "Nothing started yet"
              }
            />
            <StatLink
              to="/$slug"
              hash="requests"
              icon={<Inbox />}
              label="Open requests"
              value={String(openRequests.length)}
              hint={openRequests.length ? "Being discussed" : "None open"}
            />
            <StatLink
              to="/$slug/billing"
              icon={<ReceiptText />}
              label="To pay"
              value={money(data.due.amount, data.due.currency)}
              hint={
                data.due.count
                  ? `${data.due.count} open invoice${data.due.count === 1 ? "" : "s"}`
                  : "You're all paid up"
              }
              mono
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
            <div className="min-w-0 space-y-6">
              <Attention slug={slug} data={data} />
              <DocumentsToSubmit slug={slug} />

              <section id="work" className="scroll-mt-24">
                <Section
                  title="Your work"
                  description="Projects the team is working on for you."
                  flush
                >
                  {data.projects.length === 0 ? (
                    <div className="p-5 sm:p-6">
                      <Empty
                        icon={<FolderKanban />}
                        title="No work in progress"
                      >
                        Once the team starts on a request, you'll follow it here
                        step by step.
                      </Empty>
                    </div>
                  ) : (
                    <ul className="grid gap-px bg-border-secondary sm:grid-cols-2">
                      {data.projects.map((p, i) => {
                        const pct = p.total
                          ? Math.round((p.done / p.total) * 100)
                          : 0;
                        // An odd last card takes the full row, so no empty grey cell is left beside it.
                        const lastOdd =
                          i === data.projects.length - 1 &&
                          data.projects.length % 2 === 1;
                        return (
                          <li
                            key={p.id}
                            className={cn(
                              "bg-primary",
                              lastOdd && "sm:col-span-2",
                            )}
                          >
                            <Link
                              to="/$slug/projects/$id"
                              params={{ slug, id: p.id }}
                              className="group flex h-full flex-col gap-4 p-5 transition-colors hover:bg-secondary/60 sm:p-6"
                            >
                              <div className="flex items-start gap-3">
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-semibold text-primary">
                                    {p.name}
                                  </div>
                                  <div className="mt-0.5 text-sm text-tertiary">
                                    {p.dueDate
                                      ? `Due ${longDate(p.dueDate)}`
                                      : p.status === "completed"
                                        ? "Completed"
                                        : "No due date"}
                                  </div>
                                </div>
                                {p.unread ? (
                                  <Badge tone="brand" pill dot>
                                    {p.unread} new
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="mt-auto">
                                <div className="mb-1.5 flex items-center justify-between text-xs">
                                  <span className="text-tertiary">
                                    {p.total
                                      ? `${p.done} of ${p.total} steps`
                                      : "Getting started"}
                                  </span>
                                  <span className="font-mono font-medium text-secondary">
                                    {pct}%
                                  </span>
                                </div>
                                <Meter
                                  value={p.done}
                                  max={Math.max(1, p.total)}
                                  className="h-1.5"
                                  color={
                                    p.status === "completed"
                                      ? "var(--people)"
                                      : undefined
                                  }
                                  label="Progress"
                                />
                                {p.docsNeeded ? (
                                  <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-utility-amber-700">
                                    <Upload className="size-3.5" />{" "}
                                    {p.docsNeeded} document
                                    {p.docsNeeded === 1 ? "" : "s"} needed
                                  </div>
                                ) : null}
                              </div>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Section>
              </section>
            </div>

            <div className="min-w-0 space-y-6">
              <RecentBilling slug={slug} />
              <section id="requests" className="scroll-mt-24">
                <Section
                  title="Requests"
                  flush
                  action={
                    <span className="pt-1 text-sm text-tertiary">
                      {data.requests.length || ""}
                    </span>
                  }
                >
                  {data.requests.length === 0 ? (
                    <div className="p-5">
                      <Empty
                        icon={<Inbox />}
                        title="No requests yet"
                        action={
                          <Button size="sm" asChild>
                            <Link to="/$slug/services" params={{ slug }}>
                              Browse services
                            </Link>
                          </Button>
                        }
                      />
                    </div>
                  ) : (
                    <ul className="divide-y divide-border-secondary">
                      {data.requests.map((r) => (
                        <li key={r.id}>
                          <Link
                            to={
                              r.projectId
                                ? "/$slug/projects/$id"
                                : "/$slug/requests/$id"
                            }
                            params={{ slug, id: r.projectId ?? r.id }}
                            className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-secondary/60"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                {r.unread ? (
                                  <span
                                    className="size-2 shrink-0 rounded-full bg-brand-solid"
                                    aria-label="New messages"
                                  />
                                ) : null}
                                <span className="truncate text-sm font-semibold text-primary">
                                  {r.title}
                                </span>
                              </div>
                              <div className="mt-0.5 text-xs text-tertiary">
                                <span className="font-mono">{r.label}</span> ·{" "}
                                {longDate(r.updatedAt)}
                              </div>
                            </div>
                            <Badge tone={STATUS[r.status].tone} pill>
                              {STATUS[r.status].label}
                            </Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Every document the team is still waiting for, across requests and projects, with an upload button on each. */
function DocumentsToSubmit({ slug }: { slug: string }) {
  const { data } = useDocuments(slug);
  if (!data) return <Skeleton className="h-40 rounded-2xl" />;
  const items = data.groups.flatMap((g) =>
    g.documents
      .filter((d) => d.status === "requested" || d.status === "rejected")
      .map((d) => ({ ...d, group: g })),
  );
  return (
    <section id="documents" className="scroll-mt-24">
      <Section
        title="Documents to submit"
        description={
          items.length
            ? "The team needs these to carry on with your work."
            : undefined
        }
        flush
        action={
          items.length ? (
            <Link
              to="/$slug/documents"
              params={{ slug }}
              className="pt-1 text-sm font-semibold text-brand-secondary hover:underline"
            >
              All documents
            </Link>
          ) : null
        }
      >
        {items.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-5 text-sm text-tertiary sm:px-6">
            <CheckCircle2 className="size-4 text-fg-success-primary" /> Nothing
            to submit right now.
          </p>
        ) : (
          <ul className="divide-y divide-border-secondary">
            {items.map((d) => (
              <li
                key={d.id}
                className="flex items-center gap-3 px-5 py-4 sm:gap-4 sm:px-6"
              >
                <span
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-lg",
                    d.status === "rejected"
                      ? "bg-utility-red-50 text-utility-red-700"
                      : "bg-utility-blue-50 text-utility-blue-700",
                  )}
                >
                  <FileUp className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-primary">
                      {d.name}
                    </span>
                    <Badge
                      tone={d.status === "rejected" ? "danger" : "warning"}
                      pill
                      dot
                    >
                      {d.status === "rejected" ? "Upload again" : "Needed"}
                    </Badge>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-tertiary">
                    For{" "}
                    <Link
                      to={
                        d.group.kind === "project"
                          ? "/$slug/projects/$id"
                          : "/$slug/requests/$id"
                      }
                      params={{ slug, id: d.group.id }}
                      className="font-medium text-secondary hover:underline"
                    >
                      {d.group.title}
                    </Link>
                    {d.hint ? ` · ${d.hint}` : ""}
                  </div>
                  {d.status === "rejected" && d.note ? (
                    <p className="mt-1 text-xs text-error-primary">{d.note}</p>
                  ) : null}
                </div>
                <UploadButton slug={slug} item={d} />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </section>
  );
}

const KIND_LABEL = {
  invoice: "Invoice",
  quote: "Quote",
  credit_note: "Credit note",
} as const;

/** The three newest quotes or invoices, each opening its page with a Download PDF button. */
function RecentBilling({ slug }: { slug: string }) {
  const { data } = useBilling(slug);
  if (!data) return <Skeleton className="h-48 rounded-2xl" />;
  // The API already returns the newest first.
  const recent = data.documents.slice(0, 3);
  return (
    <Section
      title="Recent quotes and invoices"
      flush
      action={
        data.documents.length > 3 ? (
          <Link
            to="/$slug/billing"
            params={{ slug }}
            className="pt-1 text-sm font-semibold text-brand-secondary hover:underline"
          >
            View all
          </Link>
        ) : null
      }
    >
      {recent.length === 0 ? (
        <p className="px-5 py-5 text-sm text-tertiary">
          Quotes and invoices from the team will appear here.
        </p>
      ) : (
        <ul className="divide-y divide-border-secondary">
          {recent.map((d) => (
            <li key={d.id}>
              <a
                href={d.url}
                target="_blank"
                rel="noreferrer"
                className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-secondary/60"
                aria-label={`Download ${KIND_LABEL[d.kind]} ${d.number}`}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-fg-quaternary">
                  {d.kind === "quote" ? (
                    <FileText className="size-4" />
                  ) : (
                    <ReceiptText className="size-4" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-primary">
                    {KIND_LABEL[d.kind]}{" "}
                    <span className="font-mono font-medium">{d.number}</span>
                  </span>
                  <span className="block text-xs text-tertiary">
                    {longDate(d.issueDate)} ·{" "}
                    <span className="font-mono">
                      {money(d.total, d.currency)}
                    </span>
                  </span>
                </span>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg text-fg-quaternary transition-colors group-hover:bg-primary group-hover:text-brand-secondary">
                  <Download className="size-4" />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** A summary number that takes you to the list behind it. */
function StatLink({
  to,
  hash,
  icon,
  label,
  value,
  hint,
  accent,
  mono,
}: {
  to: "/$slug" | "/$slug/billing";
  hash?: string;
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
  mono?: boolean;
}) {
  const slug = useSlug();
  return (
    <Link
      to={to}
      params={{ slug }}
      hash={hash}
      className={cn(
        "card-link flex min-w-0 flex-col rounded-2xl border bg-primary p-4 shadow-xs hover:shadow-md sm:p-5",
        accent ? "border-brand/50" : "border-secondary hover:border-primary",
      )}
    >
      <div className="flex items-center gap-2 text-sm font-medium text-tertiary">
        <span
          className={cn(
            "[&_svg]:size-4",
            accent ? "text-brand-secondary" : "text-fg-quaternary",
          )}
        >
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </div>
      <div
        className={cn(
          "mt-3 truncate text-display-xs font-semibold tracking-tight text-primary",
          mono && "font-mono",
        )}
      >
        {value}
      </div>
      <div className="mt-1 truncate text-xs text-tertiary sm:text-sm">
        {hint}
      </div>
    </Link>
  );
}

function summary(d: Home) {
  const parts: string[] = [];
  const quotes = d.attention.filter((a) => a.kind === "quote").length;
  const bills = d.attention.length - quotes;
  if (quotes)
    parts.push(`${quotes} quote${quotes === 1 ? "" : "s"} waiting for you`);
  if (bills) parts.push(`${bills} invoice${bills === 1 ? "" : "s"} to pay`);
  const active = d.projects.filter((p) => p.status !== "completed").length;
  if (active)
    parts.push(`${active} project${active === 1 ? "" : "s"} under way`);
  return parts.length
    ? `${parts.join(", ")}.`
    : "You're all caught up. Here's where things stand.";
}

/** The one list that matters most: each row says what to do, not just what it is. */
function Attention({ slug, data }: { slug: string; data: Home }) {
  if (data.attention.length === 0) {
    return (
      <div className="rise flex items-center gap-4 rounded-2xl border border-secondary bg-primary p-5 shadow-xs sm:p-6">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-utility-green-50 text-fg-success-primary">
          <CheckCircle2 className="size-6" />
        </span>
        <div>
          <div className="font-semibold text-primary">You're all caught up</div>
          <p className="text-sm text-tertiary">
            No quotes waiting for you and no invoices to pay.
          </p>
        </div>
      </div>
    );
  }
  return (
    <section
      className="rise brand-wash overflow-hidden rounded-2xl border border-brand/40 shadow-xs"
      aria-labelledby="attention"
    >
      <div className="flex items-center gap-3 px-5 pt-5 sm:px-6">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-solid opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex size-2.5 rounded-full bg-brand-solid" />
        </span>
        <h2 id="attention" className="text-lg font-semibold text-primary">
          Needs your attention
        </h2>
        <span className="ml-auto rounded-full bg-brand-solid px-2 py-0.5 text-xs font-semibold text-white">
          {data.attention.length}
        </span>
      </div>
      <ul className="space-y-2 p-3 sm:p-4">
        {data.attention.map((a) => (
          <li key={`${a.kind}-${a.number}`}>
            <AttentionRow slug={slug} item={a} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const rowClass =
  "group flex items-center gap-3 rounded-xl border border-secondary bg-primary p-3 shadow-xs transition hover:border-primary hover:shadow-md sm:gap-4 sm:p-4";

/** A quote opens its request (to accept or decline there); an invoice opens its page to view and pay. */
function AttentionRow({
  slug,
  item: a,
}: {
  slug: string;
  item: AttentionItem;
}) {
  const quote = a.kind === "quote";
  const Icon = quote ? FileText : ReceiptText;
  const body = (
    <>
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-lg",
          quote
            ? "bg-brand-primary text-brand-secondary"
            : a.overdue
              ? "bg-utility-red-50 text-utility-red-700"
              : "bg-utility-amber-50 text-utility-amber-700",
        )}
      >
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-semibold text-primary">
            {quote ? "Quote" : "Invoice"}{" "}
            <span className="font-mono font-medium">{a.number}</span>
          </span>
          <Badge
            tone={quote ? "brand" : a.overdue ? "danger" : "warning"}
            pill
            dot
          >
            {quote ? "Waiting for you" : a.overdue ? "Overdue" : "To pay"}
          </Badge>
        </span>
        <span className="mt-0.5 block truncate text-xs text-tertiary">
          {quote ? a.title : null}
          {quote && a.dueDate ? ` · valid until ${longDate(a.dueDate)}` : null}
          {!quote ? (
            a.dueDate ? (
              <span
                className={a.overdue ? "font-medium text-error-primary" : ""}
              >
                Due {longDate(a.dueDate)}
              </span>
            ) : (
              "No due date"
            )
          ) : null}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-mono text-sm font-semibold text-primary">
          {money(a.amount, a.currency)}
        </span>
        <span className="hidden items-center justify-end gap-1 text-xs font-semibold text-brand-secondary sm:flex">
          {quote ? "Review quote" : "View and pay"}
          {quote ? (
            <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" />
          ) : (
            <ExternalLink className="size-3.5" />
          )}
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-fg-quaternary sm:hidden" />
    </>
  );
  if (!quote && a.url) {
    return (
      <a href={a.url} target="_blank" rel="noreferrer" className={rowClass}>
        {body}
      </a>
    );
  }
  const id = a.path.split("/")[2];
  return quote && id ? (
    <Link to="/$slug/requests/$id" params={{ slug, id }} className={rowClass}>
      {body}
    </Link>
  ) : (
    <Link to="/$slug/billing" params={{ slug }} className={rowClass}>
      {body}
    </Link>
  );
}
