import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { showAlert } from "../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as ImagePicker from "expo-image-picker";
import { useAuth } from "../lib/auth";
import { localISODate } from "../lib/dates";
import {
  CATEGORIES,
  INCOME_CATEGORIES,
  type Account,
  type Direction,
  type Expense,
  type ExpenseItem,
  type Group,
  type SplitMode,
} from "../lib/types";
import { SUPPORTED_CURRENCIES, formatMoney, parseAmount } from "../lib/currency";
import {
  SPLIT_HINT,
  SPLIT_MODES,
  calculateSplits,
  splitValuesFromItems,
} from "../lib/splits";
import { getBaseCurrency } from "../lib/prefs";
import { suggestCategory, type CategoryMemory } from "../lib/categoryMemory";
import {
  AppBackground,
  GradientButton,
  Input,
  KeyboardAwareScreen,
} from "../components/ui";

const todayISO = () => localISODate();

// The picker works in local time, but new Date("YYYY-MM-DD") parses as UTC
// midnight — west of UTC that opens the picker on the previous day, and
// accepting it walks the expense a day backwards on every edit. Build the
// value from the parts so the picker shows the day that is stored.
const pickerDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export default function AddExpenseScreen() {
  const { user, authFetch } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ expense?: string; groupId?: string; prefill?: string }>();

  const editExpense = useMemo<Expense | null>(() => {
    if (!params.expense) return null;
    try {
      return JSON.parse(params.expense) as Expense;
    } catch {
      return null;
    }
  }, [params.expense]);
  // A draft (e.g. parsed from natural language) to pre-populate a NEW entry.
  const pre = useMemo<Partial<Expense> | null>(() => {
    if (!params.prefill) return null;
    try {
      return JSON.parse(params.prefill) as Partial<Expense>;
    } catch {
      return null;
    }
  }, [params.prefill]);
  const isEdit = !!editExpense;
  const preGroupId = typeof params.groupId === "string" ? params.groupId : "";
  // Opened from inside a group ("+" on the group screen): the group is fixed —
  // hide the personal/group toggle and the group picker, and force expense
  // direction (income is personal-only).
  const lockedToGroup = !params.expense && !!preGroupId;

  const [direction, setDirection] = useState<Direction>(
    editExpense?.direction ?? pre?.direction ?? "expense"
  );
  const [type, setType] = useState<"personal" | "group">(
    editExpense?.type ?? pre?.type ?? (preGroupId ? "group" : "personal")
  );
  const categoryList = direction === "income" ? INCOME_CATEGORIES : CATEGORIES;

  function changeDirection(d: Direction) {
    setDirection(d);
    if (d === "income") {
      setType("personal");
      setCategory((c) =>
        (INCOME_CATEGORIES as readonly string[]).includes(c)
          ? c
          : INCOME_CATEGORIES[0]
      );
    } else {
      setCategory((c) =>
        (CATEGORIES as readonly string[]).includes(c) ? c : CATEGORIES[0]
      );
    }
  }
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState(editExpense?.groupId ?? preGroupId ?? "");
  const [paidById, setPaidById] = useState(
    editExpense?.paidBy?.id ?? user?.userId ?? ""
  );
  const [paidByName, setPaidByName] = useState(editExpense?.paidBy?.name ?? "");
  const [amount, setAmount] = useState(
    editExpense ? String(editExpense.amount) : pre?.amount != null ? String(pre.amount) : ""
  );
  const [currency, setCurrency] = useState(editExpense?.currency ?? pre?.currency ?? "INR");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<string>(editExpense?.accountId ?? "");
  const [description, setDescription] = useState(editExpense?.description ?? pre?.description ?? "");
  const [category, setCategory] = useState<string>(
    editExpense?.category ?? pre?.category ?? CATEGORIES[0]
  );

  // Smarter categories: as the description is typed, pick the category it
  // has always had in this person's history — until they choose one
  // themselves (or a receipt scan / AI draft does). Mirrors the web form.
  const [catMemory, setCatMemory] = useState<CategoryMemory | null>(null);
  const categoryTouched = useRef(isEdit || !!pre?.category);
  const [autoCategory, setAutoCategory] = useState(false);
  useEffect(() => {
    if (categoryTouched.current) return;
    authFetch("/api/projects/expense-tracker/category-memory")
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => m && setCatMemory(m))
      .catch(() => undefined);
  }, [authFetch]);
  useEffect(() => {
    if (categoryTouched.current || direction !== "expense") return;
    const s = suggestCategory(description, catMemory);
    if (s) {
      setCategory(s);
      setAutoCategory(true);
    }
  }, [description, catMemory, direction]);
  // New expenses only: also post it again each period (a recurring rule).
  const [repeat, setRepeat] = useState<"" | "weekly" | "monthly" | "yearly">("");
  const [date, setDate] = useState(
    editExpense
      ? new Date(editExpense.date).toISOString().slice(0, 10)
      : pre?.date ?? todayISO()
  );
  const [present, setPresent] = useState<Set<string>>(
    () => new Set(editExpense?.splitAmong?.map((m) => m.memberId) ?? [])
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    editExpense?.splitMode ?? "equal"
  );
  // Kept as text, keyed by member: a partially typed "1." must survive a
  // re-render, which a number state would round away mid-keystroke.
  // Receipt lines, kept so a bill can be divided by what each person had.
  // Scanning used to extract these and throw them away.
  const [items, setItems] = useState<ExpenseItem[]>(
    () => editExpense?.items ?? []
  );
  const [splitInputs, setSplitInputs] = useState<Record<string, string>>(() => {
    const seed: Record<string, string> = {};
    for (const v of editExpense?.splitValues ?? []) {
      seed[v.memberId] = String(v.value);
    }
    return seed;
  });
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showDate, setShowDate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    authFetch("/api/projects/expense-tracker/groups")
      .then((r) => r.json())
      .then((d) => setGroups(d.groups ?? []))
      .catch(() => {});
  }, [authFetch]);

  // A new entry's currency: the selected group's (a group's money is kept in
  // one currency, and a USD-based member typing 500 for an INR bill would
  // otherwise record $500), else the user's base. Never overrides a prefill,
  // an edit, or a currency the user picked themselves.
  const currencyTouched = useRef(false);
  const groupCurrency =
    type === "group" ? groups.find((g) => g._id === groupId)?.currency : null;
  useEffect(() => {
    if (isEdit || pre?.currency || currencyTouched.current) return;
    if (groupCurrency) {
      setCurrency(groupCurrency);
      return;
    }
    getBaseCurrency(authFetch).then((c) => {
      if (!currencyTouched.current) setCurrency(c);
    });
  }, [authFetch, isEdit, pre?.currency, groupCurrency]);

  // Load accounts so personal entries can be assigned to a wallet.
  useEffect(() => {
    authFetch("/api/projects/expense-tracker/accounts")
      .then((r) => r.json())
      .then((d) => setAccounts(d.accounts ?? []))
      .catch(() => {});
  }, [authFetch]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g._id === groupId),
    [groups, groupId]
  );

  useEffect(() => {
    if (!selectedGroup) return;
    // Only auto-select all members when creating; never clobber a saved split.
    if (!isEdit) {
      setPresent(
        new Set(
          selectedGroup.members.filter((m) => m.isActive).map((m) => m.userId)
        )
      );
    }
    const firstActive = selectedGroup.members.find((m) => m.isActive);
    if (!paidById && firstActive) {
      setPaidById(firstActive.userId);
      setPaidByName(firstActive.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroup]);

  function toggleItemMember(index: number, memberId: string) {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== index) return it;
        const current = it.assignedTo ?? [];
        return {
          ...it,
          assignedTo: current.includes(memberId)
            ? current.filter((id) => id !== memberId)
            : [...current, memberId],
        };
      })
    );
  }

  function toggleMember(memberId: string) {
    setPresent((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  async function pickAndScan(source: "camera" | "library") {
    try {
      const perm =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError("Permission denied for " + source);
        return;
      }
      const opts: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.7,
      };
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(opts)
          : await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];

      setScanning(true);
      setError(null);
      const form = new FormData();
      form.append("file", {
        uri: asset.uri,
        name: asset.fileName ?? "receipt.jpg",
        type: asset.mimeType ?? "image/jpeg",
      } as unknown as Blob);

      const res = await authFetch("/api/projects/expense-tracker/scan", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed");
      const r = data.result;
      if (Array.isArray(r.items)) {
        setItems(
          r.items.map((it: ExpenseItem) => ({
            name: it.name,
            quantity: it.quantity ?? 1,
            price: it.price,
            assignedTo: [],
          }))
        );
      }
      if (r.total != null) setAmount(String(r.total));
      if (r.vendor) setDescription(r.vendor);
      if (r.category) {
        categoryTouched.current = true;
        setAutoCategory(false);
        setCategory(r.category);
      }
      if (r.date) setDate(r.date);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }

  function onScanPress() {
    showAlert("Scan receipt", "Choose a source", [
      { text: "Camera", onPress: () => pickAndScan("camera") },
      { text: "Photo library", onPress: () => pickAndScan("library") },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  // The members the split actually applies to, in the order the API will see.
  const splitMembers = useMemo(() => {
    if (!selectedGroup) return [];
    const chosen = selectedGroup.members.filter(
      (m) => m.isActive && present.has(m.userId)
    );
    const list =
      chosen.length > 0
        ? chosen
        : selectedGroup.members.filter((m) => m.isActive);
    return list.map((m) => ({ memberId: m.userId, name: m.name }));
  }, [selectedGroup, present]);

  const splitValues = useMemo(() => {
    if (splitMode === "items") {
      return splitValuesFromItems(
        parseAmount(amount) ?? 0,
        items,
        splitMembers
      );
    }
    return splitMembers.map((m) => ({
      memberId: m.memberId,
      value: parseAmount(splitInputs[m.memberId] ?? "") ?? 0,
    }));
  }, [amount, items, splitMode, splitMembers, splitInputs]);

  // What each member would actually owe, shown live so the numbers are never a
  // surprise after saving — and so a percentage split reads in real money.
  const splitPreview = useMemo(() => {
    const amt = parseAmount(amount) ?? 0;
    const map = new Map<string, string>();
    if (splitMode === "equal" || amt <= 0 || splitMembers.length === 0) return map;
    for (const part of calculateSplits(amt, splitMembers, splitMode, splitValues)) {
      map.set(part.memberId, formatMoney(part.amount, currency));
    }
    return map;
  }, [amount, currency, splitMembers, splitMode, splitValues]);

  // Mirrors the server's rules so the user is told before the round trip.
  const splitStatus = useMemo(() => {
    const total = splitValues.reduce((sum, v) => sum + v.value, 0);
    const amt = parseAmount(amount) ?? 0;
    if (splitMode === "items") {
      const unassigned = items.filter(
        (it) => (it.assignedTo?.length ?? 0) === 0
      ).length;
      return {
        ok: true,
        message:
          unassigned > 0
            ? `${unassigned} line${unassigned === 1 ? "" : "s"} unassigned — shared by everyone`
            : "Every line is assigned",
      };
    }
    if (splitMode === "shares") {
      return total > 0
        ? { ok: true, message: `${total} share${total === 1 ? "" : "s"} in total` }
        : { ok: false, message: "At least one share must be above 0" };
    }
    if (splitMode === "percent") {
      const off = Math.round((100 - total) * 100) / 100;
      return Math.abs(off) <= 0.01
        ? { ok: true, message: "Adds up to 100%" }
        : {
            ok: false,
            message: off > 0 ? `${off}% left to assign` : `${-off}% over 100%`,
          };
    }
    const off = Math.round((amt - total) * 100) / 100;
    return Math.abs(off) <= 0.01
      ? { ok: true, message: `Adds up to ${formatMoney(amt, currency)}` }
      : {
          ok: false,
          message:
            off > 0
              ? `${formatMoney(off, currency)} left to assign`
              : `${formatMoney(-off, currency)} over the total`,
        };
  }, [amount, currency, splitMode, splitValues]);

  async function handleSave() {
    if (saving) return;
    setError(null);
    const amt = parseAmount(amount);
    const effectiveType = direction === "income" ? "personal" : type;
    if (!amt || amt <= 0) return setError("Enter a valid amount");
    if (!description.trim()) return setError("Enter a description");
    if (effectiveType === "group" && !groupId) return setError("Select a group");
    // Saving a group expense before the groups fetch resolves would silently
    // replace the real payer with the current user and drop the saved split
    // (both are derived from selectedGroup below). Block until it's loaded.
    if (effectiveType === "group" && !selectedGroup) {
      return setError("Group details are still loading — try again in a second");
    }
    if (effectiveType === "group" && splitMode !== "equal" && !splitStatus.ok) {
      return setError(splitStatus.message);
    }

    setSaving(true);
    try {
      const splitAmong =
        effectiveType === "group" && selectedGroup
          ? selectedGroup.members
              .filter((m) => present.has(m.userId))
              .map((m) => ({ memberId: m.userId, name: m.name }))
          : undefined;

      const payer =
        effectiveType === "group" && selectedGroup
          ? {
              id: paidById,
              name:
                selectedGroup.members.find((m) => m.userId === paidById)?.name ??
                paidByName,
            }
          : { id: user?.userId, name: user?.name || paidByName || "Me" };

      const url = isEdit
        ? `/api/projects/expense-tracker/expenses/${editExpense!._id}`
        : "/api/projects/expense-tracker/expenses";

      const res = await authFetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: effectiveType,
          direction,
          currency,
          accountId: effectiveType === "personal" ? accountId || null : null,
          groupId: effectiveType === "group" ? groupId : undefined,
          paidBy: payer,
          amount: amt,
          description: description.trim(),
          category,
          date,
          splitAmong,
          items: items.length > 0 ? items : undefined,
          splitMode: effectiveType === "group" ? splitMode : undefined,
          splitValues:
            effectiveType === "group" &&
            splitMode !== "equal" &&
            splitMode !== "items"
              ? splitValues
              : undefined,
          repeat: !isEdit && direction === "expense" && repeat ? repeat : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      router.back();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
    }
  }

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <View className="flex-row items-center justify-between px-5 py-3">
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text className="text-sm text-zinc-400">← Cancel</Text>
        </Pressable>
        <Text className="text-base font-semibold text-zinc-100">
          {isEdit ? "Edit Expense" : "Add Expense"}
        </Text>
        <View style={{ width: 52 }} />
      </View>

      <KeyboardAwareScreen
        contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
      >
          {!lockedToGroup && (
          <View className="flex-row gap-2">
            {(
              [
                ["expense", "Expense"],
                ["income", "Income"],
              ] as const
            ).map(([d, label]) => {
              const on = direction === d;
              return (
                <Pressable
                  key={d}
                  onPress={() => changeDirection(d)}
                  className={`flex-1 items-center rounded-xl border py-2.5 ${
                    on
                      ? d === "income"
                        ? "border-emerald-500/60 bg-emerald-500/15"
                        : "border-brand-500/60 bg-brand-500/15"
                      : "border-white/10 bg-zinc-900/40"
                  }`}
                >
                  <Text
                    className={`text-sm font-semibold ${
                      on
                        ? d === "income"
                          ? "text-emerald-400"
                          : "text-brand-400"
                        : "text-zinc-400"
                    }`}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          )}

          {lockedToGroup && selectedGroup && (
            <View className="rounded-xl border border-brand-500/30 bg-brand-500/[0.07] px-4 py-3">
              <Text className="text-[11px] uppercase tracking-wider text-zinc-500">
                Adding to group
              </Text>
              <Text className="mt-0.5 text-sm font-semibold text-white">
                {selectedGroup.name}
              </Text>
            </View>
          )}

          {!isEdit && direction === "expense" && (
            <Pressable
              onPress={onScanPress}
              disabled={scanning}
              className="items-center rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/40 p-5"
            >
              {scanning ? (
                <ActivityIndicator color="#6366f1" />
              ) : (
                <Text className="text-2xl">📷</Text>
              )}
              <Text className="mt-2 text-sm font-medium text-zinc-200">
                {scanning ? "Scanning receipt…" : "Scan receipt"}
              </Text>
              <Text className="mt-0.5 text-[12px] uppercase tracking-wider text-zinc-500">
                Auto-fill with Gemini Vision
              </Text>
            </Pressable>
          )}

          {direction === "expense" && !lockedToGroup && (
            <View className="flex-row gap-2">
              {(["personal", "group"] as const).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setType(t)}
                  className={`flex-1 items-center rounded-xl border py-2.5 ${
                    type === t
                      ? "border-brand-500/60 bg-brand-500/15"
                      : "border-white/10 bg-zinc-900/40"
                  }`}
                >
                  <Text
                    className={`text-sm font-medium capitalize ${
                      type === t ? "text-brand-400" : "text-zinc-400"
                    }`}
                  >
                    {t}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          {direction === "expense" && type === "group" && (
            <View className="gap-3">
              {!lockedToGroup && (
              <Field label="Group">
                {groups.length === 0 ? (
                  <Text className="text-xs text-zinc-500">
                    No groups yet — create one in the Groups tab first.
                  </Text>
                ) : (
                  <View className="gap-2">
                    {groups.map((g) => (
                      <Pressable
                        key={g._id}
                        onPress={() => setGroupId(g._id)}
                        className={`rounded-lg border px-3 py-2 ${
                          groupId === g._id
                            ? "border-brand-500/60 bg-brand-500/15"
                            : "border-white/10 bg-zinc-950/50"
                        }`}
                      >
                        <Text
                          className={
                            groupId === g._id
                              ? "font-semibold text-white"
                              : "text-zinc-300"
                          }
                        >
                          {g.name}{" "}
                          <Text
                            className={`text-xs ${
                              groupId === g._id ? "text-zinc-300" : "text-zinc-500"
                            }`}
                          >
                            ({g.members.length})
                          </Text>
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </Field>
              )}

              {selectedGroup && (
                <>
                  <Field label="Paid by">
                    <View className="flex-row flex-wrap gap-2">
                      {selectedGroup.members
                        // Members who left can't pay NEW expenses, but keep the
                        // current payer visible when editing an old one.
                        .filter((m) => m.isActive || m.userId === paidById)
                        .map((m) => (
                        <Chip
                          key={m.userId}
                          active={paidById === m.userId}
                          label={m.isActive ? m.name : `${m.name} (left)`}
                          onPress={() => {
                            setPaidById(m.userId);
                            setPaidByName(m.name);
                          }}
                        />
                      ))}
                    </View>
                  </Field>

                  <Field label="Split among (tap to toggle)">
                    <View className="flex-row flex-wrap gap-2">
                      {selectedGroup.members
                        .filter((m) => m.isActive)
                        .map((m) => (
                          <Chip
                            key={m.userId}
                            active={present.has(m.userId)}
                            label={m.name}
                            onPress={() => toggleMember(m.userId)}
                          />
                        ))}
                    </View>
                  </Field>

                  <Field label="How to divide it">
                    <View className="flex-row flex-wrap gap-2">
                      {SPLIT_MODES.filter(
                        (m) => m.id !== "items" || items.length > 0
                      ).map((m) => (
                        <Chip
                          key={m.id}
                          active={splitMode === m.id}
                          label={m.label}
                          onPress={() => setSplitMode(m.id)}
                        />
                      ))}
                    </View>
                  </Field>

                  {splitMode === "items" && (
                    <Field label={SPLIT_HINT.items}>
                      <View className="gap-3">
                        {items.map((it, idx) => (
                          <View key={`${it.name}-${idx}`} className="gap-1.5">
                            <View className="flex-row items-center justify-between">
                              <Text
                                className="flex-1 text-sm text-zinc-200"
                                numberOfLines={1}
                              >
                                {it.name}
                                {it.quantity > 1 ? ` ×${it.quantity}` : ""}
                              </Text>
                              <Text className="text-sm text-zinc-400">
                                {formatMoney(it.price * (it.quantity || 1), currency)}
                              </Text>
                            </View>
                            <View className="flex-row flex-wrap gap-1.5">
                              {splitMembers.map((m) => (
                                <Chip
                                  key={m.memberId}
                                  active={
                                    it.assignedTo?.includes(m.memberId) ?? false
                                  }
                                  label={m.name}
                                  onPress={() => toggleItemMember(idx, m.memberId)}
                                />
                              ))}
                            </View>
                          </View>
                        ))}
                        <Text className="text-xs text-zinc-500">
                          {splitStatus.message}
                        </Text>
                        <View className="gap-1 border-t border-white/5 pt-2">
                          {splitMembers.map((m) => (
                            <View
                              key={m.memberId}
                              className="flex-row justify-between"
                            >
                              <Text className="text-xs text-zinc-400">{m.name}</Text>
                              <Text className="text-xs font-semibold text-emerald-300">
                                {splitPreview.get(m.memberId) ?? ""}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    </Field>
                  )}

                  {splitMode !== "equal" && splitMode !== "items" && (
                    <Field label={SPLIT_HINT[splitMode]}>
                      <View className="gap-2">
                        {splitMembers.map((m) => (
                          <View
                            key={m.memberId}
                            className="flex-row items-center gap-3"
                          >
                            <Text
                              className="flex-1 text-sm text-zinc-300"
                              numberOfLines={1}
                            >
                              {m.name}
                            </Text>
                            <Input
                              value={splitInputs[m.memberId] ?? ""}
                              onChangeText={(v) =>
                                setSplitInputs((prev) => ({
                                  ...prev,
                                  [m.memberId]: v,
                                }))
                              }
                              placeholder="0"
                              keyboardType="decimal-pad"
                              placeholderTextColor="#52525b"
                              className="w-24 rounded-xl border border-white/10 bg-zinc-950/60 px-3 py-2 text-right text-zinc-100"
                            />
                            <Text className="w-20 text-right text-xs text-zinc-500">
                              {splitPreview.get(m.memberId) ?? ""}
                            </Text>
                          </View>
                        ))}
                        <Text
                          className={`text-xs ${
                            splitStatus.ok ? "text-zinc-500" : "text-amber-400"
                          }`}
                        >
                          {splitStatus.message}
                        </Text>
                      </View>
                    </Field>
                  )}
                </>
              )}
            </View>
          )}

          {type === "personal" && (
            <Field label="Your name (optional)">
              <Input
                value={paidByName}
                onChangeText={setPaidByName}
                placeholder={user?.name ?? "e.g. Mohit"}
                placeholderTextColor="#71717a"
                className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3 text-zinc-100"
              />
            </Field>
          )}

          <View className="flex-row gap-3">
            <View className="flex-1">
              <Field label="Amount">
                <Input
                  value={amount}
                  onChangeText={setAmount}
                  placeholder="₹ 0.00"
                  placeholderTextColor="#71717a"
                  keyboardType="decimal-pad"
                  className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3 text-zinc-100"
                />
              </Field>
            </View>
            <View className="flex-1">
              <Field label="Date">
                <Pressable
                  onPress={() => setShowDate(true)}
                  className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3"
                >
                  <Text className="text-zinc-100">{date}</Text>
                </Pressable>
              </Field>
            </View>
          </View>

          {showDate && (
            <DateTimePicker
              value={date ? pickerDate(date) : new Date()}
              mode="date"
              onChange={(_, d) => {
                setShowDate(false);
                if (d) setDate(localISODate(d));
              }}
            />
          )}

          {!isEdit && direction === "expense" && (
            <Field label="Repeat">
              <View className="flex-row flex-wrap gap-2">
                {(
                  [
                    ["", "Never"],
                    ["weekly", "Weekly"],
                    ["monthly", "Monthly"],
                    ["yearly", "Yearly"],
                  ] as const
                ).map(([val, label]) => (
                  <Chip
                    key={label}
                    active={repeat === val}
                    label={label}
                    onPress={() => setRepeat(val)}
                  />
                ))}
              </View>
              {repeat !== "" && (
                <Text className="mt-1.5 text-[11px] text-zinc-500">
                  {type === "group"
                    ? "Posted again into this group with the same payer and split, and the people in it are told. Manage it under Recurring."
                    : "Posted again automatically. Manage it under Recurring."}
                </Text>
              )}
            </Field>
          )}

          <Field label="Currency">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <Chip
                  key={c}
                  active={currency === c}
                  label={c}
                  onPress={() => {
                    currencyTouched.current = true;
                    setCurrency(c);
                  }}
                />
              ))}
            </ScrollView>
          </Field>

          {(direction === "income" || type === "personal") && accounts.length > 0 && (
            <Field label="Account (optional)">
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                <Chip active={accountId === ""} label="None" onPress={() => setAccountId("")} />
                {accounts.map((a) => (
                  <Chip
                    key={a._id}
                    active={accountId === a._id}
                    label={a.name}
                    onPress={() => setAccountId(a._id)}
                  />
                ))}
              </ScrollView>
            </Field>
          )}

          <Field label="Description">
            <Input
              value={description}
              onChangeText={setDescription}
              placeholder="e.g. Groceries"
              placeholderTextColor="#71717a"
              className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3 text-zinc-100"
            />
          </Field>

          <Field label="Category">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {categoryList.map((c) => (
                <Chip
                  key={c}
                  active={category === c}
                  label={c}
                  onPress={() => {
                    categoryTouched.current = true;
                    setAutoCategory(false);
                    setCategory(c);
                  }}
                />
              ))}
            </ScrollView>
            {autoCategory && (
              // The chip may be scrolled out of view, so name it here too.
              <Text className="mt-1.5 text-[11px] text-brand-300">
                ✨ {category} — picked from your history
              </Text>
            )}
          </Field>

          {error && (
            <Text className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </Text>
          )}

          <View className="mt-2">
            <GradientButton
              label={isEdit ? "Update Expense" : "Save Expense"}
              onPress={handleSave}
              loading={saving}
            />
          </View>
      </KeyboardAwareScreen>
    </SafeAreaView>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-1.5">
      <Text className="text-[13px] uppercase tracking-wider text-zinc-500">
        {label}
      </Text>
      {children}
    </View>
  );
}

function Chip({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={`rounded-lg border px-3 py-1.5 ${
        active
          ? "border-brand-500/60 bg-brand-500/15"
          : "border-white/10 bg-zinc-900/40"
      }`}
    >
      <Text
        className={`text-xs font-medium ${
          active ? "text-brand-400" : "text-zinc-400"
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
