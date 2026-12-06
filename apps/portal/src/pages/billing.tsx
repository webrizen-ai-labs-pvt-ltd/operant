import { INDIAN_STATES, isValidGstin, stateOfGstin } from "@operant/core";
import { Badge, Button, cn, Dialog, DialogContent, Field, Input, Segmented, Select, Skeleton, Textarea } from "@operant/ui";
import { Link } from "@tanstack/react-router";
import { ExternalLink, FileMinus, FileText, ReceiptText } from "lucide-react";
import { useState } from "react";
import { Empty, PageTitle, Section, SignedIn, useSlug } from "../components/shell.tsx";
import { api, type BillingDoc, longDate, type Me, money, useAction, useBilling, useMe } from "../lib/api.ts";

/** Who to invoice. Asked for only when it's needed: accepting a quote or paying. */
export function BillingForm({ me, onDone, submitLabel = "Save billing details" }: { me: Me; onDone?: () => void; submitLabel?: string }) {
  const slug = useSlug();
  const c = me.company;
  const [legalName, setLegalName] = useState(c?.legalName ?? c?.name ?? "");
  const [gstin, setGstin] = useState(c?.gstin ?? "");
  const [address, setAddress] = useState(c?.billingAddress ?? "");
  const [country, setCountry] = useState(c?.country ?? "IN");
  const [state, setState] = useState(c?.stateCode ?? "");
  const gstOk = !gstin || isValidGstin(gstin);
  const save = useAction(
    () =>
      api(`portal/orgs/${slug}/billing`, {
        method: "PUT",
        body: JSON.stringify({ legalName, gstin: gstin || null, billingAddress: address, country, stateCode: country === "IN" ? state || null : null }),
      }),
    { success: "Billing details saved", onSuccess: () => onDone?.() },
  );
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      <Field label="Name to invoice" hint="Your company's registered name, or your own." className="sm:col-span-2">
        <Input value={legalName} onChange={(e) => setLegalName(e.target.value)} required maxLength={200} />
      </Field>
      <Field label="GSTIN (optional)" error={gstOk ? undefined : "That GSTIN isn't valid"} hint={gstin && gstOk ? INDIAN_STATES[stateOfGstin(gstin)] : "Add it to claim input tax credit."}>
        <Input value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={15} className="font-mono" />
      </Field>
      <Field label="Country">
        <Select value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="IN">India</option>
          <option value="AE">United Arab Emirates</option>
          <option value="GB">United Kingdom</option>
          <option value="SG">Singapore</option>
          <option value="US">United States</option>
        </Select>
      </Field>
      {country === "IN" && !(gstin && gstOk) ? (
        <Field label="State" className="sm:col-span-2">
          <Select value={state} onChange={(e) => setState(e.target.value)} title="State">
            <option value="">Choose a state</option>
            {Object.entries(INDIAN_STATES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field label="Billing address" className="sm:col-span-2">
        <Textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={3} required maxLength={500} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" variant="primary" disabled={save.isPending || !gstOk || !legalName.trim() || !address.trim() || (country === "IN" && !gstin && !state)}>
          {save.isPending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function BillingDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const slug = useSlug();
  const { data: me } = useMe(slug);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Billing details" icon={ReceiptText} description="Needed once, so invoices carry the right name and tax details.">
        {me ? <BillingForm me={me} submitLabel="Save and continue" onDone={onDone} /> : null}
      </DialogContent>
    </Dialog>
  );
}

const KIND = {
  invoice: { label: "Invoice", icon: ReceiptText },
  quote: { label: "Quote", icon: FileText },
  credit_note: { label: "Credit note", icon: FileMinus },
} as const;

type Filter = "all" | "pay" | "quote" | "paid";

export function BillingPage() {
  const slug = useSlug();
  const { data } = useBilling(slug);
  const { data: me } = useMe(slug);
  const [filter, setFilter] = useState<Filter>("all");
  const today = new Date().toISOString().slice(0, 10);
  const isOpen = (d: BillingDoc) => d.kind === "invoice" && (d.status === "sent" || d.status === "partially_paid");
  const docs = data?.documents ?? [];
  const open = docs.filter(isOpen);
  const late = open.filter((d) => d.dueDate && d.dueDate < today);
  const quotes = docs.filter((d) => d.kind === "quote" && d.status === "sent");
  const shown = docs.filter((d) => (filter === "pay" ? isOpen(d) : filter === "quote" ? d.kind === "quote" : filter === "paid" ? d.status === "paid" : true));
  const owed = open.reduce((a, d) => a + d.total - d.amountPaid, 0);

  return (
    <SignedIn>
      <PageTitle eyebrow="Billing" title="Quotes and invoices" description="Open any of them to download a copy or pay online." />

      <div className="rise rise-1 mb-6 grid gap-4 sm:grid-cols-3">
        <Tile label="To pay" value={data ? money(owed, open[0]?.currency) : null} hint={open.length ? `${open.length} open invoice${open.length === 1 ? "" : "s"}` : "You're all paid up."} tone={open.length ? "warning" : undefined} />
        <Tile label="Overdue" value={data ? String(late.length) : null} hint={late.length ? "Past their due date" : "Nothing overdue"} tone={late.length ? "danger" : undefined} />
        <Tile label="Quotes to review" value={data ? String(quotes.length) : null} hint={quotes.length ? "Waiting for your answer" : "None waiting"} tone={quotes.length ? "brand" : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-secondary bg-primary shadow-xs">
          <div className="border-b border-secondary px-5 py-3 sm:px-6">
            <Segmented
              aria-label="Show"
              value={filter}
              onChange={setFilter}
              items={[
                { key: "all", label: "All", count: docs.length },
                { key: "pay", label: "To pay", count: open.length },
                { key: "quote", label: "Quotes" },
                { key: "paid", label: "Paid" },
              ]}
            />
          </div>
          {!data ? (
            <div className="p-6">
              <Skeleton className="h-40" />
            </div>
          ) : shown.length === 0 ? (
            <div className="p-5 sm:p-6">
              <Empty icon={<ReceiptText />} title={docs.length ? "Nothing in this view" : "Nothing here yet"}>
                {docs.length ? "Try another filter." : "Quotes and invoices from the team will appear here."}
              </Empty>
            </div>
          ) : (
            <ul className="divide-y divide-border-secondary">
              {shown.map((d) => {
                const unpaid = isOpen(d);
                const overdue = unpaid && !!d.dueDate && d.dueDate < today;
                const k = KIND[d.kind];
                const Icon = k.icon;
                return (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
                    <span
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-lg",
                        unpaid ? (overdue ? "bg-utility-red-50 text-utility-red-700" : "bg-utility-amber-50 text-utility-amber-700") : "bg-secondary text-fg-quaternary",
                      )}
                    >
                      <Icon className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-primary">
                          {k.label} <span className="font-mono font-medium">{d.number}</span>
                        </span>
                        <DocBadge d={d} unpaid={unpaid} overdue={overdue} />
                      </div>
                      <div className="mt-0.5 text-xs text-tertiary">
                        Issued {longDate(d.issueDate)}
                        {unpaid && d.dueDate ? <span className={overdue ? "font-medium text-error-primary" : ""}> · due {longDate(d.dueDate)}</span> : null}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold text-primary">{money(unpaid ? d.total - d.amountPaid : d.total, d.currency)}</div>
                      {unpaid && d.amountPaid ? <div className="text-xs text-tertiary">of {money(d.total, d.currency)}</div> : null}
                    </div>
                    <Button size="sm" variant={unpaid ? "primary" : "secondary"} className="max-sm:w-full" asChild>
                      <a href={d.url} target="_blank" rel="noreferrer">
                        {unpaid ? "View and pay" : "View"} <ExternalLink />
                      </a>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <Section
          title="Billing details"
          className="h-fit"
          action={
            <Link to="/$slug/account" params={{ slug }} className="pt-1 text-sm font-semibold text-brand-secondary hover:underline">
              {me?.company?.billingComplete ? "Edit" : "Add"}
            </Link>
          }
        >
          {me?.company?.billingComplete ? (
            <div className="text-sm">
              <div className="font-medium text-primary">{me.company.legalName ?? me.company.name}</div>
              {me.company.gstin ? <div className="mt-0.5 font-mono text-xs text-tertiary">GSTIN {me.company.gstin}</div> : null}
              <p className="mt-2 whitespace-pre-wrap text-tertiary">{me.company.billingAddress}</p>
            </div>
          ) : (
            <p className="text-sm text-tertiary">Not added yet. We'll ask when you accept a quote.</p>
          )}
        </Section>
      </div>
    </SignedIn>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string | null; hint: string; tone?: "warning" | "danger" | "brand" }) {
  return (
    <div className="rounded-2xl border border-secondary bg-primary p-5 shadow-xs">
      <div className="flex items-center gap-2 text-sm font-medium text-tertiary">
        {tone ? <span className={cn("size-2 rounded-full", tone === "danger" ? "bg-error-solid" : tone === "warning" ? "bg-warning-solid" : "bg-brand-solid")} /> : null}
        {label}
      </div>
      {value === null ? <Skeleton className="mt-3 h-8 w-28" /> : <div className="mt-2 font-mono text-display-xs font-semibold tracking-tight text-primary">{value}</div>}
      <div className="mt-1 text-sm text-tertiary">{hint}</div>
    </div>
  );
}

function DocBadge({ d, unpaid, overdue }: { d: BillingDoc; unpaid: boolean; overdue: boolean }) {
  if (unpaid) {
    return (
      <Badge tone={overdue ? "danger" : "warning"} pill dot>
        {overdue ? "Overdue" : d.status === "partially_paid" ? "Part paid" : "To pay"}
      </Badge>
    );
  }
  if (d.status === "paid") {
    return (
      <Badge tone="people" pill>
        Paid
      </Badge>
    );
  }
  if (d.kind === "quote") {
    return (
      <Badge tone={d.status === "accepted" ? "people" : d.status === "declined" ? "danger" : "brand"} pill>
        {d.status === "sent" ? "Waiting for you" : d.status[0]!.toUpperCase() + d.status.slice(1)}
      </Badge>
    );
  }
  return null;
}

export function AccountPage() {
  const slug = useSlug();
  const { data: me } = useMe(slug);
  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const save = useAction(() => api(`portal/orgs/${slug}/me`, { method: "PATCH", body: JSON.stringify({ name: name ?? me?.user.name ?? undefined, phone: phone ?? me?.user.phone ?? null }) }), { success: "Saved" });
  return (
    <SignedIn>
      <PageTitle eyebrow="Account" title={me?.user.name ?? "Your account"} description={me?.user.email} />
      {me ? (
        <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
          <Section title="You" description="How the team knows and reaches you." className="h-fit">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(undefined);
              }}
            >
              <Field label="Name">
                <Input value={name ?? me.user.name ?? ""} onChange={(e) => setName(e.target.value)} required maxLength={120} />
              </Field>
              <Field label="Phone">
                <Input value={phone ?? me.user.phone ?? ""} onChange={(e) => setPhone(e.target.value)} maxLength={32} />
              </Field>
              <Button type="submit" variant="primary" disabled={save.isPending}>
                Save
              </Button>
            </form>
          </Section>
          <Section title="Billing details" description="Used on your quotes and invoices.">
            <BillingForm me={me} />
          </Section>
        </div>
      ) : null}
    </SignedIn>
  );
}
