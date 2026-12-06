import { Badge, Button, cn, Meter } from "@operant/ui";
import { Link } from "@tanstack/react-router";
import { ArrowRight, BellDot, CheckCircle2, ChevronRight, FileText, FolderKanban, Inbox, Mail, MessageSquare, Phone, ReceiptText, Send, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { Empty, OrgMark, PageSkeleton, Section, useSlug } from "../components/shell.tsx";
import { type Home, longDate, money, STATUS, useHome, useMe, useOrgPage } from "../lib/api.ts";
import { ServiceCatalog } from "./services.tsx";

/** "/requests/<id>" → a typed link inside this portal. */
function attentionLink(slug: string, path: string) {
  const [, kind, id] = path.split("/");
  if (kind === "requests" && id) return { to: "/$slug/requests/$id" as const, params: { slug, id } };
  if (kind === "projects" && id) return { to: "/$slug/projects/$id" as const, params: { slug, id } };
  return { to: "/$slug/billing" as const, params: { slug } };
}

const ATTENTION = {
  quote: { icon: FileText, verb: "Review quote", tone: "text-brand-secondary bg-brand-primary" },
  documents: { icon: Upload, verb: "Upload", tone: "text-utility-blue-700 bg-utility-blue-50" },
  message: { icon: MessageSquare, verb: "Reply", tone: "text-utility-neutral-700 bg-utility-neutral-100" },
  invoice: { icon: ReceiptText, verb: "Pay", tone: "text-utility-amber-700 bg-utility-amber-50" },
} as const;

/** Signed out: what the firm offers. Signed in: what's going on and what needs the client. */
export function OrgHomePage() {
  const slug = useSlug();
  const { data: me, isLoading } = useMe(slug);
  if (isLoading) return <PageSkeleton />;
  return me ? <Dashboard /> : <Landing />;
}

const HOW = [
  ["Request a service", "Pick what you need and tell us a little about it. No payment up front."],
  ["Share and discuss", "Upload documents securely and talk to the people working with you."],
  ["Follow the work", "See progress as it happens, approve quotes and pay invoices online."],
] as const;

function Landing() {
  const slug = useSlug();
  const { data } = useOrgPage(slug);
  if (!data) return <PageSkeleton />;
  const { org } = data;
  return (
    <div className="space-y-14">
      <section className="rise relative overflow-hidden rounded-3xl border border-secondary bg-primary shadow-xs">
        <div className="dot-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative grid gap-10 p-6 sm:p-10 lg:grid-cols-[1fr_320px] lg:p-12">
          <div>
            <OrgMark name={org.name} logo={org.logo} className="size-16 rounded-2xl text-lg" />
            <h1 className="mt-6 max-w-2xl text-balance text-display-sm font-semibold tracking-tight text-primary sm:text-display-md">{org.name}</h1>
            <p className="mt-4 max-w-xl text-lg text-tertiary">{org.tagline ?? "Request a service, share documents and follow the work, all in one place."}</p>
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
            <p className="mt-3 text-sm text-tertiary">New here? Signing in creates your account. No password needed.</p>
          </div>

          {org.email || org.phone ? (
            <aside className="h-fit rounded-2xl border border-secondary bg-secondary/60 p-5 backdrop-blur-sm">
              <div className="eyebrow">Talk to us</div>
              <ul className="mt-3 space-y-1">
                {org.email ? (
                  <li>
                    <a href={`mailto:${org.email}`} className="flex min-h-11 items-center gap-3 rounded-lg text-sm font-medium text-secondary hover:text-primary">
                      <Mail className="size-4 text-fg-quaternary" /> <span className="truncate">{org.email}</span>
                    </a>
                  </li>
                ) : null}
                {org.phone ? (
                  <li>
                    <a href={`tel:${org.phone.replace(/\s/g, "")}`} className="flex min-h-11 items-center gap-3 rounded-lg text-sm font-medium text-secondary hover:text-primary">
                      <Phone className="size-4 text-fg-quaternary" /> {org.phone}
                    </a>
                  </li>
                ) : null}
              </ul>
            </aside>
          ) : null}
        </div>

        <ol className="relative grid border-t border-secondary bg-secondary/40 sm:grid-cols-3">
          {HOW.map(([t, d], i) => (
            <li key={t} className={cn("flex gap-4 p-6 sm:p-8", i > 0 && "border-t border-secondary sm:border-l sm:border-t-0")}>
              <span className="font-mono text-sm font-medium text-brand-secondary">0{i + 1}</span>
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
          <h2 className="text-display-xs font-semibold text-primary">Services</h2>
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
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const active = data?.projects.filter((p) => p.status !== "completed") ?? [];
  const openRequests = data?.requests.filter((r) => !r.projectId && !["declined", "withdrawn"].includes(r.status)) ?? [];

  return (
    <div>
      <div className="rise mb-8 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <div className="eyebrow mb-2">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div>
          <h1 className="text-display-xs font-semibold text-primary sm:text-display-sm">
            {greeting}
            {first ? `, ${first}` : ""}
          </h1>
          <p className="mt-2 text-md text-tertiary">{data ? summary(data) : " "}</p>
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
              hint={data.attention.length ? "Waiting on your reply" : "All caught up"}
              accent={data.attention.length > 0}
            />
            <StatLink to="/$slug" hash="work" icon={<FolderKanban />} label="Work in progress" value={String(active.length)} hint={active.length ? `${active.reduce((a, p) => a + p.done, 0)} steps done so far` : "Nothing started yet"} />
            <StatLink to="/$slug" hash="requests" icon={<Inbox />} label="Open requests" value={String(openRequests.length)} hint={openRequests.length ? "Being discussed" : "None open"} />
            <StatLink
              to="/$slug/billing"
              icon={<ReceiptText />}
              label="To pay"
              value={money(data.due.amount, data.due.currency)}
              hint={data.due.count ? `${data.due.count} open invoice${data.due.count === 1 ? "" : "s"}` : "You're all paid up"}
              mono
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
            <div className="min-w-0 space-y-6">
              <Attention slug={slug} data={data} />

              <section id="work" className="scroll-mt-24">
                <Section title="Your work" description="Projects the team is working on for you." flush>
                  {data.projects.length === 0 ? (
                    <div className="p-5 sm:p-6">
                      <Empty icon={<FolderKanban />} title="No work in progress">
                        Once the team starts on a request, you'll follow it here step by step.
                      </Empty>
                    </div>
                  ) : (
                    <ul className="grid gap-px bg-border-secondary sm:grid-cols-2">
                      {data.projects.map((p) => {
                        const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
                        return (
                          <li key={p.id} className="bg-primary">
                            <Link to="/$slug/projects/$id" params={{ slug, id: p.id }} className="group flex h-full flex-col gap-4 p-5 transition-colors hover:bg-secondary/60 sm:p-6">
                              <div className="flex items-start gap-3">
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-semibold text-primary">{p.name}</div>
                                  <div className="mt-0.5 text-sm text-tertiary">{p.dueDate ? `Due ${longDate(p.dueDate)}` : p.status === "completed" ? "Completed" : "No due date"}</div>
                                </div>
                                {p.unread ? (
                                  <Badge tone="brand" pill dot>
                                    {p.unread} new
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="mt-auto">
                                <div className="mb-1.5 flex items-center justify-between text-xs">
                                  <span className="text-tertiary">{p.total ? `${p.done} of ${p.total} steps` : "Getting started"}</span>
                                  <span className="font-mono font-medium text-secondary">{pct}%</span>
                                </div>
                                <Meter value={p.done} max={Math.max(1, p.total)} className="h-1.5" color={p.status === "completed" ? "var(--people)" : undefined} label="Progress" />
                                {p.docsNeeded ? (
                                  <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-utility-amber-700">
                                    <Upload className="size-3.5" /> {p.docsNeeded} document{p.docsNeeded === 1 ? "" : "s"} needed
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

            <section id="requests" className="scroll-mt-24">
              <Section title="Requests" flush action={<span className="pt-1 text-sm text-tertiary">{data.requests.length || ""}</span>}>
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
                          to={r.projectId ? "/$slug/projects/$id" : "/$slug/requests/$id"}
                          params={{ slug, id: r.projectId ?? r.id }}
                          className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-secondary/60"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {r.unread ? <span className="size-2 shrink-0 rounded-full bg-brand-solid" aria-label="New messages" /> : null}
                              <span className="truncate text-sm font-semibold text-primary">{r.title}</span>
                            </div>
                            <div className="mt-0.5 text-xs text-tertiary">
                              <span className="font-mono">{r.label}</span> · {longDate(r.updatedAt)}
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
      )}
    </div>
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
        <span className={cn("[&_svg]:size-4", accent ? "text-brand-secondary" : "text-fg-quaternary")}>{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className={cn("mt-3 truncate text-display-xs font-semibold tracking-tight text-primary", mono && "font-mono")}>{value}</div>
      <div className="mt-1 truncate text-xs text-tertiary sm:text-sm">{hint}</div>
    </Link>
  );
}

function summary(d: Home) {
  const parts: string[] = [];
  if (d.attention.length) parts.push(`${d.attention.length} thing${d.attention.length === 1 ? "" : "s"} need${d.attention.length === 1 ? "s" : ""} you`);
  const active = d.projects.filter((p) => p.status !== "completed").length;
  if (active) parts.push(`${active} project${active === 1 ? "" : "s"} under way`);
  return parts.length ? `${parts.join(", ")}.` : "You're all caught up. Here's where things stand.";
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
          <p className="text-sm text-tertiary">Nothing needs you right now. We'll show it here when it does.</p>
        </div>
      </div>
    );
  }
  return (
    <section className="rise brand-wash overflow-hidden rounded-2xl border border-brand/40 shadow-xs" aria-labelledby="attention">
      <div className="flex items-center gap-3 px-5 pt-5 sm:px-6">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-solid opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex size-2.5 rounded-full bg-brand-solid" />
        </span>
        <h2 id="attention" className="text-lg font-semibold text-primary">
          Needs your attention
        </h2>
        <span className="ml-auto rounded-full bg-brand-solid px-2 py-0.5 text-xs font-semibold text-white">{data.attention.length}</span>
      </div>
      <ul className="space-y-2 p-3 sm:p-4">
        {data.attention.map((a, i) => {
          const k = ATTENTION[a.kind];
          const Icon = k.icon;
          return (
            <li key={i}>
              <Link
                {...attentionLink(slug, a.path)}
                className="group flex items-center gap-3 rounded-xl border border-secondary bg-primary p-3 shadow-xs transition hover:border-primary hover:shadow-md sm:gap-4 sm:p-4"
              >
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", k.tone)}>
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-primary">{a.title}</span>
                  {a.kind === "invoice" && a.detail ? <span className="block font-mono text-sm text-tertiary">{money(Number(a.detail), data.due.currency)}</span> : null}
                </span>
                <span className="hidden items-center gap-1 text-sm font-semibold text-brand-secondary sm:inline-flex">
                  {k.verb} <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                </span>
                <ChevronRight className="size-5 text-fg-quaternary sm:hidden" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
