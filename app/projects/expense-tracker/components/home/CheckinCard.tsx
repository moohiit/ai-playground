"use client";

import { useEffect, useId, useState } from "react";
import { ArrowDown, ArrowUp, Lightbulb, MessageCircle, Minus, Sparkles, X } from "lucide-react";
import { cn, deviceTimeZone, localISODate } from "../../../../../lib/utils";
import { useAuth } from "../../../../../lib/authContext";
import { headlineMoney } from "../../ui";
import { navigateTo } from "../shell/events";

export type CheckinHighlight = {
  label: string;
  value: number;
  currency: string;
  change?: number;
  direction: "up" | "down" | "flat";
};

export type Checkin = {
  weekStart: string;
  headline: string;
  body: string;
  highlights: CheckinHighlight[];
  tip?: string;
  generatedAt: string;
};

const COACH_PREFILL_KEY = "splitzy:coach-prefill";
const COACH_QUESTION = "Tell me more about last week's spending";
const dismissKey = (userId: string) => `splitzy-checkin-dismissed:${userId}`;

// Home remounts on every tab switch; the check-in only changes once a week,
// so keep the answer for this user and day instead of asking again.
let cache: { key: string; checkin: Checkin | null } | null = null;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14–20 Dec", or "28 Dec – 3 Jan" across a month. */
function weekLabel(weekStart: string): string {
  const [y, m, d] = weekStart.split("-").map(Number);
  if (!y || !m || !d) return "";
  const start = new Date(Date.UTC(y, m - 1, d));
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const sm = MONTHS[start.getUTCMonth()];
  const em = MONTHS[end.getUTCMonth()];
  return sm === em
    ? `${start.getUTCDate()}–${end.getUTCDate()} ${em}`
    : `${start.getUTCDate()} ${sm} – ${end.getUTCDate()} ${em}`;
}

function isCheckin(x: unknown): x is Checkin {
  const c = x as Checkin | null;
  return (
    !!c &&
    typeof c.weekStart === "string" &&
    typeof c.headline === "string" &&
    typeof c.body === "string" &&
    Array.isArray(c.highlights)
  );
}

/**
 * Last week in a few lines, written by the AI coach: a headline, a sentence
 * or two, up to three pills for what moved, and a tip. Loads on its own so it
 * never holds up Home, renders nothing until it has something to say (and on
 * any error), and the X hides it until next week's arrives.
 */
export function CheckinCard() {
  const { authFetch, user } = useAuth();
  const userId = user?.userId ?? null;
  const [checkin, setCheckin] = useState<Checkin | null>(null);
  const [hidden, setHidden] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!userId) return;
    const today = localISODate();
    const key = `${userId}:${today}`;
    let live = true;

    const show = (c: Checkin | null) => {
      if (!live || !c) return;
      let dismissed: string | null = null;
      try {
        dismissed = localStorage.getItem(dismissKey(userId));
      } catch {
        /* storage blocked: just show it */
      }
      if (dismissed === c.weekStart) return;
      setCheckin(c);
    };

    if (cache?.key === key) {
      show(cache.checkin);
      return () => {
        live = false;
      };
    }

    authFetch(
      `/api/projects/expense-tracker/checkin?today=${today}&tz=${encodeURIComponent(deviceTimeZone())}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !("checkin" in d)) return; // an error body: stay hidden
        const c = isCheckin(d.checkin) ? d.checkin : null;
        cache = { key, checkin: c };
        show(c);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [authFetch, userId]);

  if (!checkin || hidden) return null;

  function dismiss() {
    setHidden(true);
    try {
      if (userId && checkin) localStorage.setItem(dismissKey(userId), checkin.weekStart);
    } catch {
      /* hidden for this visit at least */
    }
  }

  function askCoach() {
    try {
      sessionStorage.setItem(COACH_PREFILL_KEY, COACH_QUESTION);
    } catch {
      /* the coach just opens empty */
    }
    navigateTo("Coach");
  }

  const pills = checkin.highlights.slice(0, 3);

  return (
    <section
      aria-labelledby={titleId}
      className="glass animate-fade-up relative overflow-hidden rounded-3xl p-4"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full blur-2xl"
        style={{ background: "radial-gradient(circle, rgba(139,124,255,0.34), transparent 70%)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-20 -left-10 h-40 w-40 rounded-full blur-2xl"
        style={{ background: "radial-gradient(circle, rgba(94,231,255,0.16), transparent 70%)" }}
      />

      <div className="relative flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-brand-300"
        >
          <Sparkles className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
            Weekly check-in · {weekLabel(checkin.weekStart)}
          </p>
          <h2 id={titleId} className="mt-0.5 text-[15px] font-semibold leading-snug text-zinc-50">
            {checkin.headline}
          </h2>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Hide this check-in until next week"
          className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>

      <p className="relative mt-2 text-sm leading-relaxed text-zinc-300">{checkin.body}</p>

      {pills.length > 0 && (
        <ul aria-label="Last week's numbers" className="relative mt-3 flex flex-wrap gap-2">
          {pills.map((h) => (
            <HighlightPill key={h.label} h={h} />
          ))}
        </ul>
      )}

      {checkin.tip && (
        <p className="relative mt-3 flex items-start gap-2 rounded-2xl bg-white/[0.04] px-3 py-2.5 text-sm leading-snug text-zinc-300">
          <Lightbulb aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span>
            <span className="sr-only">Tip: </span>
            {checkin.tip}
          </span>
        </p>
      )}

      <button
        type="button"
        onClick={askCoach}
        className="relative mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/[0.08] px-4 text-sm font-semibold text-zinc-100 transition-all hover:bg-white/[0.14] active:scale-[0.97] motion-reduce:active:scale-100"
      >
        <MessageCircle aria-hidden="true" className="h-4 w-4 text-brand-300" />
        Ask coach
      </button>
    </section>
  );
}

function HighlightPill({ h }: { h: CheckinHighlight }) {
  // Spending going up is the one to watch; going down is good news.
  const Icon = h.direction === "up" ? ArrowUp : h.direction === "down" ? ArrowDown : Minus;
  const change =
    h.change !== undefined && h.direction !== "flat" ? `${Math.abs(h.change)}%` : null;
  const spoken = [
    `${h.label}: ${headlineMoney(h.value, h.currency)}`,
    h.direction === "flat"
      ? "about the same as the week before"
      : change
        ? `${h.direction} ${change} on the week before`
        : h.direction === "up"
          ? "none the week before"
          : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <li
      className={cn(
        "inline-flex min-h-[32px] max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs ring-1 ring-inset",
        h.direction === "up" && "bg-amber-500/10 ring-amber-500/25",
        h.direction === "down" && "bg-emerald-500/10 ring-emerald-500/25",
        h.direction === "flat" && "bg-white/[0.05] ring-white/10"
      )}
    >
      <span className="sr-only">{spoken}</span>
      <Icon
        aria-hidden="true"
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          h.direction === "up" && "text-amber-300",
          h.direction === "down" && "text-[#5cf2b5]",
          h.direction === "flat" && "text-zinc-400"
        )}
      />
      <span aria-hidden="true" className="truncate text-zinc-300">
        {h.label}
      </span>
      <span aria-hidden="true" className="shrink-0 font-semibold tabular-nums text-zinc-50">
        {headlineMoney(h.value, h.currency)}
      </span>
      {change && (
        <span
          aria-hidden="true"
          className={cn(
            "shrink-0 font-semibold tabular-nums",
            h.direction === "up" ? "text-amber-300" : "text-[#5cf2b5]"
          )}
        >
          {change}
        </span>
      )}
    </li>
  );
}
