"use client";

import type { ReactNode } from "react";
import { cn } from "../../../../lib/utils";
import { useBrowserPush } from "../useBrowserPush";

/** A short note under the setting: neutral, or amber when the user must act. */
function Note({ tone = "neutral", children }: { tone?: "neutral" | "warn"; children: ReactNode }) {
  return (
    <p
      role="status"
      className={cn(
        "rounded-2xl px-3.5 py-2.5 text-sm leading-6",
        tone === "warn"
          ? "bg-amber-500/10 text-amber-200 ring-1 ring-inset ring-amber-500/25"
          : "bg-white/[0.04] text-zinc-400"
      )}
    >
      {children}
    </p>
  );
}

/** The "notify me in this browser" switch in Settings. Logic: useBrowserPush. */
export function BrowserNotifications() {
  const { state, busy, turnOn, turnOff } = useBrowserPush();

  if (state === "checking")
    return (
      <p role="status" className="flex min-h-[44px] items-center gap-2 text-sm text-zinc-500">
        <span aria-hidden="true" className="splitzy-skeleton block h-[30px] w-[50px] rounded-full" />
        Checking this browser…
      </p>
    );
  if (state === "unsupported")
    return (
      <Note>
        This browser doesn’t support push notifications. On iPhone and iPad, add the site to your
        Home Screen first (Share → Add to Home Screen), then open it from there.
      </Note>
    );
  if (state === "unconfigured") return <Note>Browser notifications aren’t set up on the server yet.</Note>;
  if (state === "blocked")
    return (
      <Note tone="warn">
        Notifications are blocked for this site. Click the padlock in the address bar, allow
        notifications, then reload.
      </Note>
    );

  const on = state === "on";
  return (
    <div className="flex items-center gap-2">
      {/* A 44px tap target around an iPhone-sized 50×30 track. */}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Browser notifications"
        aria-busy={busy}
        disabled={busy}
        onClick={on ? turnOff : turnOn}
        className="group relative -ml-1 inline-flex h-11 w-[60px] shrink-0 items-center justify-center rounded-full focus-visible:outline-none disabled:opacity-50"
      >
        <span
          aria-hidden="true"
          className={cn(
            "relative block h-[30px] w-[50px] rounded-full transition-colors duration-200 motion-reduce:transition-none group-focus-visible:ring-2 group-focus-visible:ring-brand-400/70",
            on
              ? "bg-gradient-to-r from-brand-500 to-fuchsia-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
              : "bg-white/[0.12] ring-1 ring-inset ring-white/10"
          )}
        >
          <span
            className={cn(
              "absolute top-[3px] h-6 w-6 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.3)] transition-[left] duration-200 motion-reduce:transition-none",
              on ? "left-[23px]" : "left-[3px]"
            )}
          />
        </span>
      </button>
      <span className="text-sm text-zinc-300" aria-live="polite">
        {busy ? "Working…" : on ? "On in this browser" : "Off in this browser"}
      </span>
    </div>
  );
}
