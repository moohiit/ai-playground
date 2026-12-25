"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CirclePlus, Coins, Users } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { useAuth } from "../../../../../lib/authContext";
import {
  SUPPORTED_CURRENCIES,
  currencySymbol,
} from "../../../../../modules/expense-tracker/currencies";
import { getPrefs, invalidatePrefs } from "../../prefs";
import { celebrate } from "../../ui";
import { PHONE_QUERY, useMediaQuery } from "./useAnySheetOpen";

const doneKey = (userId: string) => `splitzy-intro-done:${userId}`;

const STEPS = [
  { icon: Coins, title: "Pick your currency", eyebrow: "Welcome to Splitzy" },
  { icon: CirclePlus, title: "Add your first expense", eyebrow: "Step 2 of 3" },
  { icon: Users, title: "Split with friends", eyebrow: "Step 3 of 3" },
] as const;

/**
 * Three glass steps the first time an account opens Splitzy: base currency,
 * a first expense, a first group. Skippable at every step and shown once per
 * account. Accounts that already have entries or groups never see it.
 */
export function FirstRunIntro({
  userId,
  suppressed,
  onAddExpense,
  onGoToGroups,
  onVisibleChange,
}: {
  userId: string;
  /** Hidden (not finished) while the add sheet it opened is up. */
  suppressed: boolean;
  onAddExpense: () => void;
  onGoToGroups: () => void;
  onVisibleChange?: (visible: boolean) => void;
}) {
  const { authFetch } = useAuth();
  const phone = useMediaQuery(PHONE_QUERY);
  const [active, setActive] = useState(false);
  const [step, setStep] = useState(0);
  const [base, setBase] = useState("INR");
  const [picked, setPicked] = useState("INR");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      if (localStorage.getItem(doneKey(userId)) === "1") return;
    } catch {
      return;
    }
    (async () => {
      try {
        const [expRes, groupRes, prefs] = await Promise.all([
          authFetch("/api/projects/expense-tracker/expenses?limit=1&direction=all&settled=all"),
          authFetch("/api/projects/expense-tracker/groups"),
          getPrefs(authFetch),
        ]);
        if (!expRes.ok || !groupRes.ok) return;
        const [exp, grp] = await Promise.all([expRes.json(), groupRes.json()]);
        if (cancelled) return;
        if ((exp?.total ?? 0) > 0 || (grp?.groups?.length ?? 0) > 0) {
          // Not a first run: someone already using Splitzy needs no tour.
          markDone();
          return;
        }
        const current = prefs?.baseCurrency ?? "INR";
        setBase(current);
        setPicked(current);
        setActive(true);
      } catch {
        /* offline: try again next visit */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const visible = active && !suppressed;

  useEffect(() => {
    onVisibleChange?.(visible);
  }, [visible, onVisibleChange]);

  useEffect(() => {
    if (!visible) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [visible, step]);

  function markDone() {
    try {
      localStorage.setItem(doneKey(userId), "1");
    } catch {
      /* private mode: the tour may show again next visit */
    }
  }

  function finish(celebrateIt: boolean) {
    markDone();
    setActive(false);
    if (celebrateIt) celebrate({ kind: "glow", message: "You're all set" });
  }

  async function saveCurrency() {
    if (picked === base) {
      setStep(1);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch("/api/projects/expense-tracker/prefs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseCurrency: picked }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't save your currency");
      invalidatePrefs();
      setBase(picked);
      setStep(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save your currency");
    } finally {
      setSaving(false);
    }
  }

  if (!visible || typeof document === "undefined") return null;
  const s = STEPS[step];

  return createPortal(
    <div className="splitzy fixed inset-0 z-[9990] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="splitzy-intro-title"
        aria-describedby="splitzy-intro-text"
        className={cn(
          "glass-sheet sheet-safe relative w-full max-w-md rounded-t-[28px] px-5 pb-5 pt-2 outline-none sm:rounded-3xl sm:p-6",
          phone ? "splitzy-sheet-up" : "splitzy-pop-in"
        )}
      >
        <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5" aria-label={`Step ${step + 1} of 3`} role="img">
            {STEPS.map((_, i) => (
              <span
                key={i}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none",
                  i === step ? "w-6 bg-gradient-to-r from-brand-400 to-fuchsia-400" : "w-1.5 bg-white/25"
                )}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => finish(false)}
            className="-mr-2 min-h-[44px] rounded-xl px-3 text-sm font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            Skip
          </button>
        </div>

        <div key={step} className="splitzy-fade-in flex flex-col items-center pt-2 text-center">
          <div className="splitzy-empty-orb glass relative grid h-20 w-20 place-items-center rounded-full">
            <s.icon aria-hidden="true" className="relative h-9 w-9 text-brand-200" />
          </div>
          <div className="mt-4 text-[11px] uppercase tracking-[0.18em] text-brand-300">{s.eyebrow}</div>
          <h2 id="splitzy-intro-title" className="mt-1 text-xl font-semibold text-zinc-50">
            {s.title}
          </h2>

          {step === 0 && (
            <>
              <p id="splitzy-intro-text" className="mt-1.5 max-w-xs text-sm leading-relaxed text-zinc-300">
                Every total and report is shown in it. You can still add a bill in any currency.
              </p>
              <div role="group" aria-label="Base currency" className="mt-4 grid w-full grid-cols-5 gap-2">
                {SUPPORTED_CURRENCIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={picked === c}
                    onClick={() => setPicked(c)}
                    className={cn(
                      "flex min-h-[52px] flex-col items-center justify-center rounded-2xl border text-xs font-semibold transition-all",
                      picked === c
                        ? "glass-active !border-transparent text-white"
                        : "!border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]"
                    )}
                  >
                    <span className="text-base leading-none" aria-hidden="true">
                      {currencySymbol(c).trim()}
                    </span>
                    <span className="mt-1 text-[10.5px] tracking-wide">{c}</span>
                  </button>
                ))}
              </div>
              {error && (
                <p role="alert" className="mt-3 text-xs text-[#ff6b8a]">
                  {error}
                </p>
              )}
              <PrimaryButton onClick={saveCurrency} disabled={saving}>
                {saving ? "Saving…" : "Continue"}
              </PrimaryButton>
            </>
          )}

          {step === 1 && (
            <>
              <p id="splitzy-intro-text" className="mt-1.5 max-w-xs text-sm leading-relaxed text-zinc-300">
                Tap the <span className="font-semibold text-zinc-100">+</span> button any time. Type
                it the way you&apos;d say it, like{" "}
                <span className="font-semibold text-zinc-100">“250 coffee yesterday”</span>, and
                Splitzy fills in the rest.
              </p>
              <PrimaryButton
                onClick={() => {
                  setStep(2);
                  onAddExpense();
                }}
              >
                Add an expense
              </PrimaryButton>
              <SecondaryRow onBack={() => setStep(0)} onNext={() => setStep(2)} nextLabel="Later" />
            </>
          )}

          {step === 2 && (
            <>
              <p id="splitzy-intro-text" className="mt-1.5 max-w-xs text-sm leading-relaxed text-zinc-300">
                Make a group for a trip, your flat or a dinner, or join one from an invite link.
                Splitzy keeps track of who owes whom.
              </p>
              <PrimaryButton
                onClick={() => {
                  finish(true);
                  onGoToGroups();
                }}
              >
                Create or join a group
              </PrimaryButton>
              <SecondaryRow onBack={() => setStep(1)} onNext={() => finish(true)} nextLabel="Done" />
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

function PrimaryButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="mt-5 min-h-[48px] w-full rounded-2xl bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_12px_30px_-12px_rgba(139,124,255,0.8)] transition-transform active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none"
    >
      {children}
    </button>
  );
}

function SecondaryRow({
  onBack,
  onNext,
  nextLabel,
}: {
  onBack: () => void;
  onNext: () => void;
  nextLabel: string;
}) {
  return (
    <div className="mt-2 flex w-full items-center justify-between">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[44px] rounded-xl px-3 text-sm font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
      >
        Back
      </button>
      <button
        type="button"
        onClick={onNext}
        className="min-h-[44px] rounded-xl px-3 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
      >
        {nextLabel}
      </button>
    </div>
  );
}
