import { useEffect } from "react";
import { StyleSheet, Text } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { Tap } from "../Tap";
import { haptic } from "../../lib/haptics";
import { Mic, Square } from "../../lib/icons";
import type { Theme } from "../../lib/theme";

/**
 * "Speak", beside "Paste" in the AI box: tap to say the entry, tap again to
 * stop. Same glass pill as the screen's other chips. While listening it turns
 * rose, the mic becomes a stop square, and the square pulses gently (still
 * under Reduce Motion).
 *
 * Only rendered where voice typing exists (lib/speech.ts voiceInputAvailable).
 */
export function VoiceChip({
  t,
  listening,
  disabled,
  onPress,
}: {
  t: Theme;
  listening: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const reduce = useReducedMotion();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (!listening || reduce) {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withTiming(0.35, { duration: 900, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
    return () => {
      cancelAnimation(pulse);
      pulse.value = 1;
    };
  }, [listening, reduce, pulse]);

  const glyphStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const rose = t.accent.rose;

  return (
    <Tap
      onPress={() => {
        // Starting: the tap is the cue. Stopping: the screen answers when the
        // microphone is actually off (iOS mutes haptics while it records).
        if (!listening) haptic.select();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={listening ? "Stop listening" : "Speak the entry"}
      accessibilityHint={
        listening
          ? "Keeps what was heard in the box for you to check"
          : "Listens, and types what you say into the box"
      }
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: listening ? `${rose}2e` : t.glass.fill,
          borderColor: listening ? `${rose}aa` : t.glass.stroke,
          borderTopColor: listening ? rose : t.glass.rim,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
      ]}
    >
      <Animated.View style={glyphStyle}>
        {listening ? (
          <Square size={13} color={rose} fill={rose} strokeWidth={2.25} />
        ) : (
          <Mic size={15} color={t.ink.secondary} strokeWidth={2.25} />
        )}
      </Animated.View>
      <Text
        numberOfLines={1}
        style={{
          color: listening ? t.ink.primary : t.ink.secondary,
          fontSize: 13,
          fontWeight: listening ? "700" : "500",
        }}
      >
        {listening ? "Stop" : "Speak"}
      </Text>
    </Tap>
  );
}

// The chip in app/add-expense.tsx, so Speak and Paste sit as a pair.
const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingLeft: 12,
    paddingRight: 14,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
});
