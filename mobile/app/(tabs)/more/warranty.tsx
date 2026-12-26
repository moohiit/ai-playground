import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { showAlert } from "../../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../../lib/auth";
import { formatDay, localISODate } from "../../../lib/dates";
import { AppBackground, GradientButton, Input } from "../../../components/ui";
import { haptic } from "../../../lib/haptics";
import { showActions } from "../../../lib/actions";
import { theme, useTheme } from "../../../lib/theme";
import { ChevronRight, Plus, ReceiptText, ScanLine, ShieldCheck, X } from "../../../lib/icons";
import { Glass } from "../../../components/glass";
import { EmptyState } from "../../../components/EmptyState";
import { SkeletonList } from "../../../components/Skeleton";
import { HeaderButton, ScreenHeader, SectionLabel } from "../../../components/screens/ScreenHeader";
import { IconTile } from "../../../components/screens/IconTile";
import {
  ClearLink,
  FIELD_CLASS,
  PickerField,
  SheetField,
  SheetFrame,
} from "../../../components/screens/SheetFrame";
import { Tap } from "../../../components/Tap";
type WarrantyEntry = {
  _id: string;
  label: string;
  purchaseDate: string;
  returnByDate: string | null;
  warrantyExpiresAt: string | null;
  notes: string;
  daysUntilReturn: number | null;
  daysUntilWarranty: number | null;
  returnStatus: "active" | "return-soon" | "missed-return" | null;
  warrantyStatus: "active" | "warranty-soon" | "warranty-expired" | null;
};

type ReceiptExpense = {
  _id: string;
  description: string;
  date: string;
  itemCount: number;
  itemNames: string[];
};

const EMPTY = {
  label: "",
  purchaseDate: localISODate(),
  returnByDate: "",
  warrantyExpiresAt: "",
  notes: "",
};

export default function WarrantyScreen() {
  const theme = useTheme();
  const { authFetch } = useAuth();
  const router = useRouter();
  // null until the first answer, so first load shows placeholders.
  const [items, setItems] = useState<WarrantyEntry[] | null>(null);
  const [receipts, setReceipts] = useState<ReceiptExpense[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [wRes, rRes] = await Promise.all([
        authFetch("/api/projects/expense-tracker/warranty"),
        authFetch("/api/projects/expense-tracker/warranty?receipts=1"),
      ]);
      setItems((await wRes.json().catch(() => ({}))).warranties ?? []);
      setReceipts((await rRes.json().catch(() => ({}))).expenses ?? []);
    } catch {
      /* keep */
      setItems((i) => i ?? []);
    }
  }, [authFetch]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // Which date field the picker is currently editing.
  const [picker, setPicker] = useState<
    "purchase" | "return" | "warranty" | null
  >(null);

  function onPickDate(_: unknown, date?: Date) {
    const which = picker;
    setPicker(null);
    if (!date || !which) return;
    const iso = localISODate(date);
    setForm((f) => ({
      ...f,
      purchaseDate: which === "purchase" ? iso : f.purchaseDate,
      returnByDate: which === "return" ? iso : f.returnByDate,
      warrantyExpiresAt: which === "warranty" ? iso : f.warrantyExpiresAt,
    }));
  }

  async function handleAdd() {
    if (saving) return;
    if (!form.label.trim()) return;
    setSaving(true);
    try {
      const res = await authFetch("/api/projects/expense-tracker/warranty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: form.label.trim(),
          purchaseDate: form.purchaseDate,
          returnByDate: form.returnByDate || null,
          warrantyExpiresAt: form.warrantyExpiresAt || null,
          notes: form.notes,
        }),
      });
      // The sheet used to close on any outcome, so a rejected entry looked
      // saved and everything the user typed was gone.
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showAlert("Couldn't save", data.error ?? "Check the dates and try again.");
        return;
      }
      haptic.success();
      setForm({ ...EMPTY });
      setShowAdd(false);
      load();
    } catch {
      showAlert("Error", "Failed to save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleImport(expenseId: string, desc: string) {
    if (saving) return;
    setSaving(true);
    try {
      await doImport(expenseId, desc);
    } catch {
      showAlert("Error", "Network error — nothing was imported.");
    } finally {
      setSaving(false);
    }
  }

  async function doImport(expenseId: string, desc: string) {
    const res = await authFetch(
      "/api/projects/expense-tracker/warranty/from-expense",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expenseId }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      haptic.success();
      showAlert(
        "Imported",
        `Added ${data.created} item(s) from "${desc}"${data.skipped ? `. ${data.skipped} already tracked.` : "."}`
      );
      setShowImport(false);
      load();
    } else {
      showAlert("Error", data.error ?? "Import failed");
    }
  }

  function confirmDelete(w: WarrantyEntry) {
    showAlert("Stop tracking", `Delete "${w.label}"? Its reminders stop too.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await authFetch(
              `/api/projects/expense-tracker/warranty/${w._id}`,
              { method: "DELETE" }
            );
            if (!res.ok) throw new Error();
            load();
          } catch {
            showAlert("Error", "Couldn't delete the item.");
          }
        },
      },
    ]);
  }

  function closeAdd() {
    setShowAdd(false);
    setForm({ ...EMPTY });
  }

  const list = items ?? [];
  const attention = list.filter(
    (w) =>
      w.returnStatus === "return-soon" ||
      w.warrantyStatus === "warranty-soon"
  ).length;

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader
        title="Warranties"
        subtitle={attention > 0 ? `${attention} ${attention === 1 ? "deadline is" : "deadlines are"} coming up` : "Return windows and warranty expiry"}
        onBack={() => router.back()}
        right={
          <>
            {receipts.length > 0 && (
              <HeaderButton label="Receipt" icon={ScanLine} onPress={() => setShowImport(true)} accessibilityLabel="Import from a receipt" />
            )}
            <HeaderButton label="Add" icon={Plus} prominent onPress={() => setShowAdd(true)} accessibilityLabel="Add warranty item" />
          </>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 132, gap: 10 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent.indigo} />
        }
      >
        {items === null ? (
          <SkeletonList rows={3} header={false} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No warranties tracked yet"
            text={
              receipts.length > 0
                ? "Add what you buy, or pull items straight from a scanned receipt. We'll count down return windows and warranty expiry."
                : "Add what you buy and we'll count down return windows and warranty expiry, so nothing slips by."
            }
            action={
              receipts.length > 0
                ? { label: "Import from a receipt", onPress: () => setShowImport(true) }
                : { label: "Add an item", onPress: () => setShowAdd(true) }
            }
            tone={theme.accent.cyan}
          />
        ) : (
          <>
            <SectionLabel>{`Tracking · ${list.length}`}</SectionLabel>
            {list.map((w) => (
              <WarrantyCard key={w._id} w={w} onDelete={() => confirmDelete(w)} />
            ))}
            <Text style={{ textAlign: "center", color: theme.ink.muted, fontSize: 11, paddingHorizontal: 4 }}>
              Long-press an item for more
            </Text>
          </>
        )}
      </ScrollView>

      {/* Add sheet */}
      <SheetFrame visible={showAdd} title="Track a purchase" subtitle="We'll remind you before the dates pass." onClose={closeAdd}>
        <SheetField label="Item name">
          <Input
            value={form.label}
            onChangeText={(v) => setForm((f) => ({ ...f, label: v }))}
            placeholder="e.g. Laptop, iPhone case"
            accessibilityLabel="Item name"
            className={FIELD_CLASS}
          />
        </SheetField>
        {/* Typed dates went straight to a schema that only accepts
            parseable ones — "20/08/2026" was a silent 400. */}
        <SheetField label="Bought on">
          <PickerField
            value={form.purchaseDate ? formatDay(form.purchaseDate) : ""}
            placeholder="Pick a date"
            onPress={() => setPicker("purchase")}
            accessibilityLabel="Purchase date"
          />
        </SheetField>
        <SheetField
          label="Return by (optional)"
          right={form.returnByDate ? <ClearLink onPress={() => setForm((f) => ({ ...f, returnByDate: "" }))} /> : undefined}
        >
          <PickerField
            value={form.returnByDate ? formatDay(form.returnByDate) : ""}
            placeholder="No return window"
            onPress={() => setPicker("return")}
            accessibilityLabel="Return by date"
          />
        </SheetField>
        <SheetField
          label="Warranty expires (optional)"
          right={form.warrantyExpiresAt ? <ClearLink onPress={() => setForm((f) => ({ ...f, warrantyExpiresAt: "" }))} /> : undefined}
        >
          <PickerField
            value={form.warrantyExpiresAt ? formatDay(form.warrantyExpiresAt) : ""}
            placeholder="No warranty date"
            onPress={() => setPicker("warranty")}
            accessibilityLabel="Warranty expiry date"
          />
        </SheetField>
        <SheetField label="Notes (optional)">
          <Input
            value={form.notes}
            onChangeText={(v) => setForm((f) => ({ ...f, notes: v }))}
            placeholder="Store name, serial number…"
            accessibilityLabel="Notes"
            className={FIELD_CLASS}
          />
        </SheetField>
        {picker && (
          <DateTimePicker
            value={
              (picker === "purchase" && form.purchaseDate) ||
              (picker === "return" && form.returnByDate) ||
              (picker === "warranty" && form.warrantyExpiresAt)
                ? new Date(
                    picker === "purchase"
                      ? form.purchaseDate
                      : picker === "return"
                        ? form.returnByDate
                        : form.warrantyExpiresAt
                  )
                : new Date()
            }
            mode="date"
            onChange={onPickDate}
          />
        )}
        <GradientButton label="Save" onPress={handleAdd} loading={saving} disabled={!form.label.trim()} />
      </SheetFrame>

      {/* Import from receipt sheet */}
      <SheetFrame
        visible={showImport}
        title="Import from a receipt"
        subtitle="Pick a scanned bill. Each item on it becomes an entry here."
        onClose={() => setShowImport(false)}
      >
        {receipts.map((r) => (
          <Tap
            key={r._id}
            accessibilityRole="button"
            accessibilityLabel={`${r.description}, ${formatDay(r.date)}, ${r.itemCount} item${r.itemCount !== 1 ? "s" : ""}`}
            accessibilityState={{ disabled: saving }}
            disabled={saving}
            onPress={() => handleImport(r._id, r.description)}
            style={({ pressed }) => ({ opacity: saving ? 0.5 : pressed ? 0.8 : 1 })}
          >
            <Glass radius={theme.radius.md} style={{ padding: 14, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <IconTile color={theme.accent.cyan} size={40} icon={ReceiptText} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
                  {r.description}
                </Text>
                <Text numberOfLines={2} style={{ color: theme.ink.muted, fontSize: 12, marginTop: 2 }}>
                  {formatDay(r.date)} · {r.itemCount} item{r.itemCount !== 1 ? "s" : ""}: {r.itemNames.slice(0, 3).join(", ")}
                  {r.itemNames.length > 3 ? "…" : ""}
                </Text>
              </View>
              <ChevronRight size={18} color={theme.ink.muted} strokeWidth={2} />
            </Glass>
          </Tap>
        ))}
      </SheetFrame>
    </SafeAreaView>
  );
}

function WarrantyCard({
  w,
  onDelete,
}: {
  w: WarrantyEntry;
  onDelete: () => void;
}) {
  const theme = useTheme();
  const expired = w.returnStatus === "missed-return" || w.warrantyStatus === "warranty-expired";
  const soon = w.returnStatus === "return-soon" || w.warrantyStatus === "warranty-soon";
  const anyActive = w.returnStatus === "active" || w.warrantyStatus === "active";
  const tone = soon ? theme.accent.amber : anyActive ? theme.money.owed : expired ? theme.ink.muted : theme.accent.violet;
  return (
    <Glass radius={theme.radius.lg} tint={soon ? "rgba(255,196,107,0.07)" : undefined} style={{ padding: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <Pressable
          accessibilityRole="summary"
          accessibilityLabel={`${w.label}, bought ${formatDay(w.purchaseDate)}${w.notes ? `, ${w.notes}` : ""}`}
          accessibilityHint="Long-press for options"
          onLongPress={() =>
            showActions(w.label, [{ label: "Stop tracking", destructive: true, onPress: onDelete }])
          }
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }}
        >
          <IconTile color={tone} size={40} icon={ShieldCheck} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
              {w.label}
            </Text>
            <Text numberOfLines={2} style={{ color: theme.ink.muted, fontSize: 12, marginTop: 2 }}>
              Bought {formatDay(w.purchaseDate)}
              {w.notes ? ` · ${w.notes}` : ""}
            </Text>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${w.label}`}
          onPress={onDelete}
          style={{ width: 44, height: 44, marginTop: -6, marginRight: -8, alignItems: "center", justifyContent: "center" }}
        >
          <X size={16} color={theme.ink.muted} strokeWidth={2.25} />
        </Pressable>
      </View>

      <View style={{ marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {w.returnByDate && (
          <CountdownBadge
            label="Return"
            days={w.daysUntilReturn}
            status={w.returnStatus}
            date={w.returnByDate}
          />
        )}
        {w.warrantyExpiresAt && (
          <CountdownBadge
            label="Warranty"
            days={w.daysUntilWarranty}
            status={w.warrantyStatus}
            date={w.warrantyExpiresAt}
          />
        )}
        {!w.returnByDate && !w.warrantyExpiresAt && (
          <View style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: "rgba(255,255,255,0.06)" }}>
            <Text style={{ color: theme.ink.muted, fontSize: 12 }}>No dates set</Text>
          </View>
        )}
      </View>
    </Glass>
  );
}

function CountdownBadge({
  label,
  days,
  status,
  date,
}: {
  label: string;
  days: number | null;
  status: string | null;
  date: string;
}) {
  const theme = useTheme();
  const isExpired =
    status === "missed-return" || status === "warranty-expired";
  const isSoon =
    status === "return-soon" || status === "warranty-soon";
  const color = isExpired ? theme.money.owe : isSoon ? theme.accent.amber : theme.money.owed;

  const countdown =
    days === null
      ? ""
      : days < 0
      ? ` · ${Math.abs(days)}d ago`
      : days === 0
      ? " · today!"
      : ` · ${days}d left`;

  return (
    <View
      style={{
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 5,
        backgroundColor: `${color}1a`,
        borderWidth: 1,
        borderColor: `${color}55`,
      }}
    >
      <Text style={{ color, fontSize: 12, fontWeight: "600" }}>
        {label}: {formatDay(date)}{countdown}
      </Text>
    </View>
  );
}
