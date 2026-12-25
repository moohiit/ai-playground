import { Text, View } from "react-native";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
import type { Summary } from "../lib/types";
import { Donut } from "./Donut";
import { BarChart, LineChart } from "./SvgCharts";
import { categoryColor, personalVsGroupSlices } from "../lib/colors";
import { formatMoney } from "../lib/currency";
import { formatDay } from "../lib/dates";
import { headlineMoney } from "../lib/format";
import { theme, useTheme } from "../lib/theme";
import { Avatar } from "./Avatar";
import { CategoryBadge } from "./CategoryBadge";
import { ProgressBar } from "./screens/ProgressBar";

import { Glass } from "./glass";
const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DOW_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Shared report renderer — stat tiles + SVG charts + tables.
 * Used by the main Reports tab and per-group GroupReportView.
 */
export function ReportBody({
  summary,
  baseCurrency = "INR",
}: {
  summary: Summary;
  baseCurrency?: string;
}) {
  const theme = useTheme();
  const fmt = (n: number) => formatMoney(n, baseCurrency);
  const big = (n: number) => headlineMoney(n, baseCurrency);

  const maxGroup = Math.max(...(summary.byGroup?.map((g) => g.total) ?? [0]), 1);
  const maxPayer = Math.max(...(summary.topPayers?.map((p) => p.total) ?? [0]), 1);
  const hasPayers = (summary.topPayers?.length ?? 0) > 0;

  // Chart data
  const dowData = (summary.byDayOfWeek ?? []).map((x) => ({
    label: DOW[x.day],
    value: x.total,
    day: x.day,
  }));
  const busiestDay = dowData.reduce<(typeof dowData)[number] | null>(
    (best, d) => (d.value > (best?.value ?? 0) ? d : best),
    null
  );
  const monthData = (summary.byMonth ?? []).map((m) => ({
    label: `${MONTHS[m.month - 1]} '${String(m.year).slice(2)}`,
    value: m.total,
    mine: m.myShare ?? 0,
    count: m.count,
    year: m.year,
    month: m.month,
  }));
  const maxMonth = Math.max(...monthData.map((m) => m.value), 1);
  const net = summary.netAmount ?? 0;
  const topCategory = summary.byCategory[0];

  return (
    <>
      {/* ── Stat tiles ── */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Stat label="Total spent" value={big(summary.totalAmount)} hint={`${summary.totalCount} ${summary.totalCount === 1 ? "entry" : "entries"}`} tone={theme.accent.violet} />
        <Stat label="My share" value={big(summary.myShare)} tone={theme.accent.cyan} />
        <Stat label="Paid by me" value={big(summary.paidByMe)} />
        <Stat label="Paid by others" value={big(summary.paidByOthers)} />
        <Stat
          label="Avg / day"
          value={big(summary.averagePerDay)}
          mine={big(summary.myAveragePerDay ?? 0)}
          hint={`over ${summary.daysCovered} ${summary.daysCovered === 1 ? "day" : "days"}`}
        />
        <Stat
          label="Avg / entry"
          value={big(summary.averagePerTransaction)}
          mine={big(summary.myAveragePerTransaction ?? 0)}
          hint={`${summary.myCount ?? 0} of ${summary.totalCount} include you`}
        />
        {(summary.incomeAmount ?? 0) > 0 && (
          <>
            <Stat label="Income" value={big(summary.incomeAmount)} hint={`${summary.incomeCount ?? 0} entries`} tone={theme.money.owed} money="owed" />
            <Stat
              label="Net flow"
              value={`${net > 0 ? "+" : ""}${big(net)}`}
              hint={net >= 0 ? "You kept more than you spent" : "Spent more than came in"}
              tone={net >= 0 ? theme.money.owed : theme.money.owe}
              money={net >= 0 ? "owed" : "owe"}
            />
          </>
        )}
      </View>

      {/* ── Largest expense ── */}
      {summary.largest && (
        <Panel title="Biggest single spend">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <CategoryBadge category={summary.largest.category} size="md" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
                {summary.largest.description}
              </Text>
              <Text numberOfLines={1} style={{ color: theme.ink.muted, fontSize: 12, marginTop: 2 }}>
                {summary.largest.category} · {summary.largest.paidBy} · {formatDay(summary.largest.date)}
              </Text>
            </View>
            <Text style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "700" }}>
              {fmt(summary.largest.amount)}
            </Text>
          </View>
        </Panel>
      )}

      {/* ── Top payers (group reports) ── */}
      {hasPayers && (
        <Panel title="Who paid the most">
          <View style={{ gap: 14 }}>
            {summary.topPayers!.map((p) => (
              <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Avatar name={p.name} seed={p.id} size="sm" decorative />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                    <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 13, fontWeight: "600" }}>
                      {p.name} <Text style={{ color: theme.ink.muted, fontWeight: "400" }}>· {p.count}</Text>
                    </Text>
                    <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>
                      {fmt(p.total)} · {((p.total / (summary.totalAmount || 1)) * 100).toFixed(0)}%
                    </Text>
                  </View>
                  <ProgressBar value={p.total / maxPayer} height={6} style={{ marginTop: 6 }} />
                </View>
              </View>
            ))}
          </View>
        </Panel>
      )}

      {/* ── Personal vs Group donut ── */}
      {!hasPayers && summary.personalTotal > 0 && summary.groupTotal > 0 && (
        <Panel title="Personal vs group">
          {/* The group slice is split into my share and what the other members
              carry — personal spend is mine by definition. */}
          <DonutWithLegend
            data={personalVsGroupSlices(summary)}
            fmt={fmt}
            centre={big(summary.personalTotal + summary.groupTotal)}
          />
        </Panel>
      )}

      {/* ── Top groups ── */}
      {!hasPayers && (summary.byGroup?.length ?? 0) > 0 && (
        <Panel title="Top groups">
          <View style={{ gap: 14 }}>
            {summary.byGroup.map((g) => (
              <View key={g.groupId}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                  <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 13, fontWeight: "600" }}>
                    {g.groupName}
                  </Text>
                  <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>
                    {fmt(g.total)}{" "}
                    <Text style={{ color: theme.accent.pink }}>({fmt(g.myShare)} yours)</Text>
                  </Text>
                </View>
                <ProgressBar value={g.total / maxGroup} height={6} colors={[theme.accent.indigo, theme.accent.pink]} style={{ marginTop: 6 }} />
              </View>
            ))}
          </View>
        </Panel>
      )}

      {/* ── Day of week — SVG bar chart ── */}
      {dowData.some((x) => x.value > 0) && (
        <Panel
          title="Spending by day of week"
          note={busiestDay ? `${DOW_LONG[busiestDay.day]}s are your biggest spending day.` : undefined}
        >
          <BarChart
            data={dowData}
            height={170}
            gradFrom={theme.accent.cyan}
            gradTo="#0891b2"
            gradId="dow_grad"
            accessibilityLabel={`Spending by day of week. ${dowData
              .map((d) => `${DOW_LONG[d.day]} ${fmt(d.value)}`)
              .join(", ")}`}
          />
        </Panel>
      )}

      {/* ── By category donut ── */}
      {summary.byCategory.length > 0 && (
        <Panel
          title="Where it went"
          note={
            topCategory && summary.totalAmount > 0
              ? `${topCategory.category} took ${Math.round((topCategory.total / summary.totalAmount) * 100)}% of the total.`
              : undefined
          }
        >
          <DonutWithLegend
            data={summary.byCategory.map((c) => ({
              label: c.category,
              value: c.total,
              color: categoryColor(c.category),
            }))}
            fmt={fmt}
            centre={big(summary.totalAmount)}
            categories
          />
        </Panel>
      )}

      {/* ── Monthly trend — line chart + rows ── */}
      {monthData.length > 0 && (
        <Panel title="Monthly trend">
          {monthData.length >= 2 && (
            <View style={{ marginBottom: 14 }}>
              <LineChart
                data={monthData}
                compare={monthData.map((m) => ({ value: m.mine }))}
                height={90}
                color="#a78bfa"
                compareColor={theme.money.owed}
                gradId="month_area"
                accessibilityLabel={`Monthly trend. ${monthData
                  .map((m) => `${MONTHS[m.month - 1]} ${m.year}: ${fmt(m.value)}, your share ${fmt(m.mine)}`)
                  .join("; ")}`}
              />
              <View style={{ marginTop: 8, flexDirection: "row", justifyContent: "center", gap: 16 }}>
                {[
                  { label: "Overall", color: "#a78bfa" },
                  { label: "My share", color: theme.money.owed },
                ].map((l) => (
                  <View key={l.label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: l.color }} />
                    <Text style={{ color: theme.ink.secondary, fontSize: 12 }}>{l.label}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
          <View style={{ gap: 12 }}>
            {monthData.map((m) => (
              <View key={`${m.year}-${m.month}`}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ color: theme.ink.secondary, fontSize: 13 }}>
                    {MONTHS[m.month - 1]} {m.year}
                  </Text>
                  <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "600" }}>
                    {fmt(m.value)}{" "}
                    <Text style={{ color: theme.ink.muted, fontWeight: "400" }}>({m.count})</Text>
                    {m.mine > 0 && m.mine < m.value ? (
                      <Text style={{ color: theme.money.owed, fontWeight: "500" }}> · {fmt(m.mine)} mine</Text>
                    ) : null}
                  </Text>
                </View>
                <ProgressBar value={m.value / maxMonth} height={6} colors={["#8b7cff", "#a78bfa"]} style={{ marginTop: 6 }} />
                {m.mine > 0 && m.mine < m.value && (
                  <ProgressBar value={m.mine / maxMonth} height={4} colors={[theme.money.owed, "#34d399"]} style={{ marginTop: 3 }} />
                )}
              </View>
            ))}
          </View>
        </Panel>
      )}

      {/* ── Category breakdown ── */}
      {summary.byCategory.length > 0 && (
        <Panel title="Category breakdown">
          <View style={{ gap: 14 }}>
            {summary.byCategory.map((c) => {
              const share = c.total / (summary.totalAmount || 1);
              const color = categoryColor(c.category);
              return (
                <View
                  key={c.category}
                  accessible
                  accessibilityLabel={`${c.category}, ${fmt(c.total)}, ${(share * 100).toFixed(1)} percent, ${c.count} ${c.count === 1 ? "entry" : "entries"}${
                    c.myShare > 0 && c.myShare < c.total ? `, ${fmt(c.myShare)} yours` : ""
                  }`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
                >
                  <CategoryBadge category={c.category} size="md" />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                      <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 13, fontWeight: "600" }}>
                        {c.category} <Text style={{ color: theme.ink.muted, fontWeight: "400" }}>· {c.count}</Text>
                      </Text>
                      <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "600" }}>{fmt(c.total)}</Text>
                    </View>
                    <ProgressBar value={share} height={6} colors={[`${color}99`, color]} style={{ marginTop: 6 }} />
                    <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
                      <Text style={{ color: theme.ink.muted, fontSize: 11 }}>{(share * 100).toFixed(1)}%</Text>
                      {c.myShare > 0 && c.myShare < c.total ? (
                        <Text style={{ color: theme.money.owed, fontSize: 11 }}>{fmt(c.myShare)} mine</Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        </Panel>
      )}
    </>
  );
}

/* ── Sub-components ─────────────────────────────────────── */

function DonutWithLegend({
  data,
  fmt,
  centre,
  categories,
}: {
  data: { label: string; value: number; color: string }[];
  fmt: (n: number) => string;
  /** The figure in the hole, e.g. the total. */
  centre?: string;
  /** Legend rows lead with the category icon rather than a dot. */
  categories?: boolean;
}) {
  const theme = useTheme();
  const slices = data.filter((d) => d.value > 0);
  if (slices.length === 0) {
    return <Text style={{ color: theme.ink.muted, fontSize: 12 }}>Nothing to chart yet</Text>;
  }
  const total = slices.reduce((s, d) => s + d.value, 0) || 1;
  return (
    <View style={{ alignItems: "center", gap: 16 }}>
      <Donut data={slices.map((d) => ({ value: d.value, color: d.color }))}>
        {centre ? (
          <View style={{ alignItems: "center" }}>
            <Text style={{ color: theme.ink.muted, fontSize: 11, fontWeight: "600" }}>Total</Text>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{ color: theme.ink.primary, fontSize: 18, fontWeight: "800", maxWidth: 110 }}
            >
              {centre}
            </Text>
          </View>
        ) : null}
      </Donut>
      <View style={{ width: "100%", gap: 8 }}>
        {slices.map((d) => (
          <View
            key={d.label}
            accessible
            accessibilityLabel={`${d.label}, ${fmt(d.value)}, ${Math.round((d.value / total) * 100)} percent`}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 28 }}
          >
            {categories ? (
              <CategoryBadge category={d.label} size="sm" />
            ) : (
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: d.color, marginHorizontal: 9 }} />
            )}
            <Text numberOfLines={1} style={{ flex: 1, color: theme.ink.secondary, fontSize: 13 }}>
              {d.label}
            </Text>
            <Text style={{ color: theme.ink.muted, fontSize: 12, minWidth: 34, textAlign: "right" }}>
              {Math.round((d.value / total) * 100)}%
            </Text>
            <Text style={{ color: theme.ink.primary, fontSize: 13, fontWeight: "600", minWidth: 84, textAlign: "right" }}>
              {fmt(d.value)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Stat({
  label,
  value,
  mine,
  hint,
  tone,
  money,
}: {
  label: string;
  value: string;
  // The same figure restricted to the viewer's own share, shown beneath.
  mine?: string;
  hint?: string;
  /** A soft wash through the tile. */
  tone?: string;
  /** Colours the figure as money coming in or going out. */
  money?: "owed" | "owe";
}) {
  const theme = useTheme();
  return (
    <Glass
      radius={theme.radius.lg}
      tint={tone ? `${tone}14` : undefined}
      style={{ flexBasis: "47%", flexGrow: 1, padding: 16 }}
    >
      <Text
        style={{
          color: theme.ink.muted,
          fontSize: 11,
          fontWeight: "700",
          letterSpacing: 0.9,
          textTransform: "uppercase",
        }}
      >
        {label}
      </Text>
      <Text
        adjustsFontSizeToFit
        numberOfLines={1}
        style={{
          marginTop: 4,
          fontSize: 22,
          fontWeight: "800",
          letterSpacing: -0.3,
          color: money ? theme.money[money] : theme.ink.primary,
        }}
      >
        {value}
      </Text>
      {mine !== undefined && (
        <View style={{ marginTop: 4, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.money.owed }} />
          <Text style={{ color: theme.money.owed, fontSize: 13, fontWeight: "700" }}>{mine}</Text>
          <Text style={{ color: theme.ink.muted, fontSize: 11 }}>mine</Text>
        </View>
      )}
      {hint && <Text style={{ marginTop: 3, color: theme.ink.muted, fontSize: 12 }}>{hint}</Text>}
    </Glass>
  );
}

function Panel({
  title,
  note,
  children,
}: {
  title: string;
  /** A one-line takeaway under the title. */
  note?: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  return (
    <Animated.View entering={reduce ? undefined : FadeInDown.duration(350)}>
      <Glass radius={theme.radius.lg} style={{ padding: 16 }}>
        <Text accessibilityRole="header" style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "700" }}>
          {title}
        </Text>
        {note ? (
          <Text style={{ color: theme.ink.secondary, fontSize: 12, marginTop: 2 }}>{note}</Text>
        ) : null}
        <View style={{ marginTop: 14 }}>{children}</View>
      </Glass>
    </Animated.View>
  );
}
