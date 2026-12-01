import { cn } from "@operant/ui";
import { AlertCircle, Eye, EyeOff, Loader2, type LucideIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useId, useRef, useState } from "react";

/*
 * Form pieces for the sign-in pages. Quiet by design: ink buttons, zinc fields, and the brand's
 * ember only where attention belongs (focus, the code being typed).
 */

const EMBER = "#F46036";

export const authLink = "font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-white";

const fieldBase =
  "h-11 w-full rounded-lg border border-zinc-200 bg-white text-[15px] text-zinc-900 shadow-xs outline-none transition-[border-color,box-shadow] placeholder:text-zinc-400 focus:border-[#F46036] focus:ring-4 focus:ring-[#F46036]/15 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-white dark:placeholder:text-zinc-500";

/** A label above its input, with an optional link on the right and a hint or error below. */
export function AuthField({
  label,
  aside,
  hint,
  error,
  children,
}: {
  label: string;
  aside?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: (id: string, describedBy?: string) => ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
          {label}
        </label>
        {aside ? <span className="text-[13px]">{aside}</span> : null}
      </div>
      {children(id, hint || error ? noteId : undefined)}
      {error ? (
        <p id={noteId} className="text-[13px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={noteId} className="text-[13px] text-zinc-500 dark:text-zinc-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function AuthInput({ icon: Icon, className, readOnly, ...props }: ComponentProps<"input"> & { icon?: LucideIcon }) {
  return (
    <div className="relative">
      {Icon ? <Icon aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" /> : null}
      <input
        readOnly={readOnly}
        className={cn(fieldBase, Icon ? "pl-10" : "pl-3.5", "pr-3.5", readOnly && "bg-zinc-50 text-zinc-500 focus:border-zinc-200 focus:ring-0 dark:bg-zinc-900/30 dark:text-zinc-400", className)}
        {...props}
      />
    </div>
  );
}

export function AuthPasswordInput({ icon, ...props }: Omit<ComponentProps<"input">, "type"> & { icon?: LucideIcon }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <AuthInput {...props} icon={icon} type={shown ? "text" : "password"} className="pr-11" />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-zinc-400 outline-none hover:text-zinc-700 focus-visible:text-zinc-900 dark:hover:text-zinc-200"
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
      >
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/** How hard a new password is to guess, roughly: 0 (too short) to 4. */
export function passwordScore(p: string) {
  if (p.length < 8) return 0;
  let score = 1;
  if (p.length >= 12) score++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) score++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) score++;
  else if (/\d|[^A-Za-z0-9]/.test(p) && p.length >= 10) score++;
  return Math.min(score, 4);
}

const STRENGTH = ["At least 8 characters", "Weak: add length or mix in numbers and symbols", "Fair", "Good", "Strong"];
const STRENGTH_COLOR = ["bg-zinc-300 dark:bg-zinc-700", "bg-red-500", "bg-amber-500", "bg-lime-500", "bg-emerald-500"];

export function PasswordStrength({ password }: { password: string }) {
  const score = passwordScore(password);
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="grid grid-cols-4 gap-1.5" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-1 rounded-full transition-colors", password && i <= Math.max(score, 1) ? STRENGTH_COLOR[score] : "bg-zinc-200 dark:bg-zinc-800")} />
        ))}
      </div>
      <p className="text-[13px] text-zinc-500 dark:text-zinc-400">{password ? STRENGTH[score] : STRENGTH[0]}</p>
    </div>
  );
}

/**
 * Six cells for an emailed code. One real input underneath takes typing and pasting; the cells
 * show what's there, and the next one waiting lights up.
 */
export function CodeInput({ value, onChange, onComplete, label = "6-digit code" }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  return (
    <div className="relative" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        aria-label={label}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        autoFocus
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, "").slice(0, 6);
          onChange(next);
          if (next.length === 6) onComplete?.(next);
        }}
        className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
      />
      <div className="grid grid-cols-6 gap-2" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => {
          const active = focused && (i === value.length || (i === 5 && value.length === 6));
          return (
            <div
              key={i}
              className={cn(
                "flex h-14 items-center justify-center rounded-lg border bg-white text-2xl font-semibold tabular-nums text-zinc-900 shadow-xs transition-[border-color,box-shadow] dark:bg-zinc-900/70 dark:text-white",
                active ? "border-[#F46036] ring-4 ring-[#F46036]/15" : value[i] ? "border-zinc-300 dark:border-zinc-700" : "border-zinc-200 dark:border-zinc-800",
              )}
            >
              {value[i] ?? (active ? <span className="h-6 w-px bg-zinc-900 motion-safe:animate-pulse dark:bg-white" /> : null)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The main action: ink, full width, with a spinner while it works. */
export function AuthButton({ busy, disabled, children, ...props }: ComponentProps<"button"> & { busy?: boolean }) {
  return (
    <button
      type="submit"
      disabled={disabled || busy}
      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-zinc-950 px-4 text-[15px] font-medium text-white shadow-xs outline-none transition-colors hover:bg-zinc-800 focus-visible:ring-4 focus-visible:ring-[#F46036]/30 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-400 disabled:shadow-none dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 dark:disabled:bg-white/[0.06] dark:disabled:text-white/30"
      {...props}
    >
      {busy ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

/** Webrizen single sign-on (or the local demo account in development). */
export function WebrizenButton({ onClick, children, demo }: { onClick: () => void; children: ReactNode; demo?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-zinc-200 bg-white px-4 text-[15px] font-medium text-zinc-900 shadow-xs outline-none transition-colors hover:bg-zinc-50 focus-visible:ring-4 focus-visible:ring-[#F46036]/25 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-white dark:hover:bg-zinc-900"
    >
      {demo ? null : (
        // The Webrizen mark is dark: a white tile keeps it visible in dark mode.
        <span className="flex size-6 items-center justify-center rounded-md bg-white dark:ring-1 dark:ring-white/10">
          <img src="https://webrizen.com/icon.png" alt="" className="size-5 object-contain" />
        </span>
      )}
      {children}
    </button>
  );
}

export function OrDivider({ children = "or use your email" }: { children?: ReactNode }) {
  return (
    <div className="my-6 flex items-center gap-3 text-[13px] text-zinc-400 dark:text-zinc-500">
      <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
      {children}
      <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
    </div>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] leading-snug text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
      <AlertCircle className="mt-px size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/** "Step 1 of 2" for multi-step forms: the steps really are a sequence. */
export function Steps({ current, total }: { current: number; total: number }) {
  return (
    <div className="mb-6 flex items-center gap-3">
      <div className="flex gap-1.5" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cn("h-1 w-8 rounded-full", i < current ? "" : "bg-zinc-200 dark:bg-zinc-800")} style={i < current ? { backgroundColor: EMBER } : undefined} />
        ))}
      </div>
      <span className="text-[13px] text-zinc-500 dark:text-zinc-400">
        Step {current} of {total}
      </span>
    </div>
  );
}
