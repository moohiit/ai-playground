import { cn } from "../../../../../lib/utils";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import { headlineMoney } from "../../ui";

/**
 * What the filtered list adds up to. Follows the Flow filter so it matches
 * the rows below; Net flow appears only when there is income to net against.
 */
export function ListSummary({
  direction,
  totalAmount,
  myShareAmount,
  incomeAmount,
  netAmount,
  count,
  base,
}: {
  direction: "expense" | "income" | "all";
  totalAmount: number;
  myShareAmount: number;
  incomeAmount: number;
  netAmount: number;
  count: number;
  base: string;
}) {
  const entries = `${count} ${count === 1 ? "entry" : "entries"}`;
  const showNet = incomeAmount > 0 && direction !== "all";

  return (
    <div className={cn("grid gap-3", showNet && "sm:grid-cols-[1.6fr_1fr]")}>
      <div className="glass flex flex-wrap items-end justify-between gap-x-6 gap-y-2 rounded-2xl px-4 py-3">
        {direction === "expense" ? (
          <>
            <Figure label="My share" value={headlineMoney(myShareAmount, base)} hint={entries} accent="text-emerald-300" />
            <div className="flex gap-6 text-right">
              <Figure
                label="Overall"
                value={headlineMoney(totalAmount, base)}
                hint="incl. all members"
                accent="text-brand-300"
                small
              />
              <Figure
                label="Yours"
                value={totalAmount > 0 ? `${Math.round((myShareAmount / totalAmount) * 100)}%` : "—"}
                hint="of overall"
                accent="text-emerald-300"
                small
              />
            </div>
          </>
        ) : direction === "income" ? (
          <Figure label="Total income" value={headlineMoney(incomeAmount, base)} hint={entries} accent="text-[#5cf2b5]" />
        ) : (
          <Figure
            label="Net (income − spend)"
            value={headlineMoney(netAmount, base)}
            hint={entries}
            accent={netAmount < 0 ? "text-[#ff6b8a]" : "text-[#5cf2b5]"}
          />
        )}
      </div>

      {showNet && (
        <div className="glass flex items-end justify-between gap-4 rounded-2xl px-4 py-3">
          <Figure
            label="Net flow"
            value={headlineMoney(netAmount, base)}
            hint={`Income ${formatMoney(incomeAmount, base)}`}
            accent={netAmount < 0 ? "text-[#ff6b8a]" : "text-[#5cf2b5]"}
          />
        </div>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  hint,
  accent,
  small = false,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: string;
  small?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-medium uppercase tracking-[0.1em] text-zinc-400">{label}</div>
      <div
        className={cn(
          "font-semibold tabular-nums [overflow-wrap:anywhere]",
          small ? "text-base" : "text-2xl",
          accent ?? "text-zinc-50"
        )}
      >
        {value}
      </div>
      {hint && <div className="text-[11px] text-zinc-400">{hint}</div>}
    </div>
  );
}
