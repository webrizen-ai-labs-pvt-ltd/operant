import { cn, Input, Logo, Skeleton } from "@operant/ui";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, FileLock2, MessagesSquare, Search, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { OrgMark } from "../components/shell.tsx";
import { useDirectory } from "../lib/api.ts";

const PROMISES = [
  { icon: FileLock2, label: "Documents shared securely" },
  { icon: MessagesSquare, label: "Talk to the team in one thread" },
] as const;

/** The public front door: firms that chose to be listed, and what they offer. */
export function DirectoryPage() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const deferred = useDeferredValue(q.trim());
  const { data, isLoading } = useDirectory(deferred);

  const categories = useMemo(() => [...new Set(data?.orgs.flatMap((o) => o.categories) ?? [])].sort(), [data]);
  const orgs = (data?.orgs ?? []).filter((o) => !category || o.categories.includes(category));

  return (
    <div className="min-h-dvh bg-secondary">
      <header className="border-b border-secondary bg-primary">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2.5 px-4 sm:px-6">
          <Logo className="size-7 text-brand-secondary" />
          <span className="font-semibold text-primary">Operant</span>
          <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-tertiary ring-1 ring-secondary ring-inset">Client portals</span>
        </div>
      </header>

      <section className="relative overflow-hidden border-b border-secondary bg-primary">
        <div className="dot-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 sm:py-24">
          <span className="eyebrow">Find your firm</span>
          <h1 className="mt-4 text-balance text-display-sm font-semibold tracking-tight text-primary sm:text-display-md">Work with the firms you trust, all in one place</h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-tertiary">Request a service, share documents, talk to the team and follow progress. Sign in with your email, no password needed.</p>
          <div className="relative mx-auto mt-8 max-w-xl">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-fg-quaternary" />
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search firms or services, e.g. GST, audit"
              className="h-14 rounded-2xl pl-12 pr-12 text-md shadow-md"
              aria-label="Search firms or services"
            />
            {q ? (
              <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="absolute right-2 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-xl text-fg-quaternary hover:bg-secondary">
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <ul className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-tertiary">
            {PROMISES.map(({ icon: Icon, label }) => (
              <li key={label} className="inline-flex items-center gap-1.5">
                <Icon className="size-4 text-fg-quaternary" /> {label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold text-primary">{deferred ? `Results for “${deferred}”` : "Listed firms"}</h2>
          {data ? <span className="text-sm text-tertiary">{orgs.length}</span> : null}
          {categories.length > 1 ? (
            <div className="flex w-full gap-1.5 overflow-x-auto scrollbar-hide sm:ml-auto sm:w-auto" role="group" aria-label="Filter by area">
              {[null, ...categories].map((c) => (
                <button
                  key={c ?? "all"}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                  className={cn(
                    "focus-ring min-h-9 shrink-0 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset transition-colors",
                    category === c ? "bg-brand-solid text-white ring-transparent" : "bg-primary text-secondary ring-primary hover:bg-secondary",
                  )}
                >
                  {c ?? "All"}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-56 rounded-2xl" />
            ))}
          </div>
        ) : orgs.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {orgs.map((o, i) => (
              <li key={o.id} className={cn("rise", `rise-${Math.min(5, i + 1)}`)}>
                <Link
                  to="/$slug"
                  params={{ slug: o.slug }}
                  className="card-link group flex h-full flex-col rounded-2xl border border-secondary bg-primary p-5 shadow-xs hover:border-primary hover:shadow-lg"
                >
                  <div className="flex items-start gap-3">
                    <OrgMark name={o.name} logo={o.logo} className="size-12" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-md font-semibold text-primary">{o.name}</div>
                      <div className="text-sm text-tertiary">
                        {o.services} service{o.services === 1 ? "" : "s"}
                      </div>
                    </div>
                    <ArrowUpRight className="size-5 text-fg-quaternary transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-secondary" />
                  </div>
                  {o.tagline ? <p className="mt-4 line-clamp-2 text-sm text-secondary">{o.tagline}</p> : null}
                  {o.names.length ? (
                    <ul className="mt-auto flex flex-wrap gap-1.5 pt-5">
                      {o.names.slice(0, 4).map((n) => (
                        <li key={n} className="rounded-md bg-secondary px-2 py-1 text-xs font-medium text-secondary">
                          {n}
                        </li>
                      ))}
                      {o.names.length > 4 ? <li className="px-1 py-1 text-xs text-tertiary">+{o.names.length - 4} more</li> : null}
                    </ul>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-2xl border border-dashed border-primary bg-primary px-6 py-16 text-center">
            <Search className="mx-auto size-6 text-fg-quaternary" />
            <h3 className="mt-3 text-md font-semibold text-primary">{deferred || category ? "No firms match that" : "No firms are listed yet"}</h3>
            <p className="mt-1 text-sm text-tertiary">If a firm sent you a link to their portal, open it directly.</p>
          </div>
        )}
      </main>

      <footer className="border-t border-secondary">
        <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-4 py-6 text-xs text-quaternary sm:px-6">
          <Logo className="size-3.5" /> Operant
        </div>
      </footer>
    </div>
  );
}
