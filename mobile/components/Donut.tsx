import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";

export type DonutSlice = { value: number; color: string };

/**
 * Minimal donut chart built on react-native-svg — no extra chart lib needed.
 * Renders each slice as a stroked circle segment via strokeDasharray, with a
 * hairline gap between slices so neighbouring colours stay distinct.
 * Children (e.g. the total) sit in the hole. Decorative: pair it with a
 * legend that states the numbers.
 */
export function Donut({
  data,
  size = 170,
  strokeWidth = 22,
  gap = 2,
  children,
}: {
  data: DonutSlice[];
  size?: number;
  strokeWidth?: number;
  /** Space between slices, in px along the ring. */
  gap?: number;
  children?: ReactNode;
}) {
  const radius = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * radius;
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const visible = data.filter((d) => d.value > 0).length;
  const slack = visible > 1 ? gap : 0;
  let offset = 0;

  return (
    <View style={{ width: size, height: size }}>
      <Svg
        width={size}
        height={size}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <G rotation={-90} originX={size / 2} originY={size / 2}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={strokeWidth}
            fill="none"
          />
          {data.map((d, i) => {
            const full = (d.value / total) * circ;
            const dash = Math.max(0, full - slack);
            const seg = (
              <Circle
                key={i}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                stroke={d.color}
                strokeWidth={strokeWidth}
                fill="none"
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
              />
            );
            offset += full;
            return seg;
          })}
        </G>
      </Svg>
      {children ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}
