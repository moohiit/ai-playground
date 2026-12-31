import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../lib/auth";
import { deviceTimeZone, localISODate } from "../../lib/dates";
import { headlineMoney } from "../../lib/format";
import { haptic } from "../../lib/haptics";
import { useTheme, type Theme } from "../../lib/theme";
import { Glass, GlassButton } from "../glass";
import { Tap } from "../Tap";
import { readMoment, writeMoment } from "../screens/celebrateOnce";
import {
  ArrowDown,
  ArrowUp,
  Lightbulb,
  MessageCircle,
  Minus,
  Sparkles,
  X,
} from "../../lib/icons";

export type CheckinHighlight = {
  label: string;
  value: number;
  currency: string;
  change?: number;
  direction: "up" | "down" | "flat";
};

export type Checkin = {
  weekStart: string;
  headline: string;
  body: string;
  highlights: CheckinHighlight[];
  tip?: string;
  generatedAt: string;
};

const COACH_QUESTION = "Tell me more about last week's spending";
const dismissKey = (userId: string) => `checkin-dismissed.${userId}`;

// Home refocuses often; the check-in only changes once a week, so keep the
// answer for this user and day instead of asking the server every time.
let cache: { key: string; checkin: Checkin | null } | null = null;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14–20 Dec", or "28 Dec – 3 Jan" across a month. */
function weekLabel(weekStart: string): string {
  const [y, m, d] = weekStart.split("-").map(Number);
  if (!y || !m || !d) return "";
  const start = new Date(Date.UTC(y, m - 1, d));
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const sm = MONTHS[start.getUTCMonth()];
  const em = MONTHS[end.getUTCMonth()];
  return sm === em
    ? `${start.getUTCDate()}–${end.getUTCDate()} ${em}`
    : `${start.getUTCDate()} ${sm} – ${end.getUTCDate()} ${em}`;
}

function isCheckin(x: unknown): x is Checkin {
  const c = x as Checkin | null;
  return (
    !!c &&
    typeof c.weekStart === "string" &&
    typeof c.headline === "string" &&
    typeof c.body === "string" &&
    Array.isArray(c.highlights)
  );
}

/** "#rrggbb" + alpha → "rgba(…)". */
function wash(hex: string, alpha: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Spending going up is the one to watch; going down is good news. */
function toneFor(direction: CheckinHighlight["direction"], t: Theme): string {
  return direction === "up" ? t.accent.amber : direction === "down" ? t.money.owed : t.ink.muted;
}

/**
 * Last week in a few lines, written by the AI coach: a headline, a sentence
 * or two, up to three pills for what moved, and a tip. Fetches on its own so
 * it never holds up Home, renders nothing until it has something to say (and
 * on any error), and the X hides it until next week's arrives.
 */
export function CheckinCard() {
  const theme = useTheme();
  const router = useRouter();
  const { authFetch, user } = useAuth();
  const userId = user?.userId ?? null;
  const [checkin, setCheckin] = useState<Checkin | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      const today = localISODate();
      const key = `${userId}:${today}`;
      let live = true;

      const show = async (c: Checkin | null) => {
        if (!c) {
          if (live) setCheckin(null);
          return;
        }
        const dismissed = await readMoment(dismissKey(userId));
        if (live) setCheckin(dismissed === c.weekStart ? null : c);
      };

      if (cache?.key === key) {
        show(cache.checkin);
      } else {
        authFetch(
          `/api/projects/expense-tracker/checkin?today=${today}&tz=${encodeURIComponent(deviceTimeZone())}`
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (!d || !("checkin" in d)) return; // an error body: stay hidden
            const c = isCheckin(d.checkin) ? d.checkin : null;
            cache = { key, checkin: c };
            return show(c);
          })
          .catch(() => {});
      }
      return () => {
        live = false;
      };
    }, [authFetch, userId])
  );

  if (!checkin) return null;

  function dismiss() {
    if (!checkin || !userId) return;
    haptic.select();
    writeMoment(dismissKey(userId), checkin.weekStart);
    setCheckin(null);
  }

  function askCoach() {
    router.push({ pathname: "/more/coach", params: { q: COACH_QUESTION } });
  }

  const pills = checkin.highlights.slice(0, 3);

  return (
    <Animated.View entering={FadeInDown.duration(400)} exiting={FadeOut.duration(180)}>
      <Glass radius={theme.radius.lg} tint="rgba(139,124,255,0.10)" style={{ padding: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "rgba(139,124,255,0.16)",
              borderWidth: StyleSheet.hairlineWidth * 2,
              borderColor: "rgba(139,124,255,0.4)",
            }}
          >
            <Sparkles size={18} color={theme.accent.violet} strokeWidth={2.25} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={{
                color: theme.ink.muted,
                fontSize: 11,
                fontWeight: "700",
                letterSpacing: 0.9,
                textTransform: "uppercase",
              }}
            >
              Weekly check-in · {weekLabel(checkin.weekStart)}
            </Text>
            <Text
              accessibilityRole="header"
              style={{ marginTop: 3, color: theme.ink.primary, fontSize: 16, fontWeight: "700", lineHeight: 21 }}
            >
              {checkin.headline}
            </Text>
          </View>
          <Tap
            onPress={dismiss}
            accessibilityRole="button"
            accessibilityLabel="Hide this check-in until next week"
            hitSlop={8}
            style={({ pressed }) => ({
              width: 32,
              height: 32,
              marginTop: -4,
              marginRight: -4,
              borderRadius: 16,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: pressed ? theme.glass.fillStrong : "transparent",
            })}
          >
            <X size={16} color={theme.ink.muted} strokeWidth={2.5} />
          </Tap>
        </View>

        <Text style={{ marginTop: 10, color: theme.ink.secondary, fontSize: 14, lineHeight: 20 }}>
          {checkin.body}
        </Text>

        {pills.length > 0 ? (
          <View
            accessibilityLabel="Last week's numbers"
            style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}
          >
            {pills.map((h) => (
              <HighlightPill key={h.label} h={h} />
            ))}
          </View>
        ) : null}

        {checkin.tip ? (
          <View
            accessible
            accessibilityLabel={`Tip: ${checkin.tip}`}
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              gap: 8,
              marginTop: 12,
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderRadius: theme.radius.sm,
              backgroundColor: theme.glass.fill,
            }}
          >
            <Lightbulb size={15} color={theme.accent.amber} strokeWidth={2.25} style={{ marginTop: 2 }} />
            <Text style={{ flex: 1, color: theme.ink.secondary, fontSize: 13, lineHeight: 18 }}>
              {checkin.tip}
            </Text>
          </View>
        ) : null}

        <View style={{ flexDirection: "row", marginTop: 14 }}>
          <GlassButton
            size="sm"
            label="Ask coach"
            icon={<MessageCircle size={15} color={theme.accent.violet} strokeWidth={2.25} />}
            onPress={askCoach}
            accessibilityLabel="Ask the coach about last week"
          />
        </View>
      </Glass>
    </Animated.View>
  );
}

function HighlightPill({ h }: { h: CheckinHighlight }) {
  const theme = useTheme();
  const tone = toneFor(h.direction, theme);
  const Icon = h.direction === "up" ? ArrowUp : h.direction === "down" ? ArrowDown : Minus;
  const money = headlineMoney(h.value, h.currency);
  const change =
    h.change !== undefined && h.direction !== "flat" ? `${Math.abs(h.change)}%` : null;
  const spoken = [
    `${h.label}: ${money}`,
    h.direction === "flat"
      ? "about the same as the week before"
      : change
        ? `${h.direction} ${change} on the week before`
        : h.direction === "up"
          ? "none the week before"
          : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        maxWidth: "100%",
        minHeight: 30,
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: theme.radius.pill,
        backgroundColor: h.direction === "flat" ? theme.glass.fill : wash(tone, 0.12),
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: h.direction === "flat" ? theme.glass.stroke : wash(tone, 0.35),
      }}
    >
      <Icon size={13} color={tone} strokeWidth={2.5} />
      <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.ink.secondary, fontSize: 12 }}>
        {h.label}
      </Text>
      <Text style={{ color: theme.ink.primary, fontSize: 12, fontWeight: "700" }}>{money}</Text>
      {change ? (
        <Text style={{ color: tone, fontSize: 12, fontWeight: "700" }}>{change}</Text>
      ) : null}
    </View>
  );
}
