import { Button, cn, Field, Input, Skeleton, Textarea } from "@operant/ui";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ArrowRight, CalendarClock, FileText, IndianRupee, MessageCircleQuestion, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { BackLink, Empty, PageSkeleton, PageTitle, Section, useSlug } from "../components/shell.tsx";
import { api, type Service, useAction, useMe, useOrgPage } from "../lib/api.ts";

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function ServiceGrid({ services }: { services: Service[] }) {
  const slug = useSlug();
  if (!services.length) return <Empty title="No services listed yet">Send a general request and the team will help.</Empty>;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {services.map((s) => (
        <li key={s.id}>
          <Link
            to="/$slug/services/$id"
            params={{ slug, id: s.id }}
            className="card-link group flex h-full flex-col rounded-2xl border border-secondary bg-primary shadow-xs hover:border-primary hover:shadow-lg"
          >
            <div className="flex-1 p-5">
              {s.category ? <span className="eyebrow text-brand-secondary">{s.category}</span> : null}
              <h3 className="mt-1.5 text-md font-semibold text-primary">{s.name}</h3>
              {s.summary ? <p className="mt-1.5 line-clamp-3 text-sm text-tertiary">{s.summary}</p> : null}
            </div>
            <div className="flex items-center gap-3 border-t border-secondary px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-primary">{s.priceLabel}</div>
                {s.deliveryDays ? <div className="text-xs text-tertiary">Usually {days(s.deliveryDays)}</div> : null}
              </div>
              <span className="flex size-9 items-center justify-center rounded-full bg-secondary text-fg-quaternary transition-colors group-hover:bg-brand-solid group-hover:text-white">
                <ArrowRight className="size-4" />
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** All services, with a filter by category when there's more than one. */
export function ServiceCatalog({ services }: { services: Service[] }) {
  const [category, setCategory] = useState<string | null>(null);
  const categories = useMemo(() => [...new Set(services.map((s) => s.category).filter((c): c is string => !!c))], [services]);
  const shown = category ? services.filter((s) => s.category === category) : services;
  return (
    <div>
      {categories.length > 1 ? (
        <div className="-mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 scrollbar-hide sm:mx-0 sm:px-0" role="group" aria-label="Filter services">
          {[null, ...categories].map((c) => {
            const n = c ? services.filter((s) => s.category === c).length : services.length;
            return (
              <button
                key={c ?? "all"}
                type="button"
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  "focus-ring inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset transition-colors",
                  category === c ? "bg-brand-solid text-white ring-transparent" : "bg-primary text-secondary ring-primary hover:bg-secondary",
                )}
              >
                {c ?? "All"}
                <span className={cn("text-xs", category === c ? "text-white/75" : "text-quaternary")}>{n}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <ServiceGrid services={shown} />
    </div>
  );
}

export function ServicesPage() {
  const slug = useSlug();
  const { data } = useOrgPage(slug);
  return (
    <div>
      <PageTitle eyebrow="Services" title="What can we help with?" description="Choose a service to see what's involved and request it. Not sure? Send a general request and the team will help." />
      {data ? (
        <div className="space-y-6">
          <ServiceCatalog services={data.services} />
          <Link
            to="/$slug/services/$id"
            params={{ slug, id: "other" }}
            className="card-link group flex items-center gap-4 rounded-2xl border border-dashed border-primary bg-primary p-5 hover:border-brand hover:shadow-md"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-fg-quaternary">
              <MessageCircleQuestion className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-primary">Something else?</span>
              <span className="block text-sm text-tertiary">Describe what you need in a few lines. The team will reply here.</span>
            </span>
            <ArrowRight className="size-5 text-fg-quaternary transition group-hover:translate-x-0.5 group-hover:text-brand-secondary" />
          </Link>
        </div>
      ) : (
        <Skeleton className="h-64 rounded-2xl" />
      )}
    </div>
  );
}

const NEXT = ["The team reads your request and replies here.", "You upload any documents they need, right here.", "They confirm the price or send a quote. Work starts when you're happy."];

/** A service, and the short form to request it. "other" is a general request. */
export function ServicePage() {
  const slug = useSlug();
  const { id } = useParams({ strict: false }) as { id: string };
  const navigate = useNavigate();
  const { data } = useOrgPage(slug);
  const { data: me } = useMe(slug);
  const service = data?.services.find((s) => s.id === id);
  const general = id === "other";
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const firstTime = me && !me.company;

  const submit = useAction(
    () =>
      api<{ request: { id: string; label: string } }>(`portal/orgs/${slug}/requests`, {
        method: "POST",
        body: JSON.stringify({
          serviceId: general ? null : id,
          title: general ? title : null,
          details: details || null,
          name: me?.user.name ? null : name || null,
          phone: phone || null,
          companyName: company || null,
        }),
      }),
    { onSuccess: (r) => navigate({ to: "/$slug/requests/$id", params: { slug, id: r.request.id } }) },
  );

  if (!data) return <PageSkeleton />;
  if (!general && !service) {
    return (
      <Empty
        title="This service isn't offered any more"
        action={
          <Button asChild>
            <Link to="/$slug/services" params={{ slug }}>
              See all services
            </Link>
          </Button>
        }
      />
    );
  }

  const canSubmit = (general ? title.trim() : true) && (me?.user.name || name.trim());

  return (
    <div>
      <PageTitle
        back={<BackLink to="/$slug/services">All services</BackLink>}
        eyebrow={general ? "General request" : (service!.category ?? "Service")}
        title={general ? "Tell us what you need" : service!.name}
        description={general ? "Describe it in a few lines. The team will reply here." : service!.summary}
      />

      {service ? (
        <dl className="rise rise-1 mb-8 grid grid-cols-2 overflow-hidden rounded-2xl border border-secondary bg-primary shadow-xs sm:max-w-xl">
          <div className="p-4 sm:p-5">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-tertiary">
              <IndianRupee className="size-3.5" /> Price
            </dt>
            <dd className="mt-1 font-semibold text-primary">{service.priceLabel}</dd>
          </div>
          <div className="border-l border-secondary p-4 sm:p-5">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-tertiary">
              <CalendarClock className="size-3.5" /> Usually takes
            </dt>
            <dd className="mt-1 font-semibold text-primary">{service.deliveryDays ? days(service.deliveryDays) : "Depends on scope"}</dd>
          </div>
        </dl>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="min-w-0 space-y-6">
          {service?.description ? (
            <Section title="About this service">
              <p className="max-w-prose whitespace-pre-wrap text-md leading-relaxed text-secondary">{service.description}</p>
            </Section>
          ) : null}

          {service?.requiredDocs.length ? (
            <Section title="You'll be asked for" description="You can upload these after sending the request.">
              <ul className="grid gap-2 sm:grid-cols-2">
                {service.requiredDocs.map((d) => (
                  <li key={d.name} className="flex gap-3 rounded-xl bg-secondary/70 p-3">
                    <FileText className="mt-0.5 size-4 shrink-0 text-fg-quaternary" />
                    <span className="min-w-0 text-sm">
                      <span className="block font-medium text-primary">{d.name}</span>
                      {d.hint ? <span className="block text-tertiary">{d.hint}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          <Section title="What happens next">
            <ol className="space-y-4">
              {NEXT.map((t, i) => (
                <li key={t} className="flex gap-4">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary font-mono text-xs font-semibold text-secondary ring-1 ring-secondary ring-inset">{i + 1}</span>
                  <p className="pt-0.5 text-sm text-secondary">{i === 2 && service?.priceType !== "quote" ? "They confirm the details. Work starts when you're happy." : t}</p>
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <section className="h-fit overflow-hidden rounded-2xl border border-secondary bg-primary shadow-md lg:sticky lg:top-24" aria-labelledby="request-form">
          <div className="border-b border-secondary bg-secondary/50 px-5 py-4 sm:px-6">
            <h2 id="request-form" className="text-lg font-semibold text-primary">
              {me ? "Request it" : "Sign in to request it"}
            </h2>
            <p className="text-sm text-tertiary">No payment now.</p>
          </div>
          <div className="p-5 sm:p-6">
            {!me ? (
              <div>
                <p className="text-sm text-tertiary">We'll email you a code to sign in. No password, and it takes a minute.</p>
                <Button variant="primary" size="lg" className="mt-5 w-full" asChild>
                  <Link to="/$slug/sign-in" params={{ slug }} search={{ next: `/${slug}/services/${id}` }}>
                    Sign in with email
                  </Link>
                </Button>
              </div>
            ) : (
              <form
                className="space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (canSubmit) submit.mutate(undefined);
                }}
              >
                {general ? (
                  <Field label="What do you need?">
                    <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. Help with an income tax notice" required />
                  </Field>
                ) : null}
                <Field label="Details" hint="Anything that helps: deadlines, period, what's happened so far.">
                  <Textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={5} maxLength={10_000} />
                </Field>
                {!me.user.name ? (
                  <Field label="Your name">
                    <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
                  </Field>
                ) : null}
                {firstTime ? (
                  <>
                    <Field label="Company (optional)" hint="Leave blank if it's for you personally.">
                      <Input value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" />
                    </Field>
                    {!me.user.phone ? (
                      <Field label="Phone (optional)">
                        <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
                      </Field>
                    ) : null}
                  </>
                ) : null}
                <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!canSubmit || submit.isPending}>
                  <Send /> {submit.isPending ? "Sending…" : "Send request"}
                </Button>
                <p className="text-center text-xs text-tertiary">The team will confirm the details{service?.priceType === "quote" ? " and send you a quote" : ""}.</p>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
