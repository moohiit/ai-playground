import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { Settlement } from "../../lib/types";
import { headlineMoney } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { theme, useTheme } from "../../lib/theme";
import { PartyPopper } from "../../lib/icons";
import { Avatar, AvatarStack } from "../Avatar";
import { Glass } from "../glass";

/** The key a settle-up row goes by: a minimal-transfer plan never repeats a payer→payee pair. */
export function settleKey(s: Settlement): string {
  return `${s.from.id}→${s.to.id}`;
}

/** "A", "A and B", "A, B and C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** A 44pt tinted glass capsule for the hero's own actions. */
function HeroAction({
  label,
  tone,
  onPress,
  disabled,
  expanded,
  accessibilityLabel,
}: {
  label: string;
  tone: string;
  onPress: () => void;
  disabled?: boolean;
  expanded?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={() => {
        haptic.press();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled, expanded }}
      style={{
        minHeight: 44,
        paddingHorizontal: 18,
        borderRadius: theme.radius.pill,
        justifyContent: "center",
        backgroundColor: `${tone}24`,
        borderWidth: 1,
        borderColor: `${tone}66`,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: tone, fontSize: 14, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}

/**
 * The viewer's own standing at the top of a group, in big type: one line per
 * person they owe (with Pay via UPI and Settle right there), "You're owed …",
 * or "All square". The Settle editor is the same one the Settle Up panel uses;
 * the screen passes it in through `editorFor`.
 */
export function MyPosition({
  userId,
  settlements,
  net,
  currency,
  hasSpend,
  payingKey,
  onUpi,
  onSettle,
  isEditing,
  editorFor,
}: {
  userId: string;
  settlements: Settlement[];
  /** The viewer's net balance in the group currency. */
  net: number;
  currency: string;
  /** Whether the active window holds any spending (for the all-square line). */
  hasSpend: boolean;
  payingKey: string | null;
  onUpi: (s: Settlement) => void;
  onSettle: (s: Settlement) => void;
  isEditing: (s: Settlement) => boolean;
  editorFor: (s: Settlement) => ReactNode;
}) {
  const t = useTheme();
  const debts = settlements.filter((s) => s.from.id === userId);
  const credits = settlements.filter((s) => s.to.id === userId);
  const big = { fontSize: 26, lineHeight: 32, fontWeight: "800" as const };

  let tint = "rgba(139,124,255,0.10)";
  let body: ReactNode;

  if (debts.length > 0) {
    tint = "rgba(255,107,138,0.09)";
    body = (
      <View style={{ gap: 18 }}>
        {debts.map((s) => {
          const key = settleKey(s);
          const editing = isEditing(s);
          return (
            <View key={key} style={{ gap: 12 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Avatar name={s.to.name} seed={s.to.id} size="lg" decorative />
                <Text
                  maxFontSizeMultiplier={1.4}
                  style={[big, { flex: 1, color: t.ink.primary }]}
                >
                  You owe {s.to.name}{" "}
                  <Text style={{ color: t.money.owe, fontVariant: ["tabular-nums"] }}>
                    {headlineMoney(s.amount, currency)}
                  </Text>
                </Text>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {!!s.toUpi && (
                  <HeroAction
                    label="Pay via UPI"
                    tone={t.accent.cyan}
                    onPress={() => onUpi(s)}
                    disabled={payingKey !== null}
                    accessibilityLabel={`Pay ${s.to.name} via UPI`}
                  />
                )}
                <HeroAction
                  label={payingKey === key ? "Recording…" : editing ? "Close" : "Settle"}
                  tone={t.money.owed}
                  onPress={() => onSettle(s)}
                  disabled={payingKey !== null}
                  expanded={editing}
                  accessibilityLabel={
                    editing ? "Close the payment editor" : `Record a payment to ${s.to.name}`
                  }
                />
              </View>
              {editing ? editorFor(s) : null}
            </View>
          );
        })}
      </View>
    );
  } else if (net > 0.01) {
    tint = "rgba(92,242,181,0.08)";
    const from = credits.map((s) => s.from);
    body = (
      <View style={{ gap: 10 }}>
        <Text maxFontSizeMultiplier={1.4} style={[big, { color: t.ink.primary }]}>
          You're owed{" "}
          <Text style={{ color: t.money.owed, fontVariant: ["tabular-nums"] }}>
            {headlineMoney(net, currency)}
          </Text>
        </Text>
        {from.length > 0 && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <AvatarStack
              ring={t.bg}
              people={from.map((p) => ({ name: p.name, seed: p.id }))}
              max={4}
              size="sm"
            />
            <Text style={{ flex: 1, color: t.ink.secondary, fontSize: 13 }} numberOfLines={2}>
              from {joinNames(from.map((p) => p.name))}
            </Text>
          </View>
        )}
      </View>
    );
  } else if (net < -0.01) {
    // Owing with no plan row naming a creditor — rare, but say it plainly.
    tint = "rgba(255,107,138,0.09)";
    body = (
      <Text maxFontSizeMultiplier={1.4} style={[big, { color: t.ink.primary }]}>
        You owe{" "}
        <Text style={{ color: t.money.owe, fontVariant: ["tabular-nums"] }}>
          {headlineMoney(-net, currency)}
        </Text>
      </Text>
    );
  } else {
    body = (
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text maxFontSizeMultiplier={1.4} style={[big, { color: t.ink.primary }]}>
            All square
          </Text>
          <PartyPopper size={24} color={t.money.owed} strokeWidth={2} />
        </View>
        <Text style={{ color: t.ink.secondary, fontSize: 13 }}>
          {hasSpend
            ? "You don't owe anyone here, and nobody owes you."
            : "Add the first bill and Splitzy keeps score."}
        </Text>
      </View>
    );
  }

  return (
    <Glass radius={theme.radius.lg} tint={tint} style={{ padding: 18, gap: 12 }}>
      <Text
        accessibilityRole="header"
        style={{
          color: t.ink.muted,
          fontSize: 12,
          fontWeight: "700",
          letterSpacing: 1,
          textTransform: "uppercase",
        }}
      >
        Your position
      </Text>
      {body}
    </Glass>
  );
}
