import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { showAlert } from "../../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../../lib/auth";
import { formatDay, localISODate } from "../../../lib/dates";
import type { Account, AccountKind } from "../../../lib/types";
import { AppBackground, GradientButton, Input } from "../../../components/ui";
import { formatMoney, parseAmount } from "../../../lib/currency";
import { headlineMoney } from "../../../lib/format";
import { haptic } from "../../../lib/haptics";
import { showActions } from "../../../lib/actions";
import { theme, useTheme } from "../../../lib/theme";
import {
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  CreditCard,
  Landmark,
  Plus,
  Wallet,
  type LucideIcon,
} from "../../../lib/icons";
import { Glass, GlassSegmented } from "../../../components/glass";
import { EmptyState } from "../../../components/EmptyState";
import { SkeletonCard, SkeletonList } from "../../../components/Skeleton";
import { HeaderButton, ScreenHeader, SectionLabel } from "../../../components/screens/ScreenHeader";
import { FIELD_CLASS, SheetField, SheetFrame } from "../../../components/screens/SheetFrame";
import { ChoiceChip } from "../../../components/screens/ChoiceChip";
import { IconTile } from "../../../components/screens/IconTile";

import { Tap } from "../../../components/Tap";
const KINDS: { id: AccountKind; label: string; icon: LucideIcon; tone: string }[] = [
  { id: "bank", label: "Bank", icon: Landmark, tone: "#60a5fa" },
  { id: "cash", label: "Cash", icon: Banknote, tone: "#5cf2b5" },
  { id: "card", label: "Card", icon: CreditCard, tone: "#ff6bd6" },
  { id: "wallet", label: "Wallet", icon: Wallet, tone: "#ffc46b" },
];
const kindMeta = (k: string) => KINDS.find((x) => x.id === k) ?? KINDS[0];

// The transfers endpoint resolves both account names server-side, so this shape
// is richer than the raw record and has no mirror in lib/types.
type Transfer = {
  _id: string;
  fromAccountId: string;
  toAccountId: string;
  fromName: string;
  toName: string;
  amount: number;
  date: string;
  note: string;
};

// An opening balance is the one signed money field in this app — a credit card
// legitimately starts in the red. parseAmount rejects a leading "-" (it guards
// amounts that must be positive), so peel the sign off before handing it over.
function parseSignedAmount(raw: string): number {
  const s = raw.trim();
  const negative = s.startsWith("-");
  const magnitude = parseAmount(negative ? s.slice(1) : s);
  return negative ? -magnitude : magnitude;
}

export default function AccountsScreen() {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const router = useRouter();
  // null until the first answer, so first load shows placeholders.
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [base, setBase] = useState("INR");
  const [refreshing, setRefreshing] = useState(false);
  const [showSheet, setShowSheet] = useState(false);
  // Set while the sheet is editing an existing account rather than adding one.
  const [editing, setEditing] = useState<Account | null>(null);
  const [showTransfer, setShowTransfer] = useState(false);
  // The list route drops archived accounts unless asked for them by name.
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const [accRes, prefRes, transferRes] = await Promise.all([
        authFetch(
          `/api/projects/expense-tracker/accounts${showArchived ? "?archived=true" : ""}`
        ),
        authFetch("/api/projects/expense-tracker/prefs"),
        authFetch("/api/projects/expense-tracker/transfers"),
      ]);
      const accData = await accRes.json().catch(() => ({}));
      const prefData = await prefRes.json().catch(() => ({}));
      const transferData = await transferRes.json().catch(() => ({}));
      setAccounts(accData.accounts ?? []);
      setTransfers(transferData.transfers ?? []);
      if (prefData.prefs?.baseCurrency) setBase(prefData.prefs.baseCurrency);
    } catch {
      // keep last good state
      setAccounts((a) => a ?? []);
    }
  }, [authFetch, showArchived]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const list = accounts ?? [];
  // Archived accounts are ones the user stopped using: they stay out of net
  // worth and out of transfers even while the list is showing them.
  const active = list.filter((a) => !a.archived);
  const netWorth = active.reduce((s, a) => s + a.balance, 0);
  const owing = active.filter((a) => a.balance < 0).reduce((s, a) => s + a.balance, 0);

  function openAdd() {
    setEditing(null);
    setShowSheet(true);
  }

  function openEdit(a: Account) {
    setEditing(a);
    setShowSheet(true);
  }

  function closeSheet() {
    setShowSheet(false);
    setEditing(null);
  }

  function confirmDelete(a: Account) {
    showAlert("Delete account", `Delete "${a.name}"? Its transactions stay but become unassigned.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(`/api/projects/expense-tracker/accounts/${a._id}`, { method: "DELETE" });
            if (!res.ok) throw new Error();
            load();
          } catch {
            showAlert("Error", "Couldn't delete the account.");
          }
        },
      },
    ]);
  }

  function confirmDeleteTransfer(t: Transfer) {
    showAlert(
      "Delete transfer",
      `Undo ${formatMoney(t.amount, base)} from ${t.fromName} to ${t.toName}? Both balances go back to what they were.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await authFetch(`/api/projects/expense-tracker/transfers/${t._id}`, { method: "DELETE" });
              if (!res.ok) throw new Error();
              load();
            } catch {
              showAlert("Error", "Couldn't delete the transfer.");
            }
          },
        },
      ]
    );
  }

  function accountMenu(a: Account) {
    showActions(a.name, [
      { label: "Edit or archive", onPress: () => openEdit(a) },
      { label: "Delete account", destructive: true, onPress: () => confirmDelete(a) },
    ]);
  }

  const canTransfer = active.length >= 2;

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Accounts"
        subtitle="Where your money lives"
        onBack={() => router.back()}
        right={
          <>
            <HeaderButton
              label="Move"
              icon={ArrowLeftRight}
              disabled={!canTransfer}
              onPress={() => setShowTransfer(true)}
              accessibilityLabel={canTransfer ? "Transfer between accounts" : "Transfer needs two active accounts"}
            />
            <HeaderButton label="Add" icon={Plus} prominent onPress={openAdd} accessibilityLabel="Add account" />
          </>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 132, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.indigo} />}
      >
        {accounts === null ? (
          <>
            <SkeletonCard lines={1} />
            <SkeletonList rows={3} />
          </>
        ) : (
          <>
            <Glass
              radius={theme.radius.xl}
              tint={netWorth < 0 ? "rgba(255,107,138,0.08)" : "rgba(92,242,181,0.08)"}
              style={{ padding: 20 }}
            >
              <View accessible accessibilityLabel={`Net worth ${formatMoney(netWorth, base)} across ${active.length} active ${active.length === 1 ? "account" : "accounts"}`}>
                <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
                  Net worth
                </Text>
                <Text
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  style={{ color: netWorth < 0 ? theme.money.owe : theme.ink.primary, fontSize: 36, fontWeight: "800", letterSpacing: -0.8, marginTop: 4 }}
                >
                  {headlineMoney(netWorth, base)}
                </Text>
                <Text style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 2 }}>
                  {active.length === 0
                    ? "Add an account to see your total"
                    : `across ${active.length} active ${active.length === 1 ? "account" : "accounts"}`}
                  {owing < 0 ? ` · ${headlineMoney(Math.abs(owing), base)} owed on cards` : ""}
                </Text>
              </View>
            </Glass>

            <SectionLabel
              action={{
                label: showArchived ? "Hide archived" : "Show archived",
                onPress: () => setShowArchived((v) => !v),
              }}
            >
              {showArchived ? "All accounts" : "Active accounts"}
            </SectionLabel>

            {list.length === 0 ? (
              <EmptyState
                compact
                icon={Landmark}
                title="No accounts yet"
                text="Add your bank, cash, cards or UPI wallet to see balances and net worth in one place."
                action={{ label: "Add an account", onPress: openAdd }}
                tone={theme.money.owed}
              />
            ) : (
              <Glass radius={theme.radius.lg}>
                {list.map((a, i) => {
                  const meta = kindMeta(a.kind);
                  return (
                    <Tap
                      key={a._id}
                      accessibilityRole="button"
                      accessibilityLabel={`${a.name}, ${meta.label}${a.archived ? ", archived" : ""}, balance ${formatMoney(a.balance, base)}`}
                      accessibilityHint="Opens the account editor"
                      onPress={() => openEdit(a)}
                      onLongPress={() => accountMenu(a)}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        padding: 14,
                        minHeight: 68,
                        opacity: a.archived ? 0.6 : 1,
                        backgroundColor: pressed ? "rgba(255,255,255,0.06)" : "transparent",
                        borderTopWidth: i > 0 ? StyleSheet.hairlineWidth : 0,
                        borderTopColor: theme.glass.stroke,
                      })}
                    >
                      <IconTile color={meta.tone} icon={meta.icon} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
                            {a.name}
                          </Text>
                          {a.archived && (
                            <Text style={{ color: theme.ink.muted, fontSize: 10, fontWeight: "700", textTransform: "uppercase" }}>
                              · archived
                            </Text>
                          )}
                        </View>
                        <Text style={{ color: theme.ink.muted, fontSize: 12, marginTop: 1 }}>
                          {meta.label} · opened with {formatMoney(a.openingBalance, base)}
                        </Text>
                      </View>
                      <Text style={{ color: a.balance < 0 ? theme.money.owe : theme.ink.primary, fontSize: 16, fontWeight: "700" }}>
                        {formatMoney(a.balance, base)}
                      </Text>
                    </Tap>
                  );
                })}
              </Glass>
            )}
            {list.length > 0 && (
              <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingHorizontal: 4 }}>
                Tap an account to edit or archive it · long-press for more
              </Text>
            )}

            <View style={{ marginTop: 8 }}>
              <SectionLabel>Transfer history</SectionLabel>
            </View>
            {transfers.length === 0 ? (
              <EmptyState
                compact
                icon={ArrowLeftRight}
                title="No transfers yet"
                text={
                  canTransfer
                    ? "Moved cash to your wallet or paid a card bill? Record it so both balances stay right."
                    : "Once you have two accounts, you can move money between them here."
                }
                action={canTransfer ? { label: "Make a transfer", onPress: () => setShowTransfer(true) } : undefined}
                tone={theme.accent.cyan}
              />
            ) : (
              <Glass radius={theme.radius.lg}>
                {transfers.map((t, i) => (
                  <Tap
                    key={t._id}
                    accessibilityRole="button"
                    accessibilityLabel={`${formatMoney(t.amount, base)} from ${t.fromName} to ${t.toName}, ${formatDay(t.date)}${t.note ? `, ${t.note}` : ""}`}
                    accessibilityHint="Opens options to undo this transfer"
                    onPress={() => showActions(`${t.fromName} to ${t.toName}`, [
                      { label: "Undo transfer", destructive: true, onPress: () => confirmDeleteTransfer(t) },
                    ])}
                    onLongPress={() => confirmDeleteTransfer(t)}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 12,
                      padding: 14,
                      minHeight: 60,
                      backgroundColor: pressed ? "rgba(255,255,255,0.06)" : "transparent",
                      borderTopWidth: i > 0 ? StyleSheet.hairlineWidth : 0,
                      borderTopColor: theme.glass.stroke,
                    })}
                  >
                    <IconTile color={theme.accent.cyan} size={36} icon={ArrowLeftRight} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                        <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 14, fontWeight: "600" }}>
                          {t.fromName}
                        </Text>
                        <ArrowRight size={13} color={theme.ink.muted} strokeWidth={2.25} />
                        <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 14, fontWeight: "600" }}>
                          {t.toName}
                        </Text>
                      </View>
                      <Text numberOfLines={1} style={{ color: theme.ink.muted, fontSize: 12, marginTop: 1 }}>
                        {formatDay(t.date)}
                        {t.note ? ` · ${t.note}` : ""}
                      </Text>
                    </View>
                    <Text style={{ color: theme.ink.primary, fontSize: 14, fontWeight: "700" }}>{formatMoney(t.amount, base)}</Text>
                  </Tap>
                ))}
              </Glass>
            )}
          </>
        )}
      </ScrollView>

      <AccountSheet
        visible={showSheet}
        editing={editing}
        onClose={closeSheet}
        onSaved={() => { closeSheet(); load(); }}
      />
      <TransferModal
        visible={showTransfer}
        accounts={active}
        base={base}
        onClose={() => setShowTransfer(false)}
        onSaved={() => { setShowTransfer(false); load(); }}
      />
    </SafeAreaView>
  );
}

function AccountSheet({ visible, editing, onClose, onSaved }: {
  visible: boolean; editing: Account | null; onClose: () => void; onSaved: () => void;
}) {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AccountKind>("bank");
  const [opening, setOpening] = useState("0");
  const [archived, setArchived] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (editing) {
      setName(editing.name);
      setKind(editing.kind);
      setOpening(String(editing.openingBalance));
      setArchived(editing.archived);
    } else {
      setName("");
      setKind("bank");
      setOpening("0");
      setArchived(false);
    }
  }, [visible, editing]);

  async function submit() {
    if (!name.trim()) return showAlert("Name required");
    // A blank field means "nothing to start with"; anything else that doesn't
    // parse is a typo worth surfacing rather than silently saving as 0.
    const openingBalance = opening.trim() === "" ? 0 : parseSignedAmount(opening);
    if (Number.isNaN(openingBalance)) return showAlert("Enter a valid opening balance");
    setSaving(true);
    try {
      const res = await authFetch(
        editing
          ? `/api/projects/expense-tracker/accounts/${editing._id}`
          : "/api/projects/expense-tracker/accounts",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            // Both payload schemas are strict, and only the update one knows
            // about `archived` — a new account is always active.
            editing
              ? { name: name.trim(), kind, openingBalance, archived }
              : { name: name.trim(), kind, openingBalance }
          ),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Failed");
      }
      haptic.success();
      onSaved();
    } catch (e) {
      showAlert(
        editing ? "Couldn't update account" : "Couldn't add account",
        e instanceof Error ? e.message : ""
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <SheetFrame visible={visible} title={editing ? "Edit account" : "New account"} onClose={onClose}>
      <SheetField label="Name">
        <Input value={name} onChangeText={setName} placeholder="e.g. HDFC Savings, Paytm" accessibilityLabel="Account name"
          className={FIELD_CLASS} />
      </SheetField>
      <SheetField label="Type">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {KINDS.map((k) => (
            <ChoiceChip key={k.id} label={k.label} icon={k.icon} tone={k.tone} active={kind === k.id} onPress={() => setKind(k.id)} />
          ))}
        </View>
      </SheetField>
      <SheetField label="Opening balance" hint="Use a minus sign for money owed, e.g. -4500 on a credit card.">
        <Input value={opening} onChangeText={setOpening} keyboardType="numbers-and-punctuation" accessibilityLabel="Opening balance"
          className={`${FIELD_CLASS} text-lg`} />
      </SheetField>
      {editing && (
        <>
          <SheetField label="Status" hint="Archiving keeps the account's history but drops it out of net worth and transfers.">
            <GlassSegmented
              options={[
                { id: "active", label: "Active" },
                { id: "archived", label: "Archived" },
              ]}
              value={archived ? "archived" : "active"}
              onChange={(id) => setArchived(id === "archived")}
            />
          </SheetField>
          {/* Currency is fixed once the account exists — the update endpoint
              won't take it — but it decides how the balance above reads. */}
          <SheetField label="Currency" hint="Fixed once the account exists.">
            <Glass radius={theme.radius.sm} style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
              <Text style={{ color: theme.ink.secondary, fontSize: 15 }}>{editing.currency}</Text>
            </Glass>
          </SheetField>
        </>
      )}
      <GradientButton label={editing ? "Save account" : "Add account"} onPress={submit} loading={saving} />
    </SheetFrame>
  );
}

function TransferModal({ visible, accounts, base, onClose, onSaved }: {
  visible: boolean; accounts: Account[]; base: string; onClose: () => void; onSaved: () => void;
}) {
  const { authFetch } = useAuth();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && accounts.length >= 2) {
      setFrom(accounts[0]._id);
      setTo(accounts[1]._id);
    }
  }, [visible, accounts]);

  async function submit() {
    if (from === to) return showAlert("Pick two different accounts");
    const amt = parseAmount(amount);
    if (!amt || amt <= 0) return showAlert("Enter a valid amount");
    setSaving(true);
    try {
      const res = await authFetch("/api/projects/expense-tracker/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromAccountId: from, toAccountId: to, amount: amt, date: localISODate() }),
      });
      if (!res.ok) throw new Error("failed");
      haptic.success();
      setAmount("");
      onSaved();
    } catch {
      showAlert("Transfer failed");
    } finally {
      setSaving(false);
    }
  }

  const fromAcc = accounts.find((a) => a._id === from);
  const toAcc = accounts.find((a) => a._id === to);
  return (
    <SheetFrame
      visible={visible}
      title="Move money"
      subtitle={fromAcc && toAcc && from !== to ? `${fromAcc.name} to ${toAcc.name} · ${base}` : `Between your accounts · ${base}`}
      onClose={onClose}
    >
      <SheetField label="From">
        <AccountPicker accounts={accounts} value={from} onChange={setFrom} base={base} />
      </SheetField>
      <SheetField label="To">
        <AccountPicker accounts={accounts} value={to} onChange={setTo} base={base} />
      </SheetField>
      <SheetField label="Amount">
        <Input value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" accessibilityLabel="Amount to move"
          className={`${FIELD_CLASS} text-lg`} />
      </SheetField>
      <GradientButton label="Transfer" onPress={submit} loading={saving} />
    </SheetFrame>
  );
}

function AccountPicker({ accounts, value, onChange, base }: {
  accounts: Account[]; value: string; onChange: (id: string) => void; base: string;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
      {accounts.map((a) => {
        const meta = kindMeta(a.kind);
        return (
          <ChoiceChip
            key={a._id}
            label={a.name}
            icon={meta.icon}
            tone={meta.tone}
            sublabel={formatMoney(a.balance, base)}
            active={value === a._id}
            onPress={() => onChange(a._id)}
          />
        );
      })}
    </ScrollView>
  );
}
