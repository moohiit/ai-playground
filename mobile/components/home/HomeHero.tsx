import { Pressable, StyleSheet, Text, View } from "react-native";
import { Glass } from "../glass";
import { Ring } from "../Ring";
import { AvatarStack } from "../Avatar";
import { headlineMoney } from "../../lib/format";
import { formatMoney } from "../../lib/currency";
import { haptic } from "../../lib/haptics";
import { theme, useTheme, darkTheme, lightTheme, type Theme } from "../../lib/theme";
import { ChevronRight, Sparkles } from "../../lib/icons";
import { useCountUp } from "../../lib/useCountUp";
import type { MyBalances } from "../../lib/types";

import { Tap } from "../Tap";
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * The one card at the top of Home: what this month has cost me, a ring for
 * spend against the overall budget (or, without one, how far through the
 * month we are), and who owes whom across every group.
 */
export function HomeHero({
  base,
  spent,
  budget,
  budgetSpent,
  owed,
  onOpenGroups,
  onOpenBudgets,
}: {
  base: string;
  /** My share of everything dated this month: personal in full, my split of group rows. */
  spent: number;
  /** The overall monthly budget, or null when none is set. */
  budget: number | null;
  /** What the budget counts — personal spending this month (forecast.monthToDate). */
  budgetSpent: number | null;
  owed: MyBalances | null;
  onOpenGroups: () => void;
  onOpenBudgets: () => void;
}) {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  const now = new Date();
  const day = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const hasBudget = budget != null && budget > 0;
  const counted = budgetSpent ?? spent;
  const fraction = hasBudget ? counted / budget : day / daysInMonth;
  const pct = Math.round(fraction * 100);
  const left = hasBudget ? budget - counted : 0;
  // The budget only counts personal spending; say so when group shares make
  // the headline bigger than what the ring measures.
  const groupShareOutside = hasBudget && budgetSpent != null && spent - budgetSpent > 0.5;

  return (
    <Glass radius={theme.radius.lg} tint="rgba(99,102,241,0.10)" style={{ padding: 20 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
        <Text accessibilityRole="header" style={styles.eyebrow}>
          This month
        </Text>
        <Text style={{ color: theme.ink.muted, fontSize: 12, fontWeight: "600" }}>
          {MONTHS[now.getMonth()]}
        </Text>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 18, marginTop: 14 }}>
        <Ring
          value={fraction}
          size={116}
          stroke={11}
          warnAt={hasBudget ? 0.85 : undefined}
          colors={hasBudget ? undefined : [theme.accent.violet, theme.accent.pink]}
          accessibilityLabel={
            hasBudget
              ? `Spent ${pct}% of your monthly budget`
              : `Day ${day} of ${daysInMonth} of the month`
          }
        >
          <Text maxFontSizeMultiplier={1.2} style={styles.ringFigure}>
            {hasBudget ? `${pct}%` : day}
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={styles.ringCaption}>
            {hasBudget ? "of budget" : `of ${daysInMonth} days`}
          </Text>
        </Ring>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.label}>Spent · my share</Text>
          <HeroFigure value={spent} base={base} />
          {hasBudget ? (
            <Text
              style={{
                marginTop: 4,
                fontSize: 13,
                fontWeight: "600",
                color: left >= 0 ? theme.money.owed : theme.money.owe,
              }}
            >
              {left >= 0
                ? `${headlineMoney(left, base)} left of ${headlineMoney(budget, base)}`
                : `${headlineMoney(-left, base)} over your ${headlineMoney(budget, base)} budget`}
            </Text>
          ) : (
            <>
              <Text style={{ marginTop: 4, fontSize: 13, color: theme.ink.secondary }}>
                No monthly budget yet
              </Text>
              <Tap
                accessibilityRole="button"
                accessibilityLabel="Set a monthly budget"
                onPress={() => {
                  haptic.press();
                  onOpenBudgets();
                }}
                hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
                style={({ pressed }) => ({
                  marginTop: 4,
                  alignSelf: "flex-start",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 2,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Text style={{ color: theme.accent.violet, fontSize: 13, fontWeight: "700" }}>Set one</Text>
                <ChevronRight size={14} color={theme.accent.violet} strokeWidth={2.5} />
              </Tap>
            </>
          )}
          {groupShareOutside ? (
            <Text style={{ marginTop: 3, fontSize: 11, color: theme.ink.muted }}>
              Budget counts personal spending
            </Text>
          ) : null}
        </View>
      </View>

      {owed ? <OweRow owed={owed} base={base} onPress={onOpenGroups} /> : null}
    </Glass>
  );
}

function OweRow({
  owed,
  base,
  onPress,
}: {
  owed: MyBalances;
  base: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  const square = owed.iOwe <= 0 && owed.owedToMe <= 0;
  const hasNotes = (owed.notes?.owedToMe ?? 0) > 0 || (owed.notes?.iOwe ?? 0) > 0;
  const g = owed.byGroup.length;
  const where = g > 0 ? `across ${g} ${g === 1 ? "group" : "groups"}${hasNotes ? " + notes" : ""}` : hasNotes ? "from money notes" : "";
  const label = square
    ? "You're all square with everyone. Open groups"
    : `You owe ${formatMoney(owed.iOwe, base)}, you're owed ${formatMoney(owed.owedToMe, base)}${where ? ` ${where}` : ""}. Open groups`;

  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptic.press();
        onPress();
      }}
      style={({ pressed }) => ({
        marginTop: 18,
        paddingTop: 14,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme.glass.stroke,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
        {square ? (
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Sparkles size={15} color={theme.money.owed} strokeWidth={2.25} />
            <Text style={{ flexShrink: 1, color: theme.ink.secondary, fontSize: 14, fontWeight: "600" }}>
              You're all square with everyone
            </Text>
          </View>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>You owe</Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.oweFigure, { color: owed.iOwe > 0 ? theme.money.owe : theme.ink.muted }]}
              >
                {formatMoney(owed.iOwe, base)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>You're owed</Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.oweFigure, { color: owed.owedToMe > 0 ? theme.money.owed : theme.ink.muted }]}
              >
                {formatMoney(owed.owedToMe, base)}
              </Text>
            </View>
          </>
        )}
        {owed.byPerson.length > 0 ? (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <AvatarStack
              people={owed.byPerson.map((p) => ({ name: p.name, seed: p.id }))}
              max={3}
              size="sm"
              ring="#15162a"
            />
          </View>
        ) : null}
        <ChevronRight size={20} color={theme.ink.muted} strokeWidth={2.25} />
      </View>
      {!square && where ? (
        <Text style={{ marginTop: 4, color: theme.ink.muted, fontSize: 11 }}>{where}</Text>
      ) : null}
    </Tap>
  );
}

/** The headline figure: whole rupees, counting up to its value with a soft glow. */
function HeroFigure({ value, base }: { value: number; base: string }) {
  const theme = useTheme();
  const shown = useCountUp(value);
  return (
    <Text
      accessibilityLabel={`${headlineMoney(value, base)} spent this month`}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      style={{
        marginTop: 2,
        color: theme.ink.primary,
        fontSize: 32,
        fontWeight: "800",
        letterSpacing: -0.5,
        textShadowColor: "rgba(139,124,255,0.55)",
        textShadowOffset: { width: 0, height: 0 },
        textShadowRadius: 18,
        fontVariant: ["tabular-nums"],
      }}
    >
      {headlineMoney(shown, base)}
    </Text>
  );
}

// Built once per appearance; components pick theirs with STYLES[theme.scheme].
const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    eyebrow: {
      color: theme.ink.secondary,
      fontSize: 12,
      fontWeight: "700",
      letterSpacing: 1.2,
      textTransform: "uppercase",
    },
    label: {
      color: theme.ink.secondary,
      fontSize: 11,
      fontWeight: "600",
      letterSpacing: 0.6,
      textTransform: "uppercase",
    },
    ringFigure: {
      color: theme.ink.primary,
      fontSize: 24,
      fontWeight: "800",
      fontVariant: ["tabular-nums"],
    },
    ringCaption: {
      color: theme.ink.secondary,
      fontSize: 11,
      fontWeight: "600",
      marginTop: 1,
    },
    oweFigure: {
      marginTop: 2,
      fontSize: 18,
      fontWeight: "800",
      fontVariant: ["tabular-nums"],
    },
  });
const STYLES = { dark: makeStyles(darkTheme), light: makeStyles(lightTheme) } as const;
