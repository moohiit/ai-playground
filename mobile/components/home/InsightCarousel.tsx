import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Carousel } from "../Carousel";
import { CategoryBadge } from "../CategoryBadge";
import { Glass } from "../glass";
import { formatMoney } from "../../lib/currency";
import { headlineMoney } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { theme, useTheme, darkTheme, lightTheme, type Theme } from "../../lib/theme";
import { Target, type LucideIcon } from "../../lib/icons";

import { Tap } from "../Tap";
export type Subscription = {
  key: string;
  description: string;
  category: string;
  cadence: "weekly" | "monthly" | "yearly";
  amount: number;
  occurrences: number;
  nextDate: string;
  priceChange: number | null;
};

export type Anomaly = {
  _id: string;
  description: string;
  category: string;
  amount: number;
  ratio: number;
};

export type Insights = { subscriptions: Subscription[]; anomalies: Anomaly[] };

export type InsightCardData =
  | { kind: "budget"; key: string }
  | { kind: "anomaly"; key: string; anomaly: Anomaly }
  | { kind: "subscription"; key: string; sub: Subscription };

const CADENCE: Record<Subscription["cadence"], string> = {
  weekly: "every week",
  monthly: "every month",
  yearly: "every year",
};

// "Home & Household" → "Home", so the action reads "Set a Home budget?".
const shortCategory = (c: string) => c.split(" & ")[0];

/** Which cards to show, most useful first. */
export function insightCards(insights: Insights | null, needsBudget: boolean): InsightCardData[] {
  const cards: InsightCardData[] = [];
  if (needsBudget) cards.push({ kind: "budget", key: "budget" });
  for (const a of insights?.anomalies.slice(0, 3) ?? [])
    cards.push({ kind: "anomaly", key: `a-${a._id}`, anomaly: a });
  for (const s of insights?.subscriptions.slice(0, 4) ?? [])
    cards.push({ kind: "subscription", key: `s-${s.key}`, sub: s });
  return cards;
}

/**
 * Insights as swipeable cards, each with one friendly next step: set a
 * budget, or track a subscription as a recurring rule.
 */
export function InsightCarousel({
  cards,
  base,
  monthSpent,
  trackingKey,
  onTrack,
  onOpenBudgets,
}: {
  cards: InsightCardData[];
  base: string;
  /** Personal spend so far this month, for the budget nudge. */
  monthSpent: number;
  trackingKey: string | null;
  onTrack: (s: Subscription) => void;
  onOpenBudgets: () => void;
}) {
  const theme = useTheme();
  const styles = STYLES[theme.scheme];
  if (cards.length === 0) return null;
  return (
    <View>
      <Text accessibilityRole="header" style={styles.section}>
        For you
      </Text>
      <Carousel
        data={cards}
        keyExtractor={(c) => c.key}
        accessibilityLabel="Insights"
        inset={16}
        style={{ marginHorizontal: -16 }}
        renderItem={(card) => {
          if (card.kind === "budget") {
            return (
              <InsightCard
                tone={theme.accent.violet}
                icon={<IconBadge icon={Target} tone={theme.accent.violet} />}
                eyebrow="A small tip"
                title="Give your month a budget"
                body={
                  monthSpent > 0
                    ? `You've spent ${headlineMoney(monthSpent, base)} on yourself so far. Set a monthly limit and the ring above becomes your progress bar.`
                    : "Set a monthly limit and the ring above becomes your progress bar."
                }
                action={{ label: "Set a budget", onPress: onOpenBudgets }}
              />
            );
          }
          if (card.kind === "anomaly") {
            const a = card.anomaly;
            return (
              <InsightCard
                tone={theme.accent.amber}
                icon={<CategoryBadge category={a.category} size="md" />}
                eyebrow="Bigger than usual"
                title={a.description}
                body={`${formatMoney(a.amount, base)} is about ${a.ratio.toFixed(1)}× what you usually spend on ${a.category}.`}
                action={{ label: `Set a ${shortCategory(a.category)} budget?`, onPress: onOpenBudgets }}
              />
            );
          }
          const s = card.sub;
          const busy = trackingKey === s.key;
          const change =
            s.priceChange != null && s.priceChange !== 0
              ? ` It went ${s.priceChange > 0 ? "up" : "down"} by ${formatMoney(Math.abs(s.priceChange), base)} last time.`
              : "";
          return (
            <InsightCard
              tone={theme.accent.cyan}
              icon={<CategoryBadge category={s.category} size="md" />}
              eyebrow="Looks like a subscription"
              title={s.description}
              body={`${formatMoney(s.amount, base)} ${CADENCE[s.cadence]}, seen ${s.occurrences} times.${change}`}
              action={{
                label: busy ? "Tracking…" : "Track as recurring",
                onPress: () => onTrack(s),
                disabled: busy,
              }}
            />
          );
        }}
      />
    </View>
  );
}

/** A Lucide icon in a rounded tile tinted with `tone`, sized like CategoryBadge "md". */
function IconBadge({ icon: Icon, tone }: { icon: LucideIcon; tone: string }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 40,
        height: 40,
        borderRadius: 13,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: `${tone}26`,
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: `${tone}55`,
      }}
    >
      <Icon size={20} color={tone} strokeWidth={2} />
    </View>
  );
}

function InsightCard({
  tone,
  icon,
  eyebrow,
  title,
  body,
  action,
}: {
  tone: string;
  icon: ReactNode;
  eyebrow: string;
  title: string;
  body: string;
  action: { label: string; onPress: () => void; disabled?: boolean };
}) {
  const theme = useTheme();
  return (
    <Glass radius={theme.radius.lg} tint={`${tone}14`} style={{ flex: 1, padding: 16, minHeight: 176 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {icon}
        <View style={{ flex: 1 }}>
          <Text style={{ color: tone, fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase" }}>
            {eyebrow}
          </Text>
          <Text numberOfLines={1} style={{ marginTop: 2, color: theme.ink.primary, fontSize: 16, fontWeight: "700" }}>
            {title}
          </Text>
        </View>
      </View>
      <Text
        style={{ flex: 1, marginTop: 10, color: theme.ink.secondary, fontSize: 13, lineHeight: 19 }}
      >
        {body}
      </Text>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={action.label}
        accessibilityState={{ disabled: !!action.disabled, busy: !!action.disabled }}
        disabled={action.disabled}
        onPress={() => {
          haptic.press();
          action.onPress();
        }}
        style={({ pressed }) => ({
          marginTop: 12,
          minHeight: 44,
          alignSelf: "flex-start",
          justifyContent: "center",
          paddingHorizontal: 16,
          borderRadius: theme.radius.pill,
          backgroundColor: `${tone}29`,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: `${tone}66`,
          opacity: action.disabled ? 0.55 : pressed ? 0.75 : 1,
        })}
      >
        <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "700" }}>{action.label}</Text>
      </Tap>
    </Glass>
  );
}

// Built once per appearance; components pick theirs with STYLES[theme.scheme].
const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    section: {
      marginBottom: 10,
      marginLeft: 4,
      color: theme.ink.primary,
      fontSize: 17,
      fontWeight: "700",
    },
  });
const STYLES = { dark: makeStyles(darkTheme), light: makeStyles(lightTheme) } as const;
