"use client";

import { useState } from "react";
import { PartyPopper } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { Avatar } from "../../ui";
import {
  SettleAmountForm,
  UpiPayLink,
  actionBtn,
  recentlyReminded,
  settleKey,
} from "./SettleControls";
import { MINT, ROSE, bigMoney, isGuestId, type Member, type Settlement } from "./types";

/**
 * The top of a group: where the viewer stands, in big text. Their own debts
 * carry Pay via UPI and Settle (with the part-payment editor) right there;
 * people who owe them can be reminded.
 */
export function YourPosition({
  settlements,
  members,
  userId,
  cur,
  groupName,
  hasExpenses,
  payingKey,
  onSettlePayment,
  onUpiStart,
  onRemind,
  remindingKey,
}: {
  settlements: Settlement[];
  members: Member[];
  userId?: string;
  cur: string;
  groupName: string;
  /** Any unsettled expense in the group, to pick the "all square" wording. */
  hasExpenses: boolean;
  payingKey: string | null;
  /** `amount` may be less than the row: a part-payment. */
  onSettlePayment: (s: Settlement, amount: number) => void;
  onUpiStart: (s: Settlement) => void;
  onRemind: (s: Settlement) => void;
  remindingKey: string | null;
}) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  if (!userId) return null;

  const guest = (id: string) =>
    isGuestId(id) || !!members.find((m) => m.userId === id)?.isGuest;
  const iOwe = settlements.filter((s) => s.from.id === userId);
  const owedBy = settlements.filter((s) => s.to.id === userId);
  const owedTotal = owedBy.reduce((sum, s) => sum + s.amount, 0);
  const othersLeft = settlements.length - iOwe.length - owedBy.length;
  const state = iOwe.length > 0 ? "owe" : owedBy.length > 0 ? "owed" : "square";
  const glow = state === "owe" ? ROSE : state === "owed" ? MINT : "#8b7cff";
  const several = iOwe.length > 1;

  return (
    <section
      aria-labelledby="your-position-title"
      className="glass-strong splitzy-pop-in relative overflow-hidden rounded-3xl p-5 sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full opacity-30 blur-3xl"
        style={{ background: glow }}
      />
      <h3
        id="your-position-title"
        className="relative text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400"
      >
        Your position
      </h3>

      {state === "owe" && (
        <ul className="relative mt-3 flex flex-col gap-5">
          {iOwe.map((s) => {
            const key = settleKey(s);
            const editing = editingKey === key;
            return (
              <li key={key} className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <Avatar name={s.to.name} id={s.to.id} guest={guest(s.to.id)} size={several ? "md" : "lg"} decorative />
                  <p
                    className={cn(
                      "min-w-0 font-semibold leading-tight tracking-tight text-zinc-50",
                      several ? "text-xl sm:text-2xl" : "text-[26px] sm:text-[32px]"
                    )}
                  >
                    You owe <span className="break-words">{s.to.name}</span>{" "}
                    <span
                      className="whitespace-nowrap tabular-nums"
                      style={{ color: ROSE }}
                      title={formatMoney(s.amount, cur)}
                    >
                      {bigMoney(s.amount, cur)}
                    </span>
                  </p>
                </div>
                <div className={cn("flex flex-wrap items-center gap-2", several ? "sm:pl-12" : "sm:pl-[60px]")}>
                  <UpiPayLink settlement={s} groupName={groupName} onStart={onUpiStart} primary showId />
                  <button
                    type="button"
                    onClick={() => setEditingKey(editing ? null : key)}
                    disabled={payingKey !== null}
                    aria-expanded={editing}
                    title={`Record that you paid ${s.to.name} — all of it or part`}
                    className={cn(
                      actionBtn,
                      s.toUpi
                        ? "bg-white/[0.07] text-zinc-100 hover:bg-white/[0.12]"
                        : "bg-gradient-to-r from-brand-600 via-brand-500 to-fuchsia-500 text-white shadow-lg shadow-brand-500/30"
                    )}
                  >
                    {payingKey === key ? "Recording…" : "Settle"}
                  </button>
                </div>
                {editing && (
                  <SettleAmountForm
                    settlement={s}
                    cur={cur}
                    busy={payingKey !== null}
                    className={several ? "sm:ml-12" : "sm:ml-[60px]"}
                    onCancel={() => setEditingKey(null)}
                    onSubmit={(amount) => {
                      setEditingKey(null);
                      onSettlePayment(s, amount);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {state === "owed" && (
        <p className="relative mt-2 text-[28px] font-semibold leading-tight tracking-tight text-zinc-50 sm:text-[34px]">
          You&rsquo;re owed{" "}
          <span className="whitespace-nowrap tabular-nums" style={{ color: MINT }} title={formatMoney(owedTotal, cur)}>
            {bigMoney(owedTotal, cur)}
          </span>
        </p>
      )}

      {owedBy.length > 0 && (
        <ul className={cn("relative flex flex-col gap-2", state === "owe" ? "mt-5" : "mt-4")}>
          {owedBy.map((s) => {
            const key = settleKey(s);
            const canRemind = !isGuestId(s.from.id);
            const reminded = recentlyReminded(s.remindedAt);
            return (
              <li key={key} className="flex items-center gap-3 rounded-2xl bg-white/[0.045] py-1.5 pl-2.5 pr-1.5">
                <Avatar name={s.from.name} id={s.from.id} guest={guest(s.from.id)} size="sm" decorative />
                <span className="min-w-0 flex-1 text-sm text-zinc-300">
                  <span className="font-medium text-zinc-100">{s.from.name}</span> owes you{" "}
                  <span className="whitespace-nowrap font-semibold tabular-nums" style={{ color: MINT }}>
                    {formatMoney(s.amount, cur)}
                  </span>
                </span>
                {canRemind && (
                  <button
                    type="button"
                    onClick={() => onRemind(s)}
                    disabled={reminded || remindingKey !== null}
                    title={
                      reminded
                        ? `${s.from.name} was reminded in the last 24 hours`
                        : `Remind ${s.from.name} to settle up`
                    }
                    className={cn(actionBtn, "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25")}
                  >
                    {remindingKey === key ? "…" : reminded ? "Reminded" : "Remind"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {state === "square" && (
        <>
          <p className="relative mt-2 text-[28px] font-semibold leading-tight tracking-tight text-zinc-50 sm:text-[34px]">
            All square{" "}
            <PartyPopper aria-hidden="true" className="inline h-7 w-7 align-[-3px] text-[#5cf2b5] sm:h-8 sm:w-8" />
          </p>
          <p className="relative mt-1.5 text-sm text-zinc-400">
            {othersLeft > 0
              ? `Nothing between you and anyone. ${othersLeft} ${
                  othersLeft === 1 ? "payment is" : "payments are"
                } left between others.`
              : hasExpenses
                ? "Nobody owes anything right now."
                : "Add an expense and Splitzy works out who owes whom."}
          </p>
        </>
      )}
    </section>
  );
}
