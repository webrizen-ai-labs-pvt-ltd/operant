import { Checkbox, cn, FeaturedIcon } from "@operant/ui";
import { useQuery } from "@tanstack/react-query";
import { CircleCheckBig, Circle, Rocket } from "lucide-react";
import { api, type Me } from "../lib/api.ts";
import { formatDate, useApiMutation } from "../lib/people.ts";
import { WORK_KEYS } from "../lib/work.ts";

/*
 * A new joiner's home page leads with their onboarding: the steps that are theirs to tick, and
 * what others (usually their manager) are doing for them. It goes away when the checklist is done.
 */

interface MyOnboarding {
  run: { id: string; name: string; startDate: string } | null;
  items: { id: string; title: string; description: string | null; dueDate: string | null; done: boolean; mine: boolean; assigneeName: string | null }[];
}

export function FirstWeekCard({ me }: { me: Me }) {
  const { data } = useQuery({ queryKey: ["onboarding-mine"], queryFn: () => api<MyOnboarding>("onboarding/mine") });
  const tick = useApiMutation(
    ({ id, done }: { id: string; done: boolean }) => api(`onboarding/items/${id}`, { method: "PATCH", body: JSON.stringify({ done }) }),
    { invalidate: ["onboarding-mine", "onboarding-my-items", "onboarding-runs", ...WORK_KEYS] },
  );
  if (!data?.run) return null;

  const mine = data.items.filter((i) => i.mine);
  const others = data.items.filter((i) => !i.mine);
  const done = data.items.filter((i) => i.done).length;
  const total = data.items.length;
  const today = new Date().toISOString().slice(0, 10);
  const started = data.run.startDate <= today;

  return (
    <section className="rounded-xl bg-primary p-5 shadow-xs ring-1 ring-secondary ring-inset sm:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <FeaturedIcon color="brand" theme="light" size="md" icon={Rocket} />
        <div className="min-w-0 flex-1">
          <h2 className="text-md font-semibold text-primary">Your first weeks at {me.org.name}</h2>
          <p className="mt-0.5 text-sm text-tertiary">
            {started ? "You started" : "You start"} on {formatDate(data.run.startDate, { day: "numeric", month: "long" })}. {done} of {total} steps done.
          </p>
        </div>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Onboarding progress">
        <div className="h-full rounded-full bg-brand-solid transition-[width] duration-500" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        {mine.length ? (
          <div>
            <h3 className="text-sm font-semibold text-secondary">Yours to do</h3>
            <ul className="mt-2 space-y-1">
              {mine.map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-3 rounded-lg px-2 py-2 hover:bg-primary_hover">
                  <Checkbox
                    isSelected={i.done}
                    isDisabled={tick.isPending}
                    onChange={(on) => tick.mutate({ id: i.id, done: on })}
                    label={<span className={cn(i.done && "text-tertiary line-through")}>{i.title}</span>}
                    hint={i.description ?? undefined}
                  />
                  {i.dueDate && !i.done ? (
                    <span className={cn("shrink-0 pt-0.5 text-xs", i.dueDate < today ? "font-medium text-error-primary" : "text-tertiary")}>
                      {i.dueDate < today ? "Overdue" : `By ${formatDate(i.dueDate, { day: "numeric", month: "short" })}`}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {others.length ? (
          <div>
            <h3 className="text-sm font-semibold text-secondary">Being done for you</h3>
            <ul className="mt-2 space-y-1">
              {others.map((i) => (
                <li key={i.id} className="flex items-start gap-2.5 px-2 py-2 text-sm">
                  {i.done ? <CircleCheckBig className="mt-0.5 size-4 shrink-0 text-fg-success-primary" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-fg-quaternary" aria-label="Not done yet" />}
                  <span className={cn("min-w-0", i.done ? "text-tertiary" : "text-secondary")}>
                    {i.title}
                    {i.assigneeName ? <span className="text-tertiary"> by {i.assigneeName}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
