import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../../../../../lib/utils";

/**
 * Shared chrome for the secondary tabs (Budgets, Goals, Recurring, Accounts,
 * Warranties, Notes, Settings): a page title with one line of help, the
 * tab's main buttons, and the glass panel that holds an add/edit form.
 */
export function TabHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-50">{title}</h2>
        {subtitle && (
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-zinc-400">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type ActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "glass" | "danger";
};

/** A 44px pill: gradient for the main action, glass for the rest. */
export function ActionButton({
  variant = "primary",
  className,
  type = "button",
  ...props
}: ActionButtonProps) {
  return (
    <button
      type={type}
      {...props}
      className={cn(
        "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-[transform,background-color,color,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100",
        variant === "primary" &&
          "bg-gradient-to-r from-brand-600 to-brand-500 text-white shadow-[0_10px_28px_-12px_rgba(99,102,241,0.9)] hover:from-brand-500 hover:to-brand-400",
        variant === "glass" && "glass text-zinc-200 hover:text-white",
        variant === "danger" && "bg-[#ff6b8a]/15 text-[#ff9fb4] hover:bg-[#ff6b8a]/25",
        className
      )}
    />
  );
}

/** The glass card an add/edit form sits in, with a title and a Close button. */
export function FormPanel({
  title,
  onClose,
  children,
  className,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn("glass splitzy-pop-in relative overflow-hidden rounded-2xl p-5", className)}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-400/60 to-transparent" />
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-zinc-100">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      {children}
    </section>
  );
}

/** A small uppercase label above a list, with an optional control on the right. */
export function ListLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
        {children}
      </h3>
      {right}
    </div>
  );
}

/** A quiet text button sized for a thumb (used for "Show archived" etc.). */
export function TextToggle({
  children,
  pressed,
  onClick,
}: {
  children: ReactNode;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className="-mr-2 inline-flex min-h-[44px] items-center rounded-xl px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-100"
    >
      {children}
    </button>
  );
}
