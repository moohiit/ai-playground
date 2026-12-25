import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import type { CoachCard } from "../../lib/coachStream";
import { formatMoney } from "../../lib/currency";
import { headlineMoney } from "../../lib/format";
import { useTheme } from "../../lib/theme";
import { Glass } from "../glass";

type StatCard = Extract<CoachCard, { kind: "stat" }>;
type BarsCard = Extract<CoachCard, { kind: "bars" }>;
type ListCard = Extract<CoachCard, { kind: "list" }>;

const MAX_ROWS = 8;

/** The numbers behind a reply: stat tiles first, then bar and list cards. */
export function CoachCards({ cards }: { cards: CoachCard[] }) {
  const reduce = useReducedMotion();
  if (cards.length === 0) return null;
  const stats = cards.filter((c): c is StatCard => c.kind === "stat");
  const rest = cards.filter((c): c is BarsCard | ListCard => c.kind !== "stat");
  return (
    <Animated.View entering={reduce ? undefined : FadeIn.duration(220)} style={{ gap: 8, width: "100%" }}>
      {stats.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {stats.map((c, i) => (
            <StatTile key={`${c.label}-${i}`} card={c} wide={stats.length % 2 === 1 && i === stats.length - 1} />
          ))}
        </View>
      ) : null}
      {rest.map((c, i) =>
        c.kind === "bars" ? <Bars key={`${c.title}-${i}`} card={c} /> : <List key={`${c.title}-${i}`} card={c} />
      )}
    </Animated.View>
  );
}

function StatTile({ card, wide }: { card: StatCard; wide: boolean }) {
  const theme = useTheme();
  const value = headlineMoney(card.value, card.currency);
  return (
    <Glass
      radius={theme.radius.md}
      style={{ flexBasis: wide ? "100%" : "47%", flexGrow: 1, paddingHorizontal: 14, paddingVertical: 12 }}
    >
      <View accessible accessibilityLabel={`${card.label}: ${value}${card.sub ? `. ${card.sub}` : ""}`}>
        <Text
          numberOfLines={1}
          style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase" }}
        >
          {card.label}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{ color: theme.ink.primary, fontSize: 20, fontWeight: "800", marginTop: 2, fontVariant: ["tabular-nums"] }}
        >
          {value}
        </Text>
        {card.sub ? (
          <Text numberOfLines={2} style={{ color: theme.ink.secondary, fontSize: 11, marginTop: 2 }}>
            {card.sub}
          </Text>
        ) : null}
      </View>
    </Glass>
  );
}

function CardFrame({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Glass radius={theme.radius.md} style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 10 }}>
      <Text style={{ color: theme.ink.secondary, fontSize: 12, fontWeight: "700" }}>{title}</Text>
      {children}
    </Glass>
  );
}

/** Horizontal bars scaled to the largest value; no chart library, just views. */
function Bars({ card }: { card: BarsCard }) {
  const theme = useTheme();
  const items = card.items.slice(0, MAX_ROWS);
  const max = Math.max(...items.map((it) => Math.abs(it.value)), 0);
  return (
    <CardFrame title={card.title}>
      {items.map((it, i) => {
        const pct = max > 0 ? Math.max(2, (Math.abs(it.value) / max) * 100) : 0;
        const value = headlineMoney(it.value, card.currency);
        return (
          <View key={`${it.label}-${i}`} accessible accessibilityLabel={`${it.label}: ${value}`} style={{ gap: 5 }}>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
              <Text numberOfLines={1} style={{ flex: 1, color: theme.ink.secondary, fontSize: 13 }}>
                {it.label}
              </Text>
              <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
                {value}
              </Text>
            </View>
            <View style={{ height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: theme.glass.fill }}>
              <View style={{ width: `${pct}%`, height: "100%", borderRadius: 4, overflow: "hidden" }}>
                <LinearGradient
                  colors={theme.brandGradient}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={StyleSheet.absoluteFill}
                />
              </View>
            </View>
          </View>
        );
      })}
    </CardFrame>
  );
}

function List({ card }: { card: ListCard }) {
  const theme = useTheme();
  const items = card.items.slice(0, MAX_ROWS);
  return (
    <CardFrame title={card.title}>
      <View>
        {items.map((it, i) => {
          const value = formatMoney(it.value, card.currency);
          return (
            <View
              key={`${it.label}-${i}`}
              accessible
              accessibilityLabel={`${it.label}${it.sub ? `, ${it.sub}` : ""}: ${value}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingVertical: 8,
                borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                borderTopColor: theme.glass.stroke,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 14 }}>
                  {it.label}
                </Text>
                {it.sub ? (
                  <Text numberOfLines={1} style={{ color: theme.ink.muted, fontSize: 11, marginTop: 1 }}>
                    {it.sub}
                  </Text>
                ) : null}
              </View>
              <Text style={{ color: theme.ink.primary, fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
                {value}
              </Text>
            </View>
          );
        })}
      </View>
    </CardFrame>
  );
}
