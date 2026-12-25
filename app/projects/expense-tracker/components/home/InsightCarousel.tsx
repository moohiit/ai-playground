"use client";

import { useId, type ReactNode } from "react";
import { Lightbulb } from "lucide-react";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { Carousel, CategoryBadge, categoryColor, dayLabel, headlineMoney, withAlpha } from "../../ui";
import { navigateTo } from "./events";
import type { Anomaly, Insights, Subscription } from "./types";

const CADENCE: Record<Subscription["cadence"], string> = {
  weekly: "a week",
  monthly: "a month",
  yearly: "a year",
};

/** Whole rupees stay whole ("₹649"); anything with paise keeps them. */
function money(amount: number, base: string): string {
  return Number.isInteger(amount) ? headlineMoney(amount, base) : formatMoney(amount, base);
}

type Card = {
  key: string;
  category: string;
  eyebrow: string;
  title: string;
  body: ReactNode;
  action: { label: string; onClick: () => void; busy?: boolean; busyLabel?: string };
};

function anomalyCard(a: Anomaly, base: string): Card {
  const when = dayLabel(a.date);
  const usual = headlineMoney(a.median, base);
  return {
    key: `a-${a._id}`,
    category: a.category,
    eyebrow: "Unusual spend",
    title: `${money(a.amount, base)} at ${a.description}`,
    body:
      a.ratio >= 3
        ? `Far above your usual ${a.category} spend of around ${usual}${when ? ` · ${when}` : ""}.`
        : `About ${a.ratio.toFixed(1)}× your usual ${a.category} spend of ${usual}${when ? ` · ${when}` : ""}.`,
    action: { label: `Set a ${a.category} budget?`, onClick: () => navigateTo("Budgets") },
  };
}

function subscriptionCard(
  s: Subscription,
  base: string,
  trackingKey: string | null,
  onTrack: (s: Subscription) => void
): Card {
  const next = dayLabel(s.nextDate);
  return {
    key: `s-${s.key}`,
    category: s.category,
    eyebrow: "Looks like a subscription",
    title: `${s.description} · ${money(s.amount, base)} ${CADENCE[s.cadence] ?? s.cadence}`,
    body: (
      <>
        Seen {s.occurrences} times{next ? `, next one around ${next}` : ""}.
        {s.priceChange != null && s.priceChange !== 0 && (
          <span className={s.priceChange > 0 ? "text-amber-300" : "text-[#5cf2b5]"}>
            {" "}
            The last charge went {s.priceChange > 0 ? "up" : "down"} by{" "}
            {formatMoney(Math.abs(s.priceChange), base)}.
          </span>
        )}
      </>
    ),
    action: {
      label: "Track as recurring",
      onClick: () => onTrack(s),
      busy: trackingKey === s.key,
      busyLabel: "Tracking…",
    },
  };
}

/** Insights as swipeable cards, each with one friendly next step. */
export function InsightCarousel({
  insights,
  base,
  trackingKey,
  onTrack,
}: {
  insights: Insights;
  base: string;
  trackingKey: string | null;
  onTrack: (s: Subscription) => void;
}) {
  const titleId = useId();
  const subs = insights.subscriptions.slice(0, 4).map((s) => subscriptionCard(s, base, trackingKey, onTrack));
  const odd = insights.anomalies.slice(0, 4).map((a) => anomalyCard(a, base));
  // Alternate the two kinds so a swipe always shows something different.
  const cards: Card[] = [];
  for (let i = 0; i < Math.max(subs.length, odd.length); i++) {
    if (odd[i]) cards.push(odd[i]);
    if (subs[i]) cards.push(subs[i]);
  }
  if (cards.length === 0) return null;

  return (
    <section aria-labelledby={titleId}>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 id={titleId} className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
          <Lightbulb aria-hidden="true" className="h-4 w-4 text-amber-300" />
          For you
        </h2>
        <span className="text-xs text-zinc-400">
          {cards.length} {cards.length === 1 ? "tip" : "tips"}
        </span>
      </div>
      <Carousel label="Insights" bleed>
        {cards.map((c) => (
          <InsightCard key={c.key} card={c} />
        ))}
      </Carousel>
    </section>
  );
}

function InsightCard({ card }: { card: Card }) {
  const color = categoryColor(card.category);
  return (
    <article className="glass relative flex h-full min-h-[188px] flex-col gap-3 overflow-hidden rounded-3xl p-4">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full blur-2xl"
        style={{ background: `radial-gradient(circle, ${withAlpha(color, 0.32)}, transparent 70%)` }}
      />
      <div className="relative flex items-center gap-2.5">
        <CategoryBadge category={card.category} size="md" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
          {card.eyebrow}
        </span>
      </div>
      <div className="relative min-w-0 flex-1">
        <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-zinc-50">
          {card.title}
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-zinc-400">{card.body}</p>
      </div>
      <button
        type="button"
        onClick={card.action.onClick}
        disabled={card.action.busy}
        className="relative min-h-[44px] self-start rounded-xl border border-white/10 bg-white/[0.08] px-4 text-sm font-semibold text-zinc-100 transition-all hover:bg-white/[0.14] active:scale-[0.97] disabled:opacity-60"
      >
        {card.action.busy ? card.action.busyLabel : card.action.label}
      </button>
    </article>
  );
}
