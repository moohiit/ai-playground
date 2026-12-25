import { useWindowDimensions, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import { theme, useTheme } from "../lib/theme";

// Compact number formatter for axis/value labels
function shortFmt(n: number): string {
  if (n >= 1_00_000) return `${(n / 1_00_000).toFixed(1)}L`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

/**
 * Vertical SVG bar chart — wraps react-native-svg, no extra lib needed.
 * Each bar gets a gradient fill, a value label on top, and an x-axis label.
 */
export function BarChart({
  data,
  height = 180,
  gradFrom = "#22d3ee",
  gradTo = "#0891b2",
  gradId = "bc_grad",
  showValues = true,
  padding = 64, // horizontal padding consumed by parent (screen padding × 2)
  accessibilityLabel,
}: {
  data: { label: string; value: number }[];
  height?: number;
  gradFrom?: string;
  gradTo?: string;
  gradId?: string;
  showValues?: boolean;
  padding?: number;
  /** What the chart says, for screen readers; without it the chart is hidden from them. */
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const svgW = Math.max(width - padding, 200);
  const padL = 4;
  const padR = 4;
  const padT = showValues ? 22 : 8;
  const padB = 20;
  const chartH = height - padT - padB;
  const chartW = svgW - padL - padR;
  const n = data.length || 1;
  const max = Math.max(...data.map((d) => d.value), 1);
  const slotW = chartW / n;
  const barW = Math.max(slotW * 0.62, 6);
  // The busiest bar is drawn at full strength so the peak reads at a glance.
  const peak = data.reduce((best, d, i) => (d.value > (data[best]?.value ?? 0) ? i : best), 0);

  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? "yes" : "no-hide-descendants"}
      accessibilityElementsHidden={!accessibilityLabel}
    >
    <Svg width={svgW} height={height}>
      <Defs>
        <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={gradFrom} stopOpacity={0.7} />
          <Stop offset="100%" stopColor={gradTo} stopOpacity={0.28} />
        </LinearGradient>
        <LinearGradient id={`${gradId}_peak`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={gradFrom} stopOpacity={1} />
          <Stop offset="100%" stopColor={gradTo} stopOpacity={0.6} />
        </LinearGradient>
      </Defs>

      {/* baseline */}
      <Line
        x1={padL}
        y1={padT + chartH}
        x2={svgW - padR}
        y2={padT + chartH}
        stroke="rgba(255,255,255,0.10)"
        strokeWidth={1}
      />

      {data.map((d, i) => {
        const barH = Math.max(2, (d.value / max) * chartH);
        const x = padL + i * slotW + (slotW - barW) / 2;
        const y = padT + chartH - barH;
        const isPeak = i === peak && d.value > 0;
        return (
          <G key={i}>
            <Rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              fill={`url(#${isPeak ? `${gradId}_peak` : gradId})`}
              rx={Math.min(6, barW / 2)}
              ry={Math.min(6, barW / 2)}
            />
            {showValues && d.value > 0 && (
              <SvgText
                x={x + barW / 2}
                y={y - 5}
                textAnchor="middle"
                fontSize={10}
                fontWeight={isPeak ? "700" : "400"}
                fill={isPeak ? theme.ink.primary : theme.ink.secondary}
              >
                {shortFmt(d.value)}
              </SvgText>
            )}
            <SvgText
              x={x + barW / 2}
              y={padT + chartH + 14}
              textAnchor="middle"
              fontSize={10}
              fill={theme.ink.muted}
            >
              {d.label}
            </SvgText>
          </G>
        );
      })}
    </Svg>
    </View>
  );
}

/**
 * SVG line chart with gradient area fill — used for monthly trend.
 * Dots at each data point; no axes (labels are handled by the caller).
 */
export function LineChart({
  data,
  compare,
  height = 80,
  color = "#a78bfa",
  compareColor = "#34d399",
  gradId = "lc_area",
  padding = 64,
  accessibilityLabel,
}: {
  data: { value: number }[];
  // Optional second series drawn over the first, on the same scale — used to
  // put "my share" alongside the overall trend.
  compare?: { value: number }[];
  height?: number;
  color?: string;
  compareColor?: string;
  gradId?: string;
  padding?: number;
  /** What the chart says, for screen readers; without it the chart is hidden from them. */
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const svgW = Math.max(width - padding, 200);
  const padT = 8;
  const padB = 8;
  const padL = 8;
  const padR = 8;
  const chartH = height - padT - padB;
  const chartW = svgW - padL - padR;
  const n = data.length;
  if (n < 2) return null;

  // Both series share one scale — a separately-scaled second line would make
  // a small share look as tall as the total.
  const max = Math.max(
    ...data.map((d) => d.value),
    ...(compare ?? []).map((d) => d.value),
    1
  );
  const project = (values: { value: number }[]) =>
    values.map((d, i) => ({
      x: padL + (i / (n - 1)) * chartW,
      y: padT + (1 - d.value / max) * chartH,
    }));
  const pts = project(data);
  // Only draw the comparison when it lines up point-for-point with the first.
  const comparePts =
    compare && compare.length === n ? project(compare) : null;
  const comparePath = comparePts
    ? comparePts
        .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ")
    : null;

  const linePath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath = [
    linePath,
    `L${pts[n - 1].x.toFixed(1)},${(padT + chartH).toFixed(1)}`,
    `L${pts[0].x.toFixed(1)},${(padT + chartH).toFixed(1)}`,
    "Z",
  ].join(" ");

  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? "yes" : "no-hide-descendants"}
      accessibilityElementsHidden={!accessibilityLabel}
    >
    <Svg width={svgW} height={height}>
      <Defs>
        <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <Stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </LinearGradient>
      </Defs>
      <Path d={areaPath} fill={`url(#${gradId})`} />
      <Path
        d={linePath}
        stroke={color}
        strokeWidth={2}
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {pts.map((p, i) => (
        <Circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={i === n - 1 ? 4.5 : 3}
          fill={i === n - 1 ? theme.ink.primary : color}
          stroke={color}
          strokeWidth={i === n - 1 ? 2 : 0}
        />
      ))}
      {comparePath && (
        <Path
          d={comparePath}
          stroke={compareColor}
          strokeWidth={2}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {comparePts?.map((p, i) => (
        <Circle key={`c${i}`} cx={p.x} cy={p.y} r={3} fill={compareColor} />
      ))}
    </Svg>
    </View>
  );
}
