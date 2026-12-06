import { Avatar, Badge, Button, cn } from "@operant/ui";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowRight, Check, ExternalLink, Info, Sparkles } from "lucide-react";
import { useState } from "react";
import { Checklist, Conversation } from "../components/conversation.tsx";
import { BackLink, Empty, PageSkeleton, PageTitle, Section, SignedIn, useSlug } from "../components/shell.tsx";
import { api, ApiError, longDate, money, type RequestDetail, STATUS, useAction, useRequest } from "../lib/api.ts";
import { BillingDialog } from "./billing.tsx";

const STEPS = ["Requested", "Discussing", "Quote", "Work starts"] as const;
const stepOf = (s: RequestDetail["request"]["status"]) => ({ new: 0, in_discussion: 1, quoted: 2, accepted: 3, started: 3, declined: 1, withdrawn: 0 })[s];

export function RequestPage() {
  return (
    <SignedIn>
      <RequestView />
    </SignedIn>
  );
}

/** Numbered circles joined by a line; done steps get a tick, the current one a ring. */
export function Stepper({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <ol className="flex items-start" aria-label="Progress">
      {steps.map((s, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={s} className="relative flex flex-1 flex-col items-center text-center" aria-current={now ? "step" : undefined}>
            {i > 0 ? <span className={cn("absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2", i <= current ? "bg-brand-solid" : "bg-tertiary")} aria-hidden /> : null}
            <span
              className={cn(
                "relative z-10 flex size-8 items-center justify-center rounded-full text-xs font-semibold transition-colors",
                done && "bg-brand-solid text-white",
                now && "bg-primary text-brand-secondary ring-2 ring-brand-solid ring-offset-2 ring-offset-bg-primary",
                !done && !now && "bg-primary text-quaternary ring-1 ring-primary",
              )}
            >
              {done ? <Check className="size-4" /> : i + 1}
            </span>
            <span className={cn("mt-2 px-1 text-xs sm:text-sm", done || now ? "font-semibold text-primary" : "text-tertiary")}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

function RequestView() {
  const slug = useSlug();
  const { id } = useParams({ strict: false }) as { id: string };
  const { data, error } = useRequest(slug, id);
  const [billing, setBilling] = useState(false);

  const decide = useAction((d: "accept" | "decline") => api(`portal/orgs/${slug}/requests/${id}/quote/${d}`, { method: "POST" }), {
    success: "Thanks, we've let the team know",
    onError: (e) => {
      if (e instanceof ApiError && e.code === "billing_required") {
        setBilling(true);
        return true;
      }
    },
  });
  const withdraw = useAction(() => api(`portal/orgs/${slug}/requests/${id}/withdraw`, { method: "POST" }), { success: "Request withdrawn" });

  if (error) return <Empty title="We couldn't open this request">{error.message}</Empty>;
  if (!data) return <PageSkeleton />;
  const r = data.request;
  const closed = r.status === "declined" || r.status === "withdrawn";
  const waiting = r.quote?.status === "sent";

  return (
    <div>
      <PageTitle
        back={<BackLink to="/$slug">Home</BackLink>}
        eyebrow={
          <span className="flex flex-wrap items-center gap-2">
            <span>{r.label}</span>
            <span aria-hidden>·</span>
            <span>Sent {longDate(r.createdAt)}</span>
          </span>
        }
        title={r.title}
        actions={
          <Badge tone={STATUS[r.status].tone} pill dot className="text-sm">
            {STATUS[r.status].label}
          </Badge>
        }
      />

      {r.project ? (
        <Link
          to="/$slug/projects/$id"
          params={{ slug, id: r.project.id }}
          className="card-link brand-wash group mb-6 flex items-center gap-4 rounded-2xl border border-brand/40 p-4 shadow-xs hover:shadow-md sm:p-5"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-solid text-white">
            <Sparkles className="size-5" />
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block font-semibold text-primary">Work has started</span>
            <span className="block text-secondary">Follow it on the project {r.project.name}.</span>
          </span>
          <ArrowRight className="size-5 text-brand-secondary transition group-hover:translate-x-0.5" />
        </Link>
      ) : null}

      {!closed ? (
        <div className="rise rise-1 mb-6 rounded-2xl border border-secondary bg-primary px-2 py-5 shadow-xs sm:px-6">
          <Stepper steps={STEPS} current={stepOf(r.status)} />
        </div>
      ) : (
        <div className="mb-6 flex gap-3 rounded-2xl border border-secondary bg-primary p-4 text-sm text-secondary shadow-xs">
          <Info className="mt-0.5 size-4 shrink-0 text-fg-quaternary" />
          {r.status === "declined" ? `The team can't take this on.${r.declineReason ? ` ${r.declineReason}` : ""}` : "You withdrew this request."}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          {r.quote ? (
            <section className={cn("overflow-hidden rounded-2xl border shadow-xs", waiting ? "brand-wash border-brand/40" : "border-secondary bg-primary")}>
              <div className="flex flex-wrap items-start gap-4 p-5 sm:p-6">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-primary">Quote {r.quote.number}</h2>
                    <Badge tone={r.quote.status === "accepted" ? "people" : r.quote.status === "declined" ? "danger" : "brand"} pill>
                      {waiting ? "Waiting for you" : r.quote.status[0]!.toUpperCase() + r.quote.status.slice(1)}
                    </Badge>
                  </div>
                  <div className="mt-3 font-mono text-display-sm font-semibold tracking-tight text-primary">{money(r.quote.total, r.quote.currency)}</div>
                  {r.quote.validUntil ? <div className="mt-1 text-sm text-tertiary">Valid until {longDate(r.quote.validUntil)}</div> : null}
                </div>
                <Button asChild>
                  <a href={r.quote.url} target="_blank" rel="noreferrer">
                    View quote <ExternalLink />
                  </a>
                </Button>
              </div>
              {waiting ? (
                <div className="flex flex-wrap items-center gap-3 border-t border-secondary bg-primary/60 px-5 py-4 sm:px-6">
                  <Button variant="primary" size="lg" disabled={decide.isPending} onClick={() => decide.mutate("accept")}>
                    <Check /> Accept quote
                  </Button>
                  <Button variant="ghost" size="lg" disabled={decide.isPending} onClick={() => confirm("Decline this quote? You can keep talking to the team about it.") && decide.mutate("decline")}>
                    Decline
                  </Button>
                  <span className="text-xs text-tertiary sm:ml-auto">Questions first? Ask in the conversation below.</span>
                </div>
              ) : null}
            </section>
          ) : null}

          <Section title="Conversation" description={r.handler ? `With ${r.handler.name}` : "With the team"}>
            <Conversation
              slug={slug}
              messages={data.messages}
              postPath={`portal/orgs/${slug}/requests/${id}/messages`}
              disabled={r.project ? "This conversation continues on the project." : closed ? "This request is closed." : undefined}
            />
          </Section>
        </div>

        <div className="space-y-6">
          {r.handler ? (
            <section className="flex items-center gap-4 rounded-2xl border border-secondary bg-primary p-5 shadow-xs">
              <Avatar name={r.handler.name} src={r.handler.image} className="size-12" />
              <div className="min-w-0">
                <div className="eyebrow">Looking after you</div>
                <div className="mt-0.5 truncate font-semibold text-primary">{r.handler.name}</div>
                {r.handler.jobTitle ? <div className="truncate text-sm text-tertiary">{r.handler.jobTitle}</div> : null}
              </div>
            </section>
          ) : null}

          {!r.project ? (
            <Section title="Documents">
              <Checklist slug={slug} items={data.documents} />
            </Section>
          ) : null}

          <Section title="Your request">
            {r.service ? (
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-primary">{r.service.name}</span>
                <Badge tone="neutral">{r.service.priceLabel}</Badge>
              </div>
            ) : null}
            <p className="whitespace-pre-wrap text-sm text-secondary">{r.details || "No details added."}</p>
            {["new", "in_discussion", "quoted"].includes(r.status) ? (
              <Button size="sm" variant="ghost" className="-ml-2 mt-4 text-error-primary" onClick={() => confirm("Withdraw this request?") && withdraw.mutate(undefined)}>
                Withdraw request
              </Button>
            ) : null}
          </Section>
        </div>
      </div>
      {billing ? (
        <BillingDialog
          open
          onOpenChange={setBilling}
          onDone={() => {
            setBilling(false);
            decide.mutate("accept");
          }}
        />
      ) : null}
    </div>
  );
}
