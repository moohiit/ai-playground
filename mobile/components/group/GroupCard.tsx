import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import type { Group } from "../../lib/types";
import { relativeTime } from "../../lib/dates";
import { headlineMoney } from "../../lib/format";
import { theme, useTheme } from "../../lib/theme";
import { ChevronRight } from "../../lib/icons";
import { AvatarStack } from "../Avatar";
import { Glass } from "../glass";
import { Skeleton } from "../Skeleton";

/**
 * One group in the Groups tab: who is in it, how recently it was used and,
 * when the viewer has a balance there, what they owe or are owed — so the
 * card answers "am I owed here?" without opening it.
 */
export function GroupCard({
  group,
  net,
  currency,
  onPress,
}: {
  group: Group;
  /** The viewer's net in this group; undefined when the server sent none. */
  net?: number;
  currency: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const count = group.members.length;
  // undefined = an older API build that doesn't send the field; say nothing
  // rather than claim the group is empty.
  const activity =
    group.lastExpenseAt === undefined
      ? ""
      : group.lastExpenseAt
        ? ` · active ${relativeTime(group.lastExpenseAt)}`
        : " · no expenses yet";
  const owed = net !== undefined && net > 0.01;
  const owes = net !== undefined && net < -0.01;
  const standing = owed
    ? `You're owed ${headlineMoney(net!, currency)}`
    : owes
      ? `You owe ${headlineMoney(-net!, currency)}`
      : null;
  const tone = owed ? t.money.owed : t.money.owe;

  return (
    <Animated.View style={pressStyle}>
      <Pressable
        onPress={onPress}
        onPressIn={() => {
          if (!reduce) scale.value = withSpring(0.98, theme.spring);
        }}
        onPressOut={() => {
          scale.value = withSpring(1, theme.spring);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${group.name}, ${count} ${count === 1 ? "member" : "members"}${
          standing ? `, ${standing}` : ""
        }`}
        accessibilityHint="Opens the group"
      >
        <Glass radius={theme.radius.lg} style={{ padding: 16, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{ color: t.ink.primary, fontSize: 17, fontWeight: "700" }}
              >
                {group.name}
              </Text>
              {group.description ? (
                <Text numberOfLines={1} style={{ marginTop: 2, color: t.ink.muted, fontSize: 12 }}>
                  {group.description}
                </Text>
              ) : null}
            </View>
            <ChevronRight size={22} color={t.ink.muted} strokeWidth={2} />
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <AvatarStack
              ring={t.bg}
              people={group.members.map((m) => ({
                name: m.name,
                seed: m.userId,
                guest: m.isGuest,
              }))}
              max={4}
              size="sm"
            />
            <Text numberOfLines={1} style={{ flex: 1, color: t.ink.secondary, fontSize: 13 }}>
              {count} {count === 1 ? "member" : "members"}
              {activity}
            </Text>
          </View>

          {standing ? (
            <View
              style={{
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: theme.radius.pill,
                backgroundColor: `${tone}1f`,
                borderWidth: StyleSheet.hairlineWidth * 2,
                borderColor: `${tone}55`,
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone }} />
              <Text
                style={{ color: tone, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] }}
              >
                {standing}
              </Text>
            </View>
          ) : null}
        </Glass>
      </Pressable>
    </Animated.View>
  );
}

/** Placeholder group cards while the list loads. */
export function GroupCardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
      style={{ gap: 10 }}
    >
      {Array.from({ length: count }, (_, i) => (
        <Glass key={i} radius={theme.radius.lg} style={{ padding: 16, gap: 14 }}>
          <Skeleton width={i % 2 === 0 ? "52%" : "40%"} height={16} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flexDirection: "row" }}>
              {[0, 1, 2].map((j) => (
                <Skeleton
                  key={j}
                  width={28}
                  height={28}
                  radius={14}
                  style={{ marginLeft: j === 0 ? 0 : -9 }}
                />
              ))}
            </View>
            <Skeleton width="38%" height={11} />
          </View>
          <Skeleton width={120} height={24} radius={12} />
        </Glass>
      ))}
    </View>
  );
}
