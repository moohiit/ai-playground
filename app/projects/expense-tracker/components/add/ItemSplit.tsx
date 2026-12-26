"use client";

import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Check,
  CircleAlert,
  CircleCheck,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  Users,
} from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { formatMoney } from "../../../../../modules/expense-tracker/currencies";
import {
  ITEM_SPLIT_TOLERANCE,
  chargesTotal,
  itemChargesGap,
  itemSplitBreakdown,
  itemsTotal,
  lineTotal,
} from "../../../../../modules/expense-tracker/balance";
import type { ExpenseItem } from "../../../../../modules/expense-tracker/models";
import { Avatar } from "../../ui";
import { sanitizeAmount } from "./amount";
import { itemMoney as money, itemSplitBlocker, unassignedItems, type BillCharge } from "./ItemSplitModel";

/** Someone the bill is split with. */
export type SplitPerson = { memberId: string; name: string; guest?: boolean };

const label = "text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400";
const field =
  "min-h-[44px] w-full min-w-0 rounded-xl border !border-white/10 bg-zinc-950/60 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:!border-brand-400/70 focus:outline-none focus:ring-2 focus:ring-brand-500/30";
const smallButton =
  "inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border !border-white/10 bg-white/[0.06] px-3 text-xs font-semibold text-zinc-100 transition-colors hover:bg-white/[0.1] motion-reduce:transition-none";
const linkButton =
  "inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-brand-300 transition-colors hover:bg-white/[0.06] hover:text-brand-50 motion-reduce:transition-none";

/** Whatever was typed, as a number ("" is 0). */
const typed = (s: string) => {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The "By item" split: who had which item, live totals per person, and the
 * bill's charges shared by what each person had. Every number comes from
 * balance.ts — the very code the server saves with.
 */
export function ItemSplit({
  items,
  charges,
  onItemsChange,
  onChargesChange,
  people,
  meId,
  amount,
  currency,
  onUseAmount,
}: {
  items: ExpenseItem[];
  charges: BillCharge[];
  onItemsChange: (items: ExpenseItem[]) => void;
  onChargesChange: (charges: BillCharge[]) => void;
  /** The members the expense is split among, in order. */
  people: SplitPerson[];
  /** The signed-in user, shown as "You". */
  meId?: string;
  /** The expense amount; 0 when not entered yet. */
  amount: number;
  currency: string;
  /** "Use ₹X as the amount", when the items and charges disagree with it. */
  onUseAmount: (amount: number) => void;
}) {
  const [editing, setEditing] = useState<{ kind: "item" | "charge"; index: number } | null>(null);

  const ids = useMemo(() => people.map((p) => p.memberId), [people]);
  const amt = Number.isFinite(amount) && amount > 0 ? amount : 0;
  // Before an amount is typed, show what the listed bill comes to.
  const listed = Math.round((itemsTotal(items) + chargesTotal(charges)) * 100) / 100;
  const basis = amt > 0 ? amt : Math.max(0, listed);
  const shares = useMemo(() => itemSplitBreakdown(basis, items, people), [basis, items, people]);
  const open = useMemo(() => new Set(unassignedItems(items, ids)), [items, ids]);
  const gap = amt > 0 ? itemChargesGap(amt, items, charges) : 0;
  const blocker = itemSplitBlocker(amt, items, charges, ids, currency);
  const nameOf = (p: SplitPerson) => (p.memberId === meId ? "You" : p.name);
  const firstName = (p: SplitPerson) => (p.memberId === meId ? "You" : p.name.split(" ")[0]);

  function setItem(index: number, next: ExpenseItem) {
    onItemsChange(items.map((it, i) => (i === index ? next : it)));
  }
  function toggle(index: number, memberId: string) {
    const it = items[index];
    const current = (it.assignedTo ?? []).filter((id) => ids.includes(id));
    setItem(index, {
      ...it,
      assignedTo: current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [...current, memberId],
    });
  }
  function toggleEveryone(index: number) {
    const it = items[index];
    const all = ids.every((id) => it.assignedTo?.includes(id));
    setItem(index, { ...it, assignedTo: all ? [] : [...ids] });
  }
  function addItem() {
    onItemsChange([...items, { name: "", quantity: 1, price: 0, assignedTo: [] }]);
    setEditing({ kind: "item", index: items.length });
  }
  function addCharge(charge: BillCharge = { label: "", amount: 0 }, edit = true) {
    onChargesChange([...charges, charge]);
    if (edit) setEditing({ kind: "charge", index: charges.length });
  }
  function finishEditing() {
    // A line left nameless still needs something to be called on the bill.
    if (editing?.kind === "item" && items[editing.index] && !items[editing.index].name.trim()) {
      setItem(editing.index, { ...items[editing.index], name: `Item ${editing.index + 1}` });
    }
    if (editing?.kind === "charge" && charges[editing.index] && !charges[editing.index].label.trim()) {
      onChargesChange(
        charges.map((c, i) =>
          i === editing.index ? { ...c, label: c.amount < 0 ? "Discount" : "Charge" } : c
        )
      );
    }
    setEditing(null);
  }
  // Inside the sheet's form: Enter finishes the row instead of saving.
  const enterFinishes = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finishEditing();
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Who owes what, live. */}
      <ul aria-label="What each person owes" className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
        {shares.map((s) => {
          const p = people.find((x) => x.memberId === s.memberId)!;
          const extra =
            Math.abs(s.charges) < 0.005
              ? ""
              : s.charges > 0
                ? `incl. ${money(s.charges, currency)} charges`
                : `after ${money(-s.charges, currency)} off`;
          return (
            <li key={s.memberId} className="glass min-w-0 rounded-2xl px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <Avatar name={p.name} id={p.memberId} guest={p.guest} size="xs" decorative />
                <span className="truncate text-xs font-medium text-zinc-300">{nameOf(p)}</span>
              </div>
              <div className="mt-1 text-base font-semibold tabular-nums text-zinc-50">
                {money(s.total, currency)}
              </div>
              {extra && <div className="truncate text-[11px] tabular-nums text-zinc-400">{extra}</div>}
            </li>
          );
        })}
      </ul>

      <p
        aria-live="polite"
        className={cn(
          "flex items-start gap-1.5 text-xs font-medium",
          blocker ? "text-amber-300" : "text-zinc-300"
        )}
      >
        {blocker ? (
          <CircleAlert aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
        ) : (
          <CircleCheck aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0 text-[#5cf2b5]" />
        )}
        <span>{blocker ?? "Everything is assigned"}</span>
      </p>

      {/* Items */}
      <div className="flex items-center justify-between">
        <h3 className={label}>Items · {items.length}</h3>
        <button type="button" onClick={addItem} className={linkButton}>
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
          Add item
        </button>
      </div>
      {items.length === 0 && (
        <p className="text-sm text-zinc-400">No items yet. Add what was on the bill, or scan it.</p>
      )}
      {items.map((it, i) => {
        const unassigned = open.has(i);
        const everyone = ids.length > 0 && ids.every((id) => it.assignedTo?.includes(id));
        const isEditing = editing?.kind === "item" && editing.index === i;
        const qty = it.quantity || 1;
        const itemName = it.name || "this item";
        return (
          <div
            key={`item-${i}`}
            className={cn(
              "splitzy-fade-in rounded-2xl border p-3",
              unassigned ? "!border-amber-400/50 bg-amber-500/[0.08]" : "!border-white/10 bg-white/[0.03]"
            )}
          >
            <div className="flex items-center gap-2">
              {isEditing ? (
                <ItemFields
                  item={it}
                  currency={currency}
                  onChange={(next) => setItem(i, next)}
                  onKeyDown={enterFinishes}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing({ kind: "item", index: i })}
                  className="min-w-0 flex-1 rounded-lg text-left"
                  aria-label={`Edit ${it.name || "item"}`}
                >
                  <span className="block truncate text-sm font-medium text-zinc-100">{it.name || "New item"}</span>
                  {qty !== 1 && (
                    <span className="block text-xs tabular-nums text-zinc-400">
                      {qty} × {money(it.price, currency)}
                    </span>
                  )}
                </button>
              )}
              <span className="shrink-0 text-sm font-semibold tabular-nums text-zinc-100">
                {money(lineTotal(it), currency)}
              </span>
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => setEditing({ kind: "item", index: i })}
                  aria-label={`Edit ${it.name || "item"}`}
                  className="-mr-1.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
                >
                  <Pencil aria-hidden="true" className="h-4 w-4" />
                </button>
              )}
            </div>
            {isEditing && (
              <EditorActions
                removeLabel="Remove item"
                onRemove={() => {
                  onItemsChange(items.filter((_, j) => j !== i));
                  setEditing(null);
                }}
                onDone={finishEditing}
              />
            )}

            <div role="group" aria-label={`Who had ${itemName}`} className="mt-2.5 flex flex-wrap items-start gap-1">
              <button
                type="button"
                aria-pressed={everyone}
                onClick={() => toggleEveryone(i)}
                className={cn(
                  "flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-2xl border text-[10px] font-semibold transition-colors motion-reduce:transition-none",
                  everyone
                    ? "glass-active !border-transparent text-white"
                    : "!border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]"
                )}
              >
                <Users aria-hidden="true" className="h-4 w-4" />
                Everyone
              </button>
              {people.map((p) => {
                const on = it.assignedTo?.includes(p.memberId) ?? false;
                return (
                  <button
                    key={p.memberId}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${nameOf(p)} had ${itemName}`}
                    onClick={() => toggle(i, p.memberId)}
                    className="flex min-h-[56px] w-12 flex-col items-center justify-center gap-0.5 rounded-xl transition-transform active:scale-95 motion-reduce:transition-none"
                  >
                    <span
                      className={cn(
                        "relative rounded-full p-px ring-2",
                        on ? "ring-brand-400" : "ring-transparent"
                      )}
                    >
                      <Avatar
                        name={p.name}
                        id={p.memberId}
                        guest={p.guest}
                        size="sm"
                        decorative
                        className={cn(!on && "opacity-40 grayscale")}
                      />
                      {on && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-brand-500 text-white ring-2 ring-[#0a0b16]"
                        >
                          <Check className="h-2 w-2" strokeWidth={4} />
                        </span>
                      )}
                    </span>
                    <span
                      className={cn(
                        "max-w-full truncate text-[10px]",
                        on ? "font-semibold text-zinc-100" : "text-zinc-400"
                      )}
                    >
                      {firstName(p)}
                    </span>
                  </button>
                );
              })}
            </div>
            {unassigned && (
              <p className="mt-1.5 text-xs font-medium text-amber-300">Tap who had this, or Everyone</p>
            )}
          </div>
        );
      })}

      {/* Charges */}
      <div className="mt-1 flex items-center justify-between">
        <div>
          <h3 className={label}>Tax, service &amp; tip</h3>
          <p className="mt-0.5 text-xs text-zinc-400">Shared by what each person had</p>
        </div>
        <button type="button" onClick={() => addCharge()} className={linkButton}>
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
          Add charge
        </button>
      </div>
      {charges.map((c, i) => {
        const isEditing = editing?.kind === "charge" && editing.index === i;
        return (
          <div key={`charge-${i}`} className="rounded-2xl border !border-white/10 bg-white/[0.03] px-3 py-2">
            {isEditing ? (
              <>
                <ChargeFields
                  charge={c}
                  onChange={(next) => onChargesChange(charges.map((x, j) => (j === i ? next : x)))}
                  onKeyDown={enterFinishes}
                />
                <EditorActions
                  removeLabel="Remove charge"
                  onRemove={() => {
                    onChargesChange(charges.filter((_, j) => j !== i));
                    setEditing(null);
                  }}
                  onDone={finishEditing}
                />
              </>
            ) : (
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-200">
                  {c.label || (c.amount < 0 ? "Discount" : "New charge")}
                </span>
                <span
                  className={cn(
                    "shrink-0 text-sm font-semibold tabular-nums",
                    c.amount < 0 ? "text-[#5cf2b5]" : "text-zinc-100"
                  )}
                >
                  {c.amount < 0 ? "−" : ""}
                  {money(Math.abs(c.amount), currency)}
                </span>
                <button
                  type="button"
                  onClick={() => setEditing({ kind: "charge", index: i })}
                  aria-label={`Edit ${c.label || "charge"}`}
                  className="-mr-1.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
                >
                  <Pencil aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        );
      })}
      {charges.length === 0 && Math.abs(gap) < 0.005 && (
        <p className="text-sm text-zinc-400">None on this bill.</p>
      )}

      {/* What the listed bill leaves out. */}
      {Math.abs(gap) >= 0.005 &&
        (charges.length > 0 && Math.abs(gap) > ITEM_SPLIT_TOLERANCE + 1e-9 ? (
          <Note tone="warn">
            <p className="text-sm text-zinc-100">
              Items and charges come to {formatMoney(amt - gap, currency)}, but the amount is{" "}
              {formatMoney(amt, currency)}. Fix a price, or:
            </p>
            <div className="flex flex-wrap gap-2">
              {amt - gap > 0 && (
                <button
                  type="button"
                  onClick={() => onUseAmount(Math.round((amt - gap) * 100) / 100)}
                  className={smallButton}
                >
                  Use {money(amt - gap, currency)} as the amount
                </button>
              )}
              <button
                type="button"
                onClick={() => addCharge({ label: gap > 0 ? "Other charges" : "Discount", amount: gap }, false)}
                className={smallButton}
              >
                {gap > 0 ? `Add ${money(gap, currency)} as a charge` : `Add ${money(-gap, currency)} off`}
              </button>
            </div>
          </Note>
        ) : charges.length > 0 ? (
          <p className="text-xs text-zinc-400">
            Rounding {gap > 0 ? "" : "−"}
            {money(Math.abs(gap), currency)} — shared the same way.
          </p>
        ) : (
          <Note>
            <p className="text-sm text-zinc-300">
              {gap > 0
                ? `${money(gap, currency)} of the bill isn't listed (tax, tip…). It's shared by what each person had.`
                : `The items come to ${money(amt - gap, currency)}, more than the amount. Everyone's share is scaled down to ${money(amt, currency)}.`}
            </p>
            <div>
              <button
                type="button"
                onClick={() =>
                  addCharge({ label: gap > 0 ? "Tax & charges" : "Discount", amount: gap }, false)
                }
                className={smallButton}
              >
                {gap > 0 ? "List it as a charge" : "List the difference as a discount"}
              </button>
            </div>
          </Note>
        ))}
    </div>
  );
}

/** After a scan in a group: offer the item split, never force it. */
export function ItemSplitOffer({
  count,
  onAccept,
  onDismiss,
}: {
  count: number;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="splitzy-fade-in rounded-2xl border !border-brand-400/30 bg-brand-500/[0.08] p-3.5">
      <div className="flex gap-2.5">
        <ReceiptText aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-brand-300" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-zinc-50">Split this bill by item?</p>
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
            {count} items on the receipt. Tap who had what — tax and service follow what each person
            had.
          </p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onAccept}
          className="min-h-[44px] flex-1 rounded-xl bg-gradient-to-r from-brand-600 to-brand-500 px-4 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] transition-transform active:scale-[0.98] motion-reduce:transition-none"
        >
          Split by item
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-[44px] rounded-xl border !border-white/10 px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
        >
          Not now
        </button>
      </div>
    </div>
  );
}

// ── Pieces ───────────────────────────────────────────

function ItemFields({
  item,
  currency,
  onChange,
  onKeyDown,
}: {
  item: ExpenseItem;
  currency: string;
  onChange: (next: ExpenseItem) => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  // Text, not numbers: a half-typed "12." must survive a re-render.
  const [qty, setQty] = useState(String(item.quantity || 1));
  const [price, setPrice] = useState(item.price ? String(item.price) : "");
  return (
    <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_64px_92px] gap-2">
      <input
        value={item.name}
        onChange={(e) => onChange({ ...item, name: e.target.value.slice(0, 200) })}
        onKeyDown={onKeyDown}
        autoFocus={!item.name}
        placeholder="e.g. Paneer tikka"
        aria-label="Item name"
        enterKeyHint="done"
        className={field}
      />
      <input
        value={qty}
        onChange={(e) => {
          const v = sanitizeAmount(e.target.value);
          setQty(v);
          const n = typed(v);
          if (n > 0 && n <= 10_000) onChange({ ...item, quantity: n });
        }}
        onKeyDown={onKeyDown}
        inputMode="decimal"
        placeholder="1"
        aria-label="Quantity"
        enterKeyHint="done"
        className={cn(field, "text-right tabular-nums")}
      />
      <input
        value={price}
        onChange={(e) => {
          const v = sanitizeAmount(e.target.value);
          setPrice(v);
          onChange({ ...item, price: Math.min(typed(v), 10_000_000) });
        }}
        onKeyDown={onKeyDown}
        inputMode="decimal"
        placeholder="Each"
        aria-label={`Price of one, in ${currency}`}
        enterKeyHint="done"
        className={cn(field, "text-right tabular-nums")}
      />
    </div>
  );
}

function ChargeFields({
  charge,
  onChange,
  onKeyDown,
}: {
  charge: BillCharge;
  onChange: (next: BillCharge) => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const [off, setOff] = useState(charge.amount < 0);
  const [value, setValue] = useState(charge.amount ? String(Math.abs(charge.amount)) : "");
  const sign = (isOff: boolean, n: number) => (isOff ? -Math.abs(n) : Math.abs(n));
  return (
    <div className="flex flex-col gap-2 py-1">
      <div role="radiogroup" aria-label="Kind" className="grid grid-cols-2 gap-1 rounded-xl border !border-white/10 bg-white/[0.04] p-1">
        {(
          [
            [false, "Adds to the bill"],
            [true, "Discount"],
          ] as const
        ).map(([isOff, text]) => (
          <button
            key={text}
            type="button"
            role="radio"
            aria-checked={off === isOff}
            onClick={() => {
              setOff(isOff);
              onChange({ ...charge, amount: sign(isOff, charge.amount) });
            }}
            className={cn(
              "min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-colors motion-reduce:transition-none",
              off === isOff ? "glass-active text-white" : "text-zinc-400 hover:text-zinc-100"
            )}
          >
            {text}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
        <input
          value={charge.label}
          onChange={(e) => onChange({ ...charge, label: e.target.value.slice(0, 80) })}
          onKeyDown={onKeyDown}
          autoFocus={!charge.label}
          placeholder={off ? "e.g. Coupon" : "e.g. GST, Tip"}
          aria-label="Charge name"
          enterKeyHint="done"
          className={field}
        />
        <input
          value={value}
          onChange={(e) => {
            const v = sanitizeAmount(e.target.value);
            setValue(v);
            onChange({ ...charge, amount: sign(off, Math.min(typed(v), 10_000_000)) });
          }}
          onKeyDown={onKeyDown}
          inputMode="decimal"
          placeholder="0"
          aria-label={off ? "Discount amount" : "Charge amount"}
          enterKeyHint="done"
          className={cn(field, "text-right tabular-nums")}
        />
      </div>
    </div>
  );
}

function EditorActions({
  removeLabel,
  onRemove,
  onDone,
}: {
  removeLabel: string;
  onRemove: () => void;
  onDone: () => void;
}) {
  return (
    <div className="mt-2 flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-[#ff6b8a] transition-colors hover:bg-[#ff6b8a]/10"
      >
        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
        Remove
      </button>
      <button
        type="button"
        onClick={onDone}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-500/15 px-4 text-xs font-semibold text-brand-200 ring-1 ring-brand-400/30 transition-colors hover:bg-brand-500/25"
      >
        <Check aria-hidden="true" className="h-3.5 w-3.5" />
        Done
      </button>
    </div>
  );
}

function Note({ tone, children }: { tone?: "warn"; children: ReactNode }) {
  return (
    <div
      role={tone === "warn" ? "alert" : undefined}
      className={cn(
        "flex flex-col gap-2.5 rounded-2xl border p-3",
        tone === "warn" ? "!border-amber-400/40 bg-amber-500/[0.08]" : "!border-white/10 bg-white/[0.04]"
      )}
    >
      {children}
    </div>
  );
}
