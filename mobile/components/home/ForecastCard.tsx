import { StyleSheet, Text, View } from "react-native";
import { Glass } from "../glass";
import { headlineMoney } from "../../lib/format";
import { theme, useTheme } from "../../lib/theme";
import { TrendingUp } from "../../lib/icons";

export type Forecast = {
  projectedTotal: number;
  monthToDate: number;
  upcomingRecurring: number;
  overallBudget: number | null;
  projectedVsBudget: number | null;
  dailyRate?: number;
  remainingDays?: number;
};

/**
 * Where this month is heading, as one quiet line: the projected month-end
 * at today's pace, plus any recurring bills still to land. Secondary to the
 * hero, so it stays compact and only colours itself for a budget overshoot.
 */
export function ForecastCard({ forecast, base }: { forecast: Forecast; base: string }) {
  const theme = useTheme();
  const m = (n: number) => headlineMoney(n, base);
  const over = forecast.projectedVsBudget != null && forecast.projectedVsBudget > 0;
  const daily = forecast.dailyRate ?? 0;

  const pace = [
    `${m(forecast.monthToDate)} so far`,
    daily > 0 ? `about ${m(daily)} a day` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const budgetLine =
    forecast.overallBudget == null
      ? null
      : over
        ? `That's about ${m(forecast.projectedVsBudget!)} over your ${m(forecast.overallBudget)} budget — easing off a little would help.`
        : `Comfortably inside your ${m(forecast.overallBudget)} budget. Nice.`;

  const label = [
    `On pace for ${m(forecast.projectedTotal)} this month.`,
    `${pace}.`,
    forecast.upcomingRecurring > 0 ? `Plus ${m(forecast.upcomingRecurring)} in recurring bills still due.` : null,
    budgetLine,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Glass
      radius={theme.radius.md}
      tint={over ? "rgba(255,107,138,0.08)" : undefined}
      style={{ padding: 14 }}
    >
      <View accessible accessibilityLabel={label} style={{ flexDirection: "row", gap: 12 }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: over ? "rgba(255,107,138,0.16)" : "rgba(139,124,255,0.16)",
            borderWidth: StyleSheet.hairlineWidth * 2,
            borderColor: over ? "rgba(255,107,138,0.4)" : "rgba(139,124,255,0.4)",
          }}
        >
          <TrendingUp size={18} color={over ? theme.money.owe : theme.accent.violet} strokeWidth={2.25} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: theme.ink.primary, fontSize: 14, fontWeight: "600" }}>
            On pace for{" "}
            <Text style={{ fontWeight: "800", color: over ? theme.money.owe : theme.ink.primary }}>
              {m(forecast.projectedTotal)}
            </Text>{" "}
            this month
          </Text>
          <Text style={{ marginTop: 3, color: theme.ink.secondary, fontSize: 12 }}>{pace}</Text>
          {forecast.upcomingRecurring > 0 ? (
            <Text style={{ marginTop: 2, color: theme.ink.secondary, fontSize: 12 }}>
              + {m(forecast.upcomingRecurring)} in recurring bills still due
            </Text>
          ) : null}
          {budgetLine ? (
            <Text
              style={{
                marginTop: 6,
                fontSize: 12,
                fontWeight: "600",
                color: over ? theme.money.owe : theme.money.owed,
              }}
            >
              {budgetLine}
            </Text>
          ) : null}
        </View>
      </View>
    </Glass>
  );
}
