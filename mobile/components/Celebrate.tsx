import { useEffect, useId, useMemo, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { FullWindowOverlay } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { haptic } from "../lib/haptics";
import { PartyPopper, Sparkles, type LucideIcon } from "../lib/icons";
import { theme, useTheme } from "../lib/theme";
import { Glass } from "./glass";

/**
 * Small moments of delight — a group fully settled, a goal reached, a month
 * under budget. Call celebrate() from anywhere; <CelebrateHost />, mounted
 * once in the root layout, draws it over everything and never takes a tap.
 */
export type CelebrateOptions = {
  /** "confetti" (default) bursts from the top; "glow" is a quieter bloom. */
  kind?: "confetti" | "glow";
  /** Shown in a glass toast and announced to screen readers. */
  message?: string;
  /** The toast's icon; a party popper for confetti, sparkles for glow. */
  icon?: LucideIcon;
};

type Burst = { id: number; kind: "confetti" | "glow"; message?: string; icon?: LucideIcon };

let seq = 0;
const listeners = new Set<(burst: Burst) => void>();

export function celebrate(options: CelebrateOptions = {}) {
  haptic.success();
  const burst: Burst = {
    id: ++seq,
    kind: options.kind ?? "confetti",
    message: options.message,
    icon: options.icon,
  };
  for (const listener of listeners) listener(burst);
}

const DURATION = 1700;
const TOAST_MS = 2600;
const PIECES = 50;
const COLORS = [
  theme.accent.indigo,
  theme.accent.violet,
  theme.accent.cyan,
  theme.accent.pink,
  theme.accent.mint,
  theme.accent.amber,
  theme.accent.rose,
  "#ffffff",
];

type Piece = {
  x0: number;
  dx: number;
  burstY: number;
  fall: number;
  sway: number;
  swayFreq: number;
  rot0: number;
  spin: number;
  delay: number;
  span: number;
  w: number;
  h: number;
  round: boolean;
  color: string;
};

function makePieces(width: number, height: number): Piece[] {
  return Array.from({ length: PIECES }, (_, i) => {
    const spread = (Math.random() - 0.5) * 2;
    const size = 6 + Math.random() * 4;
    const round = i % 4 === 0;
    return {
      x0: width / 2 + (Math.random() - 0.5) * 60,
      dx: spread * width * (0.35 + Math.random() * 0.25),
      burstY: height * (0.06 + Math.random() * 0.16),
      fall: height * (0.6 + Math.random() * 0.45),
      sway: 6 + Math.random() * 16,
      swayFreq: 1 + Math.random() * 2.5,
      rot0: Math.random() * 360,
      spin: (Math.random() - 0.5) * 900,
      delay: Math.random() * 0.14,
      span: 0.72 + Math.random() * 0.14,
      w: size,
      h: round ? size : size * 1.7,
      round,
      color: COLORS[i % COLORS.length],
    };
  });
}

function ConfettiPiece({ piece, t }: { piece: Piece; t: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (t.value - piece.delay) / piece.span));
    // Flung out fast, then gravity takes over and it flutters down.
    const out = 1 - (1 - p) * (1 - p) * (1 - p);
    const x = piece.x0 + piece.dx * out + piece.sway * Math.sin(p * Math.PI * 2 * piece.swayFreq);
    const y = -20 + piece.burstY * out + piece.fall * p * p;
    return {
      opacity: p === 0 ? 0 : p > 0.75 ? (1 - p) / 0.25 : 1,
      transform: [
        { translateX: x },
        { translateY: y },
        { rotate: `${piece.rot0 + piece.spin * p}deg` },
        // A flat piece tumbling: its width flips as it turns.
        { scaleX: piece.round ? 1 : Math.cos(p * Math.PI * 3 * piece.swayFreq) },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: 0,
          top: 0,
          width: piece.w,
          height: piece.h,
          borderRadius: piece.round ? piece.w / 2 : 1.5,
          backgroundColor: piece.color,
        },
        style,
      ]}
    />
  );
}

function Confetti() {
  const { width, height } = useWindowDimensions();
  const pieces = useMemo(() => makePieces(width, height), [width, height]);
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: DURATION, easing: Easing.linear });
    return () => cancelAnimation(t);
  }, [t]);
  return (
    <>
      {pieces.map((p, i) => (
        <ConfettiPiece key={i} piece={p} t={t} />
      ))}
    </>
  );
}

function Glow() {
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const id = `celebrate-glow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const size = Math.max(width, height) * 0.9;
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: DURATION, easing: Easing.out(Easing.cubic) });
    return () => cancelAnimation(t);
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value < 0.3 ? t.value / 0.3 : 1 - (t.value - 0.3) / 0.7,
    transform: [{ scale: 0.4 + 0.8 * t.value }],
  }));
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          width: size,
          height: size,
          left: (width - size) / 2,
          top: height * 0.28 - size / 2,
        },
        style,
      ]}
    >
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={theme.accent.mint} stopOpacity={0.5} />
            <Stop offset="45%" stopColor={theme.accent.violet} stopOpacity={0.22} />
            <Stop offset="100%" stopColor={theme.accent.violet} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width={size} height={size} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

function Toast({ message, kind, icon }: { message: string; kind: Burst["kind"]; icon?: LucideIcon }) {
  const theme = useTheme();
  const Icon = icon ?? (kind === "confetti" ? PartyPopper : Sparkles);
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const shown = useSharedValue(0);
  useEffect(() => {
    // Reduced motion: a plain fade in and out, no slide.
    const enter = reduce ? withTiming(1, { duration: 180 }) : withSpring(1, theme.spring);
    shown.value = withSequence(
      enter,
      withDelay(TOAST_MS - 600, withTiming(0, { duration: 300 }))
    );
    return () => cancelAnimation(shown);
  }, [reduce, shown]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, shown.value),
    transform: reduce
      ? []
      : [{ translateY: (1 - shown.value) * -24 }, { scale: 0.94 + 0.06 * shown.value }],
  }));
  return (
    <Animated.View
      style={[
        { position: "absolute", top: insets.top + 10, left: 0, right: 0, alignItems: "center" },
        style,
      ]}
    >
      <Glass
        native
        radius={theme.radius.pill}
        tint="rgba(92,242,181,0.14)"
        style={{
          maxWidth: width - 32,
          paddingHorizontal: 18,
          paddingVertical: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Icon size={18} color={theme.money.owed} strokeWidth={2.25} />
        <Text
          numberOfLines={2}
          style={{ flexShrink: 1, color: theme.ink.primary, fontSize: 15, fontWeight: "700", textAlign: "center" }}
        >
          {message}
        </Text>
      </Glass>
    </Animated.View>
  );
}

/** Mount once, after the navigator, in the root layout. */
export function CelebrateHost() {
  const reduce = useReducedMotion();
  const [burst, setBurst] = useState<Burst | null>(null);

  useEffect(() => {
    const listener = (b: Burst) => setBurst(b);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!burst) return;
    if (burst.message) AccessibilityInfo.announceForAccessibility(burst.message);
    const done = setTimeout(
      () => setBurst((cur) => (cur?.id === burst.id ? null : cur)),
      Math.max(DURATION, burst.message ? TOAST_MS : 0) + 100
    );
    return () => clearTimeout(done);
  }, [burst]);

  if (!burst) return null;
  if (reduce && !burst.message) return null;

  // Keyed by burst so a second celebration restarts every animation.
  const layer = (
    <View
      key={burst.id}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {!reduce && burst.kind === "glow" ? <Glow /> : null}
      {!reduce && burst.kind === "confetti" ? <Confetti /> : null}
      {burst.message ? <Toast message={burst.message} kind={burst.kind} icon={burst.icon} /> : null}
    </View>
  );

  // iOS presents native sheets and modals above the root view, so the layer
  // goes in its own window overlay there. Android's native-stack screens
  // share the root view, so drawing after the navigator is enough.
  return Platform.OS === "ios" ? (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{layer}</FullWindowOverlay>
  ) : (
    layer
  );
}
