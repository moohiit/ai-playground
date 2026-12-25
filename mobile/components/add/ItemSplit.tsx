import { useMemo, useState, type ReactNode } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
import { Avatar } from "../Avatar";
import { Glass } from "../glass";
import { Tap } from "../Tap";
import { haptic } from "../../lib/haptics";
import { useTheme, type Theme } from "../../lib/theme";
import { formatMoney, parseAmount } from "../../lib/currency";
import {
  ITEM_SPLIT_TOLERANCE,
  chargesTotal,
  itemChargesGap,
  itemSplitBreakdown,
  itemsTotal,
  lineTotal,
  unassignedItems,
} from "../../lib/splits";
import type { BillCharge, ExpenseItem } from "../../lib/types";
import {
  Check,
  CircleAlert,
  CircleCheck,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  Users,
  type LucideIcon,
} from "../../lib/icons";

/** Someone the bill is split with. */
export type SplitPerson = { memberId: string; name: string; guest?: boolean };

/** Money without ".00" — receipts are mostly whole rupees. */
const money = (n: number, currency: string) => formatMoney(n, currency).replace(/\.00$/, "");

/** Whatever the person typed, as a number ("" and junk are NaN). */
const typed = (s: string) => parseAmount(s.replace(/[^\d.,]/g, ""));

/**
 * Why the item split can't be saved yet, said for the person — or null.
 *
 * Unassigned items are this form's rule (the server still shares them with
 * everyone, as apps up to 1.17 expect); charges that don't add up with the
 * items are the server's rule too, checked here first so the message comes
 * before the round trip.
 */
export function itemSplitBlocker(
  amount: number,
  items: ExpenseItem[],
  charges: BillCharge[],
  memberIds: string[],
  currency: string
): string | null {
  if (items.length === 0 && charges.length === 0) {
    return "Add the items from the bill, or scan it";
  }
  const open = unassignedItems(items, memberIds);
  if (open.length === 1) {
    return `Nobody has "${items[open[0]].name || "an item"}" yet — tap who had it`;
  }
  if (open.length > 1) return `${open.length} items aren't assigned yet — tap who had each`;
  if (charges.length > 0 && amount > 0) {
    const gap = itemChargesGap(amount, items, charges);
    if (Math.abs(gap) > ITEM_SPLIT_TOLERANCE + 1e-9) {
      return `Items and charges come to ${formatMoney(amount - gap, currency)}, but the amount is ${formatMoney(amount, currency)}`;
    }
  }
  return null;
}

/**
 * The lines and charges as they should be saved: a nameless line gets a
 * name, a nameless charge a label (the database requires both), and empty
 * rows left behind by "Add" are dropped.
 */
export function cleanItemSplit(
  items: ExpenseItem[],
  charges: BillCharge[]
): { items: ExpenseItem[]; charges: BillCharge[] } {
  return {
    items: items
      .filter((it) => it.name.trim() || it.price !== 0)
      .map((it, i) => ({ ...it, name: it.name.trim() || `Item ${i + 1}` })),
    charges: charges
      .filter((c) => c.amount !== 0)
      .map((c) => ({ ...c, label: c.label.trim() || (c.amount < 0 ? "Discount" : "Charge") })),
  };
}

/**
 * The "By item" split: who had which item, live totals per person, and the
 * bill's charges shared by what each person had. Every number comes from
 * lib/splits.ts — the same maths the server saves with.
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
  onFieldFocus,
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
  /** A text field here took focus (the form folds its number pad). */
  onFieldFocus?: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [editing, setEditing] = useState<{ kind: "item" | "charge"; index: number } | null>(null);

  const ids = useMemo(() => people.map((p) => p.memberId), [people]);
  const listed = itemsTotal(items) + chargesTotal(charges);
  const amt = Number.isFinite(amount) && amount > 0 ? amount : 0;
  // Before an amount is typed, show what the listed bill comes to.
  const basis = amt > 0 ? amt : Math.max(0, Math.round(listed * 100) / 100);
  const shares = useMemo(
    () => itemSplitBreakdown(basis, items, people),
    [basis, items, people]
  );
  const open = useMemo(() => new Set(unassignedItems(items, ids)), [items, ids]);
  const gap = amt > 0 ? itemChargesGap(amt, items, charges) : 0;
  const blocker = itemSplitBlocker(amt, items, charges, ids, currency);
  const nameOf = (p: SplitPerson) => (p.memberId === meId ? "You" : p.name);
  const firstName = (p: SplitPerson) => (p.memberId === meId ? "You" : p.name.split(" ")[0]);

  function setItem(index: number, next: ExpenseItem) {
    onItemsChange(items.map((it, i) => (i === index ? next : it)));
  }
  function toggle(index: number, memberId: string) {
    haptic.select();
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
    haptic.select();
    const it = items[index];
    const all = ids.every((id) => it.assignedTo?.includes(id));
    setItem(index, { ...it, assignedTo: all ? [] : [...ids] });
  }
  function addItem() {
    haptic.press();
    onItemsChange([...items, { name: "", quantity: 1, price: 0, assignedTo: [] }]);
    setEditing({ kind: "item", index: items.length });
  }
  function removeItem(index: number) {
    haptic.warning();
    onItemsChange(items.filter((_, i) => i !== index));
    setEditing(null);
  }
  function addCharge(charge: BillCharge = { label: "", amount: 0 }, edit = true) {
    haptic.press();
    onChargesChange([...charges, charge]);
    if (edit) setEditing({ kind: "charge", index: charges.length });
  }
  function removeCharge(index: number) {
    haptic.warning();
    onChargesChange(charges.filter((_, i) => i !== index));
    setEditing(null);
  }
  function finishEditing() {
    haptic.select();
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

  return (
    <View style={{ gap: 14 }}>
      {/* Who owes what, live. */}
      <View
        style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
        accessibilityLabel="What each person owes"
      >
        {shares.map((s) => {
          const p = people.find((x) => x.memberId === s.memberId)!;
          const extra =
            Math.abs(s.charges) < 0.005
              ? ""
              : s.charges > 0
                ? `incl. ${money(s.charges, currency)} charges`
                : `after ${money(-s.charges, currency)} off`;
          return (
            <View
              key={s.memberId}
              accessible
              accessibilityLabel={`${nameOf(p)}, ${formatMoney(s.total, currency)}${
                extra ? `, ${extra}` : ""
              }`}
              style={[
                styles.person,
                { backgroundColor: t.glass.fill, borderColor: t.glass.stroke, borderTopColor: t.glass.rim },
              ]}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Avatar name={p.name} seed={p.memberId} size="xs" guest={p.guest} decorative />
                <Text numberOfLines={1} style={{ flexShrink: 1, color: t.ink.secondary, fontSize: 12, fontWeight: "600" }}>
                  {nameOf(p)}
                </Text>
              </View>
              <Text style={{ color: t.ink.primary, fontSize: 17, fontWeight: "800", fontVariant: ["tabular-nums"] }}>
                {money(s.total, currency)}
              </Text>
              {extra ? (
                <Text numberOfLines={1} style={{ color: t.ink.muted, fontSize: 11, fontVariant: ["tabular-nums"] }}>
                  {extra}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>

      <View
        accessibilityLiveRegion="polite"
        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
      >
        {blocker ? (
          <CircleAlert size={15} color={t.accent.amber} strokeWidth={2.25} />
        ) : (
          <CircleCheck size={15} color={t.accent.mint} strokeWidth={2.25} />
        )}
        <Text style={{ flex: 1, color: blocker ? t.accent.amber : t.ink.secondary, fontSize: 12, fontWeight: "600" }}>
          {blocker ?? "Everything is assigned"}
        </Text>
      </View>

      {/* Items */}
      <SectionHead t={t} title={`Items · ${items.length}`} action="Add item" onAction={addItem} />
      {items.length === 0 && (
        <Text style={{ color: t.ink.muted, fontSize: 13 }}>
          No items yet. Add what was on the bill, or scan it.
        </Text>
      )}
      {items.map((it, i) => {
        const unassigned = open.has(i);
        const everyone = ids.length > 0 && ids.every((id) => it.assignedTo?.includes(id));
        const isEditing = editing?.kind === "item" && editing.index === i;
        const qty = it.quantity || 1;
        return (
          <Animated.View
            key={`item-${i}`}
            entering={reduce ? undefined : FadeInDown.duration(180)}
            style={[
              styles.card,
              {
                backgroundColor: unassigned ? `${t.accent.amber}14` : t.glass.fill,
                borderColor: unassigned ? `${t.accent.amber}99` : t.glass.stroke,
                borderTopColor: unassigned ? `${t.accent.amber}cc` : t.glass.rim,
              },
            ]}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={2} style={{ color: t.ink.primary, fontSize: 15, fontWeight: "600" }}>
                  {it.name || "New item"}
                </Text>
                {qty !== 1 && (
                  <Text style={{ color: t.ink.muted, fontSize: 12, fontVariant: ["tabular-nums"] }}>
                    {qty} × {money(it.price, currency)}
                  </Text>
                )}
              </View>
              <Text style={{ color: t.ink.primary, fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
                {money(lineTotal(it), currency)}
              </Text>
              <IconButton
                t={t}
                icon={isEditing ? Check : Pencil}
                label={isEditing ? `Done editing ${it.name || "item"}` : `Edit ${it.name || "item"}`}
                onPress={() => (isEditing ? finishEditing() : setEditing({ kind: "item", index: i }))}
              />
            </View>

            {isEditing && (
              <ItemFields
                t={t}
                item={it}
                currency={currency}
                onChange={(next) => setItem(i, next)}
                onRemove={() => removeItem(i)}
                onDone={finishEditing}
                onFocus={onFieldFocus}
              />
            )}

            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 4 }}>
              <Tap
                onPress={() => toggleEveryone(i)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: everyone }}
                accessibilityLabel={`Everyone had ${it.name || "this item"}`}
                style={({ pressed }) => [
                  styles.everyone,
                  {
                    backgroundColor: everyone ? `${t.accent.violet}2e` : t.glass.fill,
                    borderColor: everyone ? `${t.accent.violet}aa` : t.glass.stroke,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Users size={16} color={everyone ? t.accent.violet : t.ink.secondary} strokeWidth={2.25} />
                <Text style={{ color: everyone ? t.ink.primary : t.ink.secondary, fontSize: 10, fontWeight: "700" }}>
                  Everyone
                </Text>
              </Tap>
              {people.map((p) => {
                const on = it.assignedTo?.includes(p.memberId) ?? false;
                return (
                  <Tap
                    key={p.memberId}
                    onPress={() => toggle(i, p.memberId)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${nameOf(p)} had ${it.name || "this item"}`}
                    style={({ pressed }) => [styles.member, { opacity: pressed ? 0.7 : 1 }]}
                  >
                    <View
                      style={{
                        borderRadius: 999,
                        borderWidth: 2,
                        padding: 1,
                        borderColor: on ? t.accent.violet : "transparent",
                      }}
                    >
                      <View style={{ opacity: on ? 1 : 0.38 }}>
                        <Avatar name={p.name} seed={p.memberId} size={30} guest={p.guest} decorative />
                      </View>
                      {on && (
                        <View style={[styles.tick, { backgroundColor: t.accent.violet, borderColor: t.bg }]}>
                          <Check size={9} color={t.ink.onAccent} strokeWidth={4} />
                        </View>
                      )}
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{ maxWidth: 52, color: on ? t.ink.primary : t.ink.muted, fontSize: 10, fontWeight: on ? "700" : "500" }}
                    >
                      {firstName(p)}
                    </Text>
                  </Tap>
                );
              })}
            </View>
            {unassigned && (
              <Text style={{ color: t.accent.amber, fontSize: 12, fontWeight: "600" }}>
                Tap who had this, or Everyone
              </Text>
            )}
          </Animated.View>
        );
      })}

      {/* Charges */}
      <SectionHead
        t={t}
        title="Tax, service & tip"
        action="Add charge"
        onAction={() => addCharge()}
      />
      <Text style={{ color: t.ink.muted, fontSize: 12, marginTop: -8 }}>
        Shared by what each person had
      </Text>
      {charges.map((c, i) => {
        const isEditing = editing?.kind === "charge" && editing.index === i;
        return (
          <View
            key={`charge-${i}`}
            style={[
              styles.card,
              { paddingVertical: 8, backgroundColor: t.glass.fill, borderColor: t.glass.stroke, borderTopColor: t.glass.rim },
            ]}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text numberOfLines={1} style={{ flex: 1, color: t.ink.primary, fontSize: 14 }}>
                {c.label || (c.amount < 0 ? "Discount" : "New charge")}
              </Text>
              <Text
                style={{
                  color: c.amount < 0 ? t.money.owed : t.ink.primary,
                  fontSize: 14,
                  fontWeight: "700",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {c.amount < 0 ? "−" : ""}
                {money(Math.abs(c.amount), currency)}
              </Text>
              <IconButton
                t={t}
                icon={isEditing ? Check : Pencil}
                label={isEditing ? `Done editing ${c.label || "charge"}` : `Edit ${c.label || "charge"}`}
                onPress={() => (isEditing ? finishEditing() : setEditing({ kind: "charge", index: i }))}
              />
            </View>
            {isEditing && (
              <ChargeFields
                t={t}
                charge={c}
                onChange={(next) => onChargesChange(charges.map((x, j) => (j === i ? next : x)))}
                onRemove={() => removeCharge(i)}
                onDone={finishEditing}
                onFocus={onFieldFocus}
              />
            )}
          </View>
        );
      })}
      {charges.length === 0 && Math.abs(gap) < 0.005 && (
        <Text style={{ color: t.ink.muted, fontSize: 13 }}>None on this bill.</Text>
      )}

      {/* What the listed bill leaves out. */}
      {Math.abs(gap) >= 0.005 &&
        (charges.length > 0 && Math.abs(gap) > ITEM_SPLIT_TOLERANCE + 1e-9 ? (
          <Note t={t} tone="warn">
            <Text style={{ color: t.ink.primary, fontSize: 13, lineHeight: 18 }}>
              Items and charges come to {formatMoney(amt - gap, currency)}, but the amount is{" "}
              {formatMoney(amt, currency)}. Fix a price, or:
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {amt - gap > 0 && (
                <SmallButton
                  t={t}
                  label={`Use ${money(amt - gap, currency)} as the amount`}
                  onPress={() => onUseAmount(Math.round((amt - gap) * 100) / 100)}
                />
              )}
              <SmallButton
                t={t}
                label={gap > 0 ? `Add ${money(gap, currency)} as a charge` : `Add ${money(-gap, currency)} off`}
                onPress={() =>
                  addCharge({ label: gap > 0 ? "Other charges" : "Discount", amount: gap }, false)
                }
              />
            </View>
          </Note>
        ) : charges.length > 0 ? (
          <Text style={{ color: t.ink.muted, fontSize: 12 }}>
            Rounding {gap > 0 ? "" : "−"}
            {money(Math.abs(gap), currency)} — shared the same way.
          </Text>
        ) : (
          <Note t={t}>
            <Text style={{ color: t.ink.secondary, fontSize: 13, lineHeight: 18 }}>
              {gap > 0
                ? `${money(gap, currency)} of the bill isn't listed (tax, tip…). It's shared by what each person had.`
                : `The items come to ${money(amt - gap, currency)}, more than the amount. Everyone's share is scaled down to ${money(amt, currency)}.`}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <SmallButton
                t={t}
                label={gap > 0 ? "List it as a charge" : "List the difference as a discount"}
                onPress={() =>
                  addCharge({ label: gap > 0 ? "Tax & charges" : "Discount", amount: gap }, false)
                }
              />
            </View>
          </Note>
        ))}
    </View>
  );
}

/**
 * After a scan in a group: offer the item split, never force it.
 */
export function ItemSplitOffer({
  count,
  onAccept,
  onDismiss,
}: {
  count: number;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  return (
    <Animated.View entering={reduce ? undefined : FadeInDown.duration(240)}>
      <Glass
        radius={t.radius.md}
        tint={t.scheme === "light" ? "rgba(109,40,217,0.07)" : "rgba(139,124,255,0.12)"}
        style={{ padding: 14, gap: 12 }}
      >
        <View style={{ flexDirection: "row", gap: 10 }}>
          <ReceiptText size={20} color={t.accent.violet} strokeWidth={2} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text accessibilityRole="header" style={{ color: t.ink.primary, fontSize: 15, fontWeight: "700" }}>
              Split this bill by item?
            </Text>
            <Text style={{ color: t.ink.secondary, fontSize: 13, lineHeight: 18 }}>
              {count} items on the receipt. Tap who had what — tax and service follow what each
              person had.
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Tap
            onPress={() => {
              haptic.press();
              onAccept();
            }}
            accessibilityRole="button"
            accessibilityLabel="Split by item"
            style={({ pressed }) => [
              styles.offerButton,
              { flex: 1, backgroundColor: t.accent.violet, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text style={{ color: t.ink.onAccent, fontSize: 14, fontWeight: "700" }}>Split by item</Text>
          </Tap>
          <Tap
            onPress={() => {
              haptic.select();
              onDismiss();
            }}
            accessibilityRole="button"
            accessibilityLabel="Not now"
            style={({ pressed }) => [
              styles.offerButton,
              { paddingHorizontal: 16, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: t.glass.stroke, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={{ color: t.ink.secondary, fontSize: 14, fontWeight: "600" }}>Not now</Text>
          </Tap>
        </View>
      </Glass>
    </Animated.View>
  );
}

// ── Pieces ───────────────────────────────────────────

function ItemFields({
  t,
  item,
  currency,
  onChange,
  onRemove,
  onDone,
  onFocus,
}: {
  t: Theme;
  item: ExpenseItem;
  currency: string;
  onChange: (next: ExpenseItem) => void;
  onRemove: () => void;
  onDone: () => void;
  onFocus?: () => void;
}) {
  // Text, not numbers: a half-typed "12." must survive a re-render.
  const [qty, setQty] = useState(String(item.quantity || 1));
  const [price, setPrice] = useState(item.price ? String(item.price) : "");
  return (
    <View style={{ gap: 8 }}>
      <Field
        t={t}
        value={item.name}
        onChangeText={(name) => onChange({ ...item, name: name.slice(0, 200) })}
        onFocus={onFocus}
        autoFocus={!item.name}
        placeholder="What was it? e.g. Paneer tikka"
        accessibilityLabel="Item name"
        returnKeyType="next"
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Field
          t={t}
          value={qty}
          onChangeText={(v) => {
            setQty(v);
            const n = typed(v);
            if (Number.isFinite(n) && n > 0 && n <= 10_000) onChange({ ...item, quantity: n });
          }}
          onFocus={onFocus}
          keyboardType="decimal-pad"
          placeholder="1"
          accessibilityLabel="Quantity"
          prefix="Qty"
          style={{ width: 96 }}
        />
        <Field
          t={t}
          value={price}
          onChangeText={(v) => {
            setPrice(v);
            const n = typed(v);
            onChange({ ...item, price: Number.isFinite(n) ? Math.min(n, 10_000_000) : 0 });
          }}
          onFocus={onFocus}
          keyboardType="decimal-pad"
          placeholder="0"
          accessibilityLabel={`Price of one, in ${currency}`}
          prefix="Each"
          style={{ flex: 1 }}
        />
      </View>
      <EditorActions t={t} removeLabel="Remove item" onRemove={onRemove} onDone={onDone} />
    </View>
  );
}

function ChargeFields({
  t,
  charge,
  onChange,
  onRemove,
  onDone,
  onFocus,
}: {
  t: Theme;
  charge: BillCharge;
  onChange: (next: BillCharge) => void;
  onRemove: () => void;
  onDone: () => void;
  onFocus?: () => void;
}) {
  const [off, setOff] = useState(charge.amount < 0);
  const [value, setValue] = useState(charge.amount ? String(Math.abs(charge.amount)) : "");
  const sign = (isOff: boolean, n: number) => (isOff ? -Math.abs(n) : Math.abs(n));
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(
          [
            [false, "Adds to the bill"],
            [true, "Discount"],
          ] as const
        ).map(([isOff, label]) => (
          <Tap
            key={label}
            onPress={() => {
              haptic.select();
              setOff(isOff);
              onChange({ ...charge, amount: sign(isOff, charge.amount) });
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: off === isOff }}
            accessibilityLabel={label}
            style={({ pressed }) => [
              styles.segment,
              {
                backgroundColor: off === isOff ? `${t.accent.violet}2e` : t.glass.fill,
                borderColor: off === isOff ? `${t.accent.violet}aa` : t.glass.stroke,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text style={{ color: off === isOff ? t.ink.primary : t.ink.secondary, fontSize: 13, fontWeight: off === isOff ? "700" : "500" }}>
              {label}
            </Text>
          </Tap>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Field
          t={t}
          value={charge.label}
          onChangeText={(label) => onChange({ ...charge, label: label.slice(0, 80) })}
          onFocus={onFocus}
          autoFocus={!charge.label}
          placeholder={off ? "e.g. Coupon" : "e.g. GST, Tip"}
          accessibilityLabel="Charge name"
          style={{ flex: 1 }}
        />
        <Field
          t={t}
          value={value}
          onChangeText={(v) => {
            setValue(v);
            const n = typed(v);
            onChange({ ...charge, amount: sign(off, Number.isFinite(n) ? Math.min(n, 10_000_000) : 0) });
          }}
          onFocus={onFocus}
          keyboardType="decimal-pad"
          placeholder="0"
          accessibilityLabel={off ? "Discount amount" : "Charge amount"}
          style={{ width: 110 }}
        />
      </View>
      <EditorActions t={t} removeLabel="Remove charge" onRemove={onRemove} onDone={onDone} />
    </View>
  );
}

function EditorActions({
  t,
  removeLabel,
  onRemove,
  onDone,
}: {
  t: Theme;
  removeLabel: string;
  onRemove: () => void;
  onDone: () => void;
}) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
      <Tap
        onPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel={removeLabel}
        style={({ pressed }) => [styles.action, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Trash2 size={15} color={t.accent.rose} strokeWidth={2.25} />
        <Text style={{ color: t.accent.rose, fontSize: 13, fontWeight: "600" }}>Remove</Text>
      </Tap>
      <Tap
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel="Done"
        style={({ pressed }) => [
          styles.action,
          { paddingHorizontal: 16, backgroundColor: `${t.accent.violet}2e`, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Check size={15} color={t.accent.violet} strokeWidth={2.5} />
        <Text style={{ color: t.ink.primary, fontSize: 13, fontWeight: "700" }}>Done</Text>
      </Tap>
    </View>
  );
}

function SectionHead({
  t,
  title,
  action,
  onAction,
}: {
  t: Theme;
  title: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Text
        accessibilityRole="header"
        style={{ color: t.ink.muted, fontSize: 12, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase" }}
      >
        {title}
      </Text>
      <Tap
        onPress={onAction}
        accessibilityRole="button"
        accessibilityLabel={action}
        hitSlop={6}
        style={({ pressed }) => [styles.action, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Plus size={15} color={t.accent.violet} strokeWidth={2.5} />
        <Text style={{ color: t.accent.violet, fontSize: 13, fontWeight: "700" }}>{action}</Text>
      </Tap>
    </View>
  );
}

function IconButton({
  t,
  icon: Icon,
  label,
  onPress,
}: {
  t: Theme;
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}) {
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon size={16} color={t.ink.secondary} strokeWidth={2.25} />
    </Tap>
  );
}

function SmallButton({ t, label, onPress }: { t: Theme; label: string; onPress: () => void }) {
  return (
    <Tap
      onPress={() => {
        haptic.press();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.small,
        { backgroundColor: t.glass.fillStrong, borderColor: t.glass.stroke, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Text style={{ color: t.ink.primary, fontSize: 13, fontWeight: "600" }}>{label}</Text>
    </Tap>
  );
}

function Note({ t, tone, children }: { t: Theme; tone?: "warn"; children: ReactNode }) {
  const color = tone === "warn" ? t.accent.amber : t.accent.violet;
  return (
    <View
      accessibilityRole={tone === "warn" ? "alert" : undefined}
      style={[styles.note, { backgroundColor: `${color}14`, borderColor: `${color}66` }]}
    >
      {children}
    </View>
  );
}

/** A glass text field, optionally with a short label inside it ("Qty"). */
function Field({
  t,
  style,
  prefix,
  ...props
}: Omit<TextInputProps, "style"> & { t: Theme; style?: StyleProp<ViewStyle>; prefix?: string }) {
  return (
    <View
      style={[
        styles.field,
        { backgroundColor: t.glass.fill, borderColor: t.glass.stroke, borderTopColor: t.glass.rim },
        style,
      ]}
    >
      {prefix ? (
        <Text style={{ color: t.ink.muted, fontSize: 12, fontWeight: "600" }}>{prefix}</Text>
      ) : null}
      <TextInput
        selectionColor={t.accent.indigo}
        keyboardAppearance={t.scheme}
        placeholderTextColor={t.ink.placeholder}
        {...props}
        style={{ flex: 1, color: t.ink.primary, fontSize: 16, paddingVertical: 0, minHeight: 24 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  person: {
    minWidth: 104,
    flexGrow: 1,
    flexBasis: 104,
    maxWidth: 180,
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  card: {
    gap: 10,
    padding: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  everyone: {
    width: 56,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  member: {
    width: 52,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  tick: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  iconButton: {
    width: 44,
    height: 44,
    marginRight: -8,
    alignItems: "center",
    justifyContent: "center",
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  small: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  note: {
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  offerButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
});
