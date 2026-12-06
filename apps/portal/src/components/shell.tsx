import { Avatar, Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Logo, ProgressRing, Skeleton } from "@operant/ui";
import { Link, Outlet, useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, ChevronsUpDown, FolderOpen, House, LayoutGrid, LifeBuoy, LogOut, Mail, MapPin, Phone, Plus, ReceiptText, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { api, useAction, useHome, useMe, useOrgPage } from "../lib/api.ts";

export const useSlug = () => (useParams({ strict: false }) as { slug: string }).slug;

/** The organization's logo, or its initials on a tinted square. */
export function OrgMark({ name, logo, className }: { name: string; logo: string | null; className?: string }) {
  return logo ? (
    <img src={logo} alt="" className={cn("size-10 rounded-xl object-cover ring-1 ring-secondary", className)} />
  ) : (
    <span
      aria-hidden
      className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-solid text-sm font-bold tracking-tight text-white shadow-xs-skeuomorphic", className)}
    >
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}

const NAV = [
  { to: "/$slug", label: "Home", icon: House, exact: true },
  { to: "/$slug/services", label: "Services", icon: LayoutGrid },
  { to: "/$slug/documents", label: "Documents", icon: FolderOpen },
  { to: "/$slug/billing", label: "Billing", icon: ReceiptText },
] as const;

type NavItem = (typeof NAV)[number] | { to: "/$slug/account"; label: string; icon: typeof UserRound };

function useActive() {
  const slug = useSlug();
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (n: NavItem) => {
    const href = n.to.replace("$slug", slug);
    // Requests and projects are reached from Home, so Home stays lit there.
    if ("exact" in n) return path === href || path.startsWith(`${href}/requests`) || path.startsWith(`${href}/projects`);
    return path.startsWith(href);
  };
}

/** Counts shown beside nav items: documents the team is waiting for, invoices to pay. */
function useNavCounts() {
  const slug = useSlug();
  const { data } = useHome(slug);
  if (!data) return {} as Record<string, number>;
  const docs = data.requests.filter((r) => !r.projectId).reduce((a, r) => a + r.docsNeeded, 0) + data.projects.reduce((a, p) => a + p.docsNeeded, 0);
  return { "/$slug": data.attention.length, "/$slug/documents": docs, "/$slug/billing": data.due.count } as Record<string, number>;
}

/** Header, navigation and footer for one organization's portal. Signed in: a sidebar on desktop, a tab bar on phones. */
export function OrgShell() {
  const slug = useSlug();
  const { data: page, error } = useOrgPage(slug);
  const { data: me } = useMe(slug);

  if (error) {
    return (
      <Centered>
        <span className="eyebrow">Not found</span>
        <h1 className="mt-3 text-display-xs font-semibold">This portal doesn't exist</h1>
        <p className="mt-2 text-md text-tertiary">Check the link you were sent, or find the firm in the directory.</p>
        <Button className="mt-6" variant="primary" asChild>
          <Link to="/">Browse firms</Link>
        </Button>
      </Centered>
    );
  }

  const signedIn = !!me;

  return (
    <div className={cn("flex min-h-dvh flex-col bg-secondary", signedIn && "lg:pl-72")}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>

      {signedIn ? <Sidebar /> : null}

      <header className={cn("sticky top-0 z-30 border-b border-secondary bg-primary/85 backdrop-blur-md", signedIn && "lg:hidden")}>
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <OrgLink />
          <div className="ml-auto flex items-center gap-2">
            {me ? (
              <AccountMenu align="end" />
            ) : me === null ? (
              <Button variant="primary" asChild>
                <Link to="/$slug/sign-in" params={{ slug }}>
                  Sign in
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      <main id="main" className={cn("mx-auto w-full max-w-6xl flex-1 px-4 pt-6 sm:px-6 sm:pt-10", signedIn ? "pb-tabbar lg:px-10" : "pb-12")}>
        <Outlet />
      </main>

      <footer className={cn("border-t border-secondary bg-primary", signedIn && "mb-[calc(4rem+env(safe-area-inset-bottom))] lg:mb-0")}>
        <div className={cn("mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 md:grid-cols-[1fr_auto] md:items-end", signedIn && "lg:px-10")}>
          <div className="min-w-0">
            <div className="font-semibold text-primary">{page?.org.legalName ?? page?.org.name}</div>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm text-tertiary sm:flex-row sm:flex-wrap sm:gap-x-5">
              {page?.org.email ? (
                <li>
                  <a href={`mailto:${page.org.email}`} className="inline-flex items-center gap-1.5 hover:text-secondary">
                    <Mail className="size-4 text-quaternary" /> {page.org.email}
                  </a>
                </li>
              ) : null}
              {page?.org.phone ? (
                <li>
                  <a href={`tel:${page.org.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 hover:text-secondary">
                    <Phone className="size-4 text-quaternary" /> {page.org.phone}
                  </a>
                </li>
              ) : null}
              {page?.org.address ? (
                <li className="inline-flex items-start gap-1.5">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-quaternary" /> <span className="line-clamp-2">{page.org.address}</span>
                </li>
              ) : null}
            </ul>
          </div>
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-quaternary hover:text-secondary">
            <Logo className="size-3.5" /> Client portal by Operant
          </Link>
        </div>
      </footer>

      {signedIn ? <TabBar /> : null}
    </div>
  );
}

function OrgLink() {
  const slug = useSlug();
  const { data: page } = useOrgPage(slug);
  return (
    <Link to="/$slug" params={{ slug }} className="focus-ring flex min-w-0 items-center gap-3 rounded-lg">
      {page ? <OrgMark name={page.org.name} logo={page.org.logo} className="size-9 text-xs" /> : <Skeleton className="size-9 rounded-xl" />}
      <span className="min-w-0">
        <span className="block truncate font-semibold leading-tight text-primary">{page?.org.name ?? ""}</span>
        <span className="block text-xs leading-tight text-tertiary">Client portal</span>
      </span>
    </Link>
  );
}

/** The signed-in client: name and email, with account and sign out. */
function AccountMenu({ align, full }: { align: "start" | "end"; full?: boolean }) {
  const slug = useSlug();
  const navigate = useNavigate();
  const { data: me } = useMe(slug);
  const signOut = useAction(() => api(`portal/orgs/${slug}/auth/sign-out`, { method: "POST" }), { onSuccess: () => navigate({ to: "/$slug", params: { slug } }) });
  if (!me) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Your account"
          className={cn("focus-ring flex min-h-11 items-center gap-2 rounded-xl py-1 pl-1 pr-2 text-left transition-colors hover:bg-secondary", full && "w-full gap-3 p-2")}
        >
          <Avatar name={me.user.name ?? me.user.email} className={full ? "size-9" : "size-8"} />
          {full ? (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-primary">{me.user.name ?? "Your account"}</span>
              <span className="block truncate text-xs text-tertiary">{me.user.email}</span>
            </span>
          ) : (
            <span className="hidden max-w-40 truncate text-sm font-medium text-secondary sm:block">{me.user.name ?? me.user.email}</span>
          )}
          {full ? <ChevronsUpDown className="size-4 text-fg-quaternary" /> : <ChevronDown className="size-4 text-fg-quaternary" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} side={full ? "top" : "bottom"} className="w-64">
        <DropdownMenuLabel>
          <div className="truncate text-sm font-semibold text-primary">{me.user.name ?? "Your account"}</div>
          <div className="truncate text-xs font-normal text-tertiary">{me.user.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate({ to: "/$slug/account", params: { slug } })}>
          <UserRound /> Account and billing details
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => signOut.mutate(undefined)}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NavLink({ item, count }: { item: NavItem; count?: number }) {
  const slug = useSlug();
  const active = useActive()(item);
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      params={{ slug }}
      aria-current={active ? "page" : undefined}
      className={cn(
        "focus-ring group flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-semibold transition-colors",
        active ? "bg-secondary text-primary" : "text-secondary hover:bg-secondary/70 hover:text-primary",
      )}
    >
      <Icon className={cn("size-5 shrink-0", active ? "text-brand-secondary" : "text-fg-quaternary group-hover:text-fg-quaternary_hover")} />
      <span className="flex-1">{item.label}</span>
      {count ? (
        <span className="min-w-5 rounded-full bg-brand-solid px-1.5 py-0.5 text-center text-xs font-semibold leading-none text-white" aria-label={`${count} need${count === 1 ? "s" : ""} you`}>
          {count}
        </span>
      ) : null}
    </Link>
  );
}

/** Desktop: the firm, where to go, the work under way, how to reach the team, and who's signed in. */
function Sidebar() {
  const slug = useSlug();
  const { data: page } = useOrgPage(slug);
  const { data: home } = useHome(slug);
  const counts = useNavCounts();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const projects = (home?.projects ?? []).filter((p) => p.status !== "completed").slice(0, 5);

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col border-r border-secondary bg-primary lg:flex" aria-label="Sidebar">
      <div className="flex h-18 shrink-0 items-center px-5">
        <OrgLink />
      </div>

      <div className="px-4 pb-2">
        <Button variant="primary" className="w-full" asChild>
          <Link to="/$slug/services" params={{ slug }}>
            <Plus /> Request a service
          </Link>
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        <nav aria-label="Portal">
          <ul className="space-y-0.5">
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink item={n} count={counts[n.to]} />
              </li>
            ))}
          </ul>
        </nav>

        {projects.length ? (
          <div className="mt-7">
            <div className="eyebrow mb-2 px-3">Your work</div>
            <ul className="space-y-0.5">
              {projects.map((p) => {
                const href = `/${slug}/projects/${p.id}`;
                const active = path === href;
                const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
                return (
                  <li key={p.id}>
                    <Link
                      to="/$slug/projects/$id"
                      params={{ slug, id: p.id }}
                      aria-current={active ? "page" : undefined}
                      className={cn("focus-ring flex min-h-10 items-center gap-3 rounded-lg px-3 py-1.5 text-sm transition-colors", active ? "bg-secondary text-primary" : "text-secondary hover:bg-secondary/70")}
                    >
                      <ProgressRing value={pct} size={20} stroke={3}>
                        {""}
                      </ProgressRing>
                      <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                      {p.unread ? <span className="size-2 shrink-0 rounded-full bg-brand-solid" aria-label="New messages" /> : <span className="text-xs text-quaternary">{pct}%</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="shrink-0 space-y-3 border-t border-secondary p-4">
        {page?.org.email || page?.org.phone ? (
          <div className="rounded-xl bg-secondary p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <LifeBuoy className="size-4 text-fg-quaternary" /> Need help?
            </div>
            <p className="mt-1 text-xs text-tertiary">Message the team on any request, or reach {page.org.name} directly.</p>
            <div className="mt-3 space-y-1">
              {page.org.email ? (
                <a href={`mailto:${page.org.email}`} className="flex min-h-8 items-center gap-2 truncate text-xs font-medium text-secondary hover:text-primary">
                  <Mail className="size-3.5 shrink-0 text-fg-quaternary" /> <span className="truncate">{page.org.email}</span>
                </a>
              ) : null}
              {page.org.phone ? (
                <a href={`tel:${page.org.phone.replace(/\s/g, "")}`} className="flex min-h-8 items-center gap-2 text-xs font-medium text-secondary hover:text-primary">
                  <Phone className="size-3.5 shrink-0 text-fg-quaternary" /> {page.org.phone}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
        <AccountMenu align="start" full />
      </div>
    </aside>
  );
}

/** Phones and tablets: the four destinations stay one tap away at the bottom of the screen. */
function TabBar() {
  const slug = useSlug();
  const isActive = useActive();
  const counts = useNavCounts();
  return (
    <nav aria-label="Portal" className="fixed inset-x-0 bottom-0 z-30 border-t border-secondary bg-primary/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
      <ul className="mx-auto grid max-w-lg grid-cols-4">
        {NAV.map((n) => {
          const active = isActive(n);
          const Icon = n.icon;
          const count = counts[n.to];
          return (
            <li key={n.to}>
              <Link
                to={n.to}
                params={{ slug }}
                aria-current={active ? "page" : undefined}
                className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold text-tertiary transition-colors", active && "text-brand-secondary")}
              >
                <span className={cn("relative flex h-7 w-12 items-center justify-center rounded-full transition-colors", active && "bg-brand-primary")}>
                  <Icon className="size-5" />
                  {count ? <span className="absolute right-1.5 top-0 size-2 rounded-full bg-brand-solid ring-2 ring-bg-primary" aria-label={`${count} need you`} /> : null}
                </span>
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-[60dvh] items-center justify-center p-6">
      <div className="max-w-md text-center">{children}</div>
    </div>
  );
}

/** Pages that need a signed-in client: show sign-in instead, and come back afterwards. */
export function SignedIn({ children }: { children: ReactNode }) {
  const slug = useSlug();
  const { data: me, isLoading } = useMe(slug);
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (isLoading) return <PageSkeleton />;
  if (!me) {
    return (
      <Centered>
        <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-primary text-fg-quaternary shadow-xs-skeuomorphic ring-1 ring-secondary">
          <Mail className="size-6" />
        </span>
        <h1 className="mt-5 text-display-xs font-semibold">Sign in to continue</h1>
        <p className="mt-2 text-md text-tertiary">We'll email you a 6-digit code. No password needed.</p>
        <Button variant="primary" size="lg" className="mt-6" asChild>
          <Link to="/$slug/sign-in" params={{ slug }} search={{ next: path }}>
            Sign in with email
          </Link>
        </Button>
      </Centered>
    );
  }
  return <>{children}</>;
}

export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-64 rounded-lg" />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Skeleton className="h-96 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}

export function BackLink({ to, children }: { to: "/$slug" | "/$slug/services"; children: ReactNode }) {
  const slug = useSlug();
  return (
    <Link to={to} params={{ slug }} className="focus-ring -ml-1 mb-4 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-tertiary hover:text-primary">
      <ArrowLeft className="size-4" /> {children}
    </Link>
  );
}

export function PageTitle({ eyebrow, title, description, actions, back }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="rise mb-8">
      {back}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1">
          {eyebrow ? <div className="eyebrow mb-2">{eyebrow}</div> : null}
          <h1 className="text-balance text-display-xs font-semibold text-primary sm:text-display-sm">{title}</h1>
          {description ? <div className="mt-2 max-w-2xl text-md text-tertiary">{description}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
      </div>
    </div>
  );
}

export function Section({
  title,
  description,
  action,
  children,
  className,
  flush,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Content runs edge to edge under a divider (lists), instead of padded. */
  flush?: boolean;
}) {
  return (
    <section className={cn("overflow-hidden rounded-2xl border border-secondary bg-primary shadow-xs", className)}>
      <div className={cn("flex items-start gap-3 px-5 pt-5 sm:px-6", flush ? "border-b border-secondary pb-4" : "pb-1")}>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-primary">{title}</h2>
          {description ? <p className="mt-0.5 text-sm text-tertiary">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className={flush ? "" : "px-5 pb-5 pt-3 sm:px-6 sm:pb-6"}>{children}</div>
    </section>
  );
}

/** A dashed box saying there's nothing here yet, with what will appear and an optional next step. */
export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-primary px-6 py-10 text-center">
      {icon ? <span className="mb-3 flex size-10 items-center justify-center rounded-lg bg-secondary text-fg-quaternary [&_svg]:size-5">{icon}</span> : null}
      <div className="text-sm font-semibold text-primary">{title}</div>
      {children ? <p className="mt-1 max-w-sm text-sm text-tertiary">{children}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
