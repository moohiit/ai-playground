"use client";

import { useEffect, useState } from "react";
import { useBrowserPush } from "../useBrowserPush";

/**
 * A one-time, in-app invitation to turn on browser notifications.
 *
 * This is a "soft ask": it is our own banner, not the browser's prompt. The
 * real prompt only appears if the user clicks "Turn on" — their click — so it
 * is wanted when it shows. "Not now" costs nothing: it never touches the
 * browser permission, which, once blocked, a site can never ask for again.
 *
 * Shown only while the answer is still open (state "off"): never to someone
 * already subscribed, who blocked it, or whose browser cannot do it. Dismissal
 * is remembered per browser, because the permission is per browser too.
 */
const DISMISSED_KEY = "splitzy-push-banner-dismissed";

export function PushBanner() {
  const { state, busy, turnOn } = useBrowserPush();
  // Start hidden: localStorage is unreadable during server render, and a
  // banner that flashes and vanishes is worse than one that arrives a beat late.
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISSED_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      /* private mode: it will simply show again next visit */
    }
  }

  if (state !== "off" || dismissed) return null;

  return (
    <div
      role="region"
      aria-label="Turn on notifications"
      className="glass splitzy-pop-in relative flex flex-col gap-3 overflow-hidden rounded-[22px] p-4 sm:flex-row sm:items-center sm:gap-4"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-10 -top-14 h-36 w-36 rounded-full bg-brand-500/20 blur-2xl"
      />
      <div className="relative flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <span
          aria-hidden="true"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_8px_20px_-10px_rgba(139,124,255,0.8)]"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-50">Know when your groups change</p>
          <p className="mt-0.5 text-xs leading-5 text-zinc-400">
            Get a notification in this browser when someone adds an expense, pays you back or reminds
            you, even when Splitzy isn’t open. You can turn it off any time in Settings.
          </p>
        </div>
      </div>
      <div className="relative grid shrink-0 grid-cols-2 gap-2 sm:flex sm:items-center">
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 disabled:opacity-50"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={async () => {
            await turnOn();
            // Whatever they answered at the browser prompt, the question has
            // been put; do not put it again.
            dismiss();
          }}
          disabled={busy}
          aria-busy={busy}
          className="min-h-[44px] rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 disabled:opacity-50"
        >
          {busy ? "Working…" : "Turn on"}
        </button>
      </div>
    </div>
  );
}
