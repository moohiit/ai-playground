"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { navigateTo } from "./events";
import { PHONE_QUERY, useMediaQuery } from "./useAnySheetOpen";
import { WHATS_NEW } from "./releaseNotes";

// The last release whose notes this account has seen (or was spared) in
// this browser.
const seenKey = (userId: string) => `splitzy-whats-new:${userId}`;
// FirstRunIntro's record that this account is past the intro in this browser
// (its `doneKey`). Keep the two in step.
const introDoneKey = (userId: string) => `splitzy-intro-done:${userId}`;

// Let the page land first; a sheet that arrives with it gets dismissed unread.
const SETTLE_MS = 800;
// How long to wait for the intro to decide about an account it has no
// record of (it asks the server). Past this, the next visit decides.
const INTRO_POLL_MS = 500;
const INTRO_POLL_TRIES = 30;

function markSeen(userId: string) {
  try {
    localStorage.setItem(seenKey(userId), WHATS_NEW.release);
  } catch {
    /* private mode: it may show again next visit */
  }
}

type Stage = "off" | "waiting" | "due" | "open";

/**
 * "What's new", once per release, for people who were already using
 * Splitzy. The notes live in releaseNotes.ts.
 *
 * Who counts as already using it: an account the first-run intro has
 * finished with in this browser, or one it skips because it already has
 * expenses or groups. A new account gets the intro instead, and the release
 * is marked seen for it without showing anything.
 */
export function WhatsNew({
  userId,
  introVisible,
  suppressed,
}: {
  userId: string;
  /** The first-run intro is on screen: this is a new account. */
  introVisible: boolean;
  /** Held back (not used up) while another sheet is up or Home is not showing. */
  suppressed: boolean;
}) {
  const phone = useMediaQuery(PHONE_QUERY);
  const [stage, setStage] = useState<Stage>("off");
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    setStage("off");
    try {
      if (localStorage.getItem(seenKey(userId)) === WHATS_NEW.release) return;
      // No record of the intro yet: it is still working out whether this
      // account is new, so wait for its answer.
      setStage(localStorage.getItem(introDoneKey(userId)) === "1" ? "due" : "waiting");
    } catch {
      /* storage blocked: it could not be remembered, so it is not shown */
    }
  }, [userId]);

  // A new account gets the intro; this release is not news to them.
  useEffect(() => {
    if (!introVisible) return;
    markSeen(userId);
    setStage("off");
  }, [introVisible, userId]);

  // The intro marks itself done without showing when the account already
  // has expenses or groups: someone who was using Splitzy before.
  useEffect(() => {
    if (stage !== "waiting") return;
    let tries = 0;
    const timer = setInterval(() => {
      let done = false;
      try {
        done = localStorage.getItem(introDoneKey(userId)) === "1";
      } catch {
        /* treated as not yet */
      }
      if (done) setStage("due");
      else if (++tries >= INTRO_POLL_TRIES) setStage("off");
    }, INTRO_POLL_MS);
    return () => clearInterval(timer);
  }, [stage, userId]);

  useEffect(() => {
    if (stage !== "due" || suppressed) return;
    const timer = setTimeout(() => setStage("open"), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [stage, suppressed]);

  const close = useCallback(
    (thenOpenTab?: string) => {
      markSeen(userId);
      setStage("off");
      if (thenOpenTab) navigateTo(thenOpenTab);
    },
    [userId]
  );

  const open = stage === "open";
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        return;
      }
      if (e.key !== "Tab") return;
      // Keep Tab inside the sheet while it is up.
      const buttons = dialogRef.current?.querySelectorAll<HTMLElement>("button");
      if (!buttons || buttons.length === 0) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="splitzy fixed inset-0 z-[9990] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={() => close()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "glass-sheet sheet-safe relative flex max-h-[90dvh] w-full max-w-md flex-col rounded-t-[28px] px-5 pb-5 pt-2 outline-none sm:rounded-3xl sm:p-6",
          phone ? "splitzy-sheet-up" : "splitzy-pop-in"
        )}
      >
        <div className="mx-auto mb-2 h-1.5 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/60 to-transparent" />

        <div className="flex shrink-0 items-center gap-3 pt-1">
          <span
            aria-hidden="true"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/[0.07] text-brand-300"
          >
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
              Splitzy {WHATS_NEW.release}
            </p>
            <h2 id={titleId} className="text-xl font-semibold text-zinc-50">
              What&apos;s new
            </h2>
          </div>
        </div>

        <ul className="mt-4 flex min-h-0 flex-col gap-3.5 overflow-y-auto">
          {WHATS_NEW.items.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-brand-300"
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-zinc-50">{title}</span>
                <span className="block text-sm leading-snug text-zinc-300">{text}</span>
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-5 flex shrink-0 flex-col gap-2">
          <button
            type="button"
            onClick={() => close(WHATS_NEW.action.tab)}
            className="min-h-[48px] w-full rounded-2xl bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 px-5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_12px_30px_-12px_rgba(139,124,255,0.8)] transition-transform active:scale-[0.98] motion-reduce:transition-none"
          >
            {WHATS_NEW.action.label}
          </button>
          <button
            type="button"
            onClick={() => close()}
            className="min-h-[44px] w-full rounded-2xl border border-white/10 bg-white/[0.08] px-5 text-sm font-semibold text-zinc-100 transition-colors hover:bg-white/[0.14]"
          >
            Got it
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
