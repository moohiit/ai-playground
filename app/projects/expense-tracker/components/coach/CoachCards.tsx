"use client";

import type { ReactNode } from "react";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { headlineMoney } from "../../ui";
import type { CoachCard } from "./stream";

type StatCard = Extract<CoachCard, { kind: "stat" }>;
type BarsCard = Extract<CoachCard, { kind: "bars" }>;
type ListCard = Extract<CoachCard, { kind: "list" }>;

const MAX_ROWS = 8;

/** The numbers behind a reply: stat tiles first, then bar and list cards. */
export function CoachCards({ cards }: { cards: CoachCard[] }) {
  if (cards.length === 0) return null;
  const stats = cards.filter((c): c is StatCard => c.kind === "stat");
  const rest = cards.filter((c): c is BarsCard | ListCard => c.kind !== "stat");
  return (
    <div className="flex w-full flex-col gap-2">
      {stats.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {stats.map((c, i) => (
            <StatTile key={`${c.label}-${i}`} card={c} wide={stats.length % 2 === 1 && i === stats.length - 1} />
          ))}
        </div>
      )}
      {rest.map((c, i) =>
        c.kind === "bars" ? <Bars key={`${c.title}-${i}`} card={c} /> : <List key={`${c.title}-${i}`} card={c} />
      )}
    </div>
  );
}

function StatTile({ card, wide }: { card: StatCard; wide: boolean }) {
  return (
    <div
      className={`splitzy-pop-in rounded-2xl bg-white/[0.06] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] ${
        wide ? "col-span-2" : ""
      }`}
    >
      <p className="truncate text-[11px] font-medium uppercase tracking-wide text-zinc-400">{card.label}</p>
      <p className="mt-0.5 truncate text-lg font-semibold tabular-nums text-zinc-50">
        {headlineMoney(card.value, card.currency)}
      </p>
      {card.sub && <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-400">{card.sub}</p>}
    </div>
  );
}

function CardFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="splitzy-pop-in rounded-2xl bg-white/[0.06] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
    >
      <h4 className="mb-2 text-xs font-semibold text-zinc-300">{title}</h4>
      {children}
    </section>
  );
}

/** Horizontal bars scaled to the largest value. Drawn with divs; the figures are in the text. */
function Bars({ card }: { card: BarsCard }) {
  const items = card.items.slice(0, MAX_ROWS);
  const max = Math.max(...items.map((it) => Math.abs(it.value)), 0);
  return (
    <CardFrame title={card.title}>
      <ul className="flex flex-col gap-2.5">
        {items.map((it, i) => {
          const pct = max > 0 ? Math.max(2, (Math.abs(it.value) / max) * 100) : 0;
          return (
            <li key={`${it.label}-${i}`} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 truncate text-zinc-300">{it.label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-zinc-100">
                  {headlineMoney(it.value, card.currency)}
                </span>
              </div>
              <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500 motion-safe:transition-[width] motion-safe:duration-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </CardFrame>
  );
}

function List({ card }: { card: ListCard }) {
  const items = card.items.slice(0, MAX_ROWS);
  return (
    <CardFrame title={card.title}>
      <ul className="-my-1 divide-y divide-white/[0.06]">
        {items.map((it, i) => (
          <li key={`${it.label}-${i}`} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm text-zinc-100">{it.label}</p>
              {it.sub && <p className="truncate text-[11px] text-zinc-400">{it.sub}</p>}
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-zinc-100">
              {formatMoney(it.value, card.currency)}
            </span>
          </li>
        ))}
      </ul>
    </CardFrame>
  );
}
