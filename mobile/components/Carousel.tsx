import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FlatList,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  withSpring,
} from "react-native-reanimated";
import { haptic } from "../lib/haptics";
import { theme, useTheme } from "../lib/theme";

function Dot({ active }: { active: boolean }) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const style = useAnimatedStyle(() => {
    const width = active ? 18 : 6;
    const opacity = active ? 1 : 0.35;
    return {
      width: reduce ? width : withSpring(width, theme.spring),
      opacity: reduce ? opacity : withSpring(opacity, theme.spring),
    };
    // No dependency list: on native Reanimated tracks the closure itself
    // and warns that a list is ignored.
  });
  return (
    <Animated.View
      style={[{ height: 6, borderRadius: 3, backgroundColor: theme.ink.primary }, style]}
    />
  );
}

/**
 * Horizontal cards that snap one at a time, with page dots underneath and a
 * light tick as each new card settles in. The next card peeks in from the
 * edge so it reads as swipeable. Screen readers can step pages with the
 * dots (swipe up / down on them).
 */
export function Carousel<T>({
  data,
  renderItem,
  keyExtractor,
  inset = 16,
  gap = 12,
  peek = 20,
  onIndexChange,
  showDots = true,
  accessibilityLabel = "Cards",
  style,
}: {
  data: readonly T[];
  renderItem: (item: T, index: number) => ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  /** Space before the first card and after the last. */
  inset?: number;
  gap?: number;
  /** How much of the next card shows at the edge. 0 for full-width pages. */
  peek?: number;
  onIndexChange?: (index: number) => void;
  showDots?: boolean;
  /** What the cards are, for the page announcement ("Insights, page 2 of 4"). */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const [width, setWidth] = useState(windowWidth);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const listRef = useRef<FlatList<T>>(null);

  const single = data.length <= 1;
  const itemWidth = Math.max(0, width - inset * 2 - (single ? 0 : peek));
  const interval = itemWidth + gap;

  // Data shrinking under the current page (e.g. an insight dismissed).
  useEffect(() => {
    if (index > 0 && index >= data.length) {
      const last = Math.max(0, data.length - 1);
      indexRef.current = last;
      setIndex(last);
    }
  }, [data.length, index]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (interval <= 0) return;
    const next = Math.min(
      data.length - 1,
      Math.max(0, Math.round(e.nativeEvent.contentOffset.x / interval))
    );
    if (next !== indexRef.current) {
      indexRef.current = next;
      setIndex(next);
      haptic.select();
      onIndexChange?.(next);
    }
  };

  const goTo = (i: number) => {
    const next = Math.min(data.length - 1, Math.max(0, i));
    listRef.current?.scrollToOffset({ offset: next * interval, animated: true });
  };

  const onDotsAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === "increment") goTo(indexRef.current + 1);
    if (e.nativeEvent.actionName === "decrement") goTo(indexRef.current - 1);
  };

  return (
    <View style={style} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <FlatList
        ref={listRef}
        horizontal
        data={data}
        keyExtractor={keyExtractor ?? ((_, i) => String(i))}
        renderItem={({ item, index: i }) => (
          <View style={{ width: itemWidth, marginRight: i === data.length - 1 ? 0 : gap }}>
            {renderItem(item, i)}
          </View>
        )}
        contentContainerStyle={{ paddingHorizontal: inset }}
        showsHorizontalScrollIndicator={false}
        snapToInterval={interval}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        scrollEnabled={!single}
        onScroll={onScroll}
        scrollEventThrottle={16}
      />
      {showDots && !single ? (
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={accessibilityLabel}
          accessibilityValue={{ text: `Page ${index + 1} of ${data.length}` }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={onDotsAction}
          style={{
            flexDirection: "row",
            justifyContent: "center",
            alignItems: "center",
            gap: 6,
            paddingTop: 12,
            minHeight: 30,
          }}
        >
          {data.map((_, i) => (
            <Dot key={i} active={i === index} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
