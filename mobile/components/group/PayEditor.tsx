import { Pressable, Text, View } from "react-native";
import type { Settlement } from "../../lib/types";
import { Input } from "../ui";

/**
 * "Amount paid" for one settle-up row: pre-filled with the full figure, lower
 * it for a part-payment. Record hands the amount back (rounded to paise and
 * capped at the row); the caller confirms and posts it.
 */
export function PayEditor({
  settlement: s,
  value,
  onChange,
  onRecord,
  onCancel,
  busy,
  money,
}: {
  settlement: Settlement;
  value: string;
  onChange: (text: string) => void;
  onRecord: (amount: number) => void;
  onCancel: () => void;
  busy: boolean;
  money: (n: number) => string;
}) {
  const n = Number(value.replace(",", "."));
  const valid = Number.isFinite(n) && n > 0 && n <= s.amount + 0.005;

  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <Text className="text-[12px] text-zinc-400">Amount paid</Text>
      <Input
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        autoFocus
        selectTextOnFocus
        accessibilityLabel={`Amount ${s.from.name} paid ${s.to.name}`}
        className="w-28 rounded-xl border border-white/15 bg-zinc-950/60 px-3 text-sm"
        style={{ minHeight: 40, fontVariant: ["tabular-nums"] }}
      />
      <Pressable
        onPress={() => {
          if (!valid) return;
          onRecord(Math.min(Math.round(n * 100) / 100, s.amount));
        }}
        disabled={!valid || busy}
        accessibilityRole="button"
        accessibilityState={{ disabled: !valid || busy }}
        hitSlop={6}
        className={`justify-center rounded-full bg-emerald-400 px-4 ${
          valid ? "" : "opacity-40"
        }`}
        style={{ minHeight: 40 }}
      >
        <Text className="text-[13px] font-bold text-black">Record</Text>
      </Pressable>
      <Pressable
        onPress={onCancel}
        hitSlop={8}
        accessibilityRole="button"
        className="justify-center px-2"
        style={{ minHeight: 40 }}
      >
        <Text className="text-[13px] text-zinc-400">Cancel</Text>
      </Pressable>
      {!valid && value !== "" && (
        <Text className="basis-full text-[12px] text-red-400">
          Between 0.01 and {money(s.amount)}
        </Text>
      )}
    </View>
  );
}
