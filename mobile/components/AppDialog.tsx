import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { Keyframe, useReducedMotion } from "react-native-reanimated";
import {
  dismissDialog,
  subscribeDialogs,
  type DialogButton,
  type DialogSpec,
} from "../lib/dialog";
import { haptic } from "../lib/haptics";
import { useTheme, type Theme } from "../lib/theme";
import { Glass } from "./glass";

import { Tap } from "./Tap";
/** The card settles in from slightly small, like a system alert. */
const ENTER = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.94 }] },
  100: { opacity: 1, transform: [{ scale: 1 }] },
}).duration(200);

type Tone = "primary" | "default" | "cancel" | "destructive";

/**
 * Pill colours per tone. Washes keep their text ≥ 4.5:1 on the dialog sheet
 * in both schemes; the primary pill is the brand gradient with white text.
 */
function toneColors(t: Theme, tone: Exclude<Tone, "primary">) {
  const light = t.scheme === "light";
  switch (tone) {
    case "cancel":
      return {
        bg: light ? "rgba(30,34,70,0.06)" : "rgba(255,255,255,0.08)",
        fg: t.ink.primary,
      };
    case "destructive":
      return {
        bg: light ? "rgba(190,18,60,0.10)" : "rgba(255,107,138,0.16)",
        fg: light ? "#be123c" : "#ff8aa3",
      };
    default:
      return {
        bg: light ? "rgba(79,70,229,0.10)" : "rgba(99,102,241,0.20)",
        fg: light ? "#4338ca" : "#c7d2fe",
      };
  }
}

function DialogAction({
  button,
  tone,
  onPress,
  stretch,
}: {
  button: DialogButton;
  tone: Tone;
  onPress: () => void;
  stretch: boolean;
}) {
  const t = useTheme();
  const colors = tone === "primary" ? null : toneColors(t, tone);
  return (
    <Tap
      onPress={() => {
        haptic.press();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={button.text}
      style={({ pressed }) => [
        styles.action,
        stretch ? styles.actionStretch : null,
        { backgroundColor: colors?.bg ?? "transparent", opacity: pressed ? 0.72 : 1 },
      ]}
    >
      {tone === "primary" ? (
        <LinearGradient
          colors={t.brandGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <Text
        numberOfLines={2}
        style={[
          styles.actionText,
          {
            color: colors?.fg ?? t.ink.onAccent,
            fontWeight: tone === "cancel" ? "600" : "700",
          },
        ]}
      >
        {button.text}
      </Text>
    </Tap>
  );
}

/**
 * The one dialog surface for the app — see lib/dialog.ts. Shows the head of
 * the queue; the next one appears as soon as this is dismissed.
 */
export function AppDialog() {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [queue, setQueue] = useState<DialogSpec[]>([]);
  useEffect(() => subscribeDialogs(setQueue), []);

  const current = queue[0];
  if (!current) return null;

  // Dismiss first, then run the handler — Alert's order, and it means a
  // handler that raises another dialog does not see this one still open.
  const press = (button: DialogButton) => {
    dismissDialog(current.id);
    void button.onPress?.();
  };

  // Hardware back and the backdrop act as the cancel button when there is
  // one, so a confirm flow's "no" path runs; otherwise they just close.
  const cancel = () => {
    const cancelButton = current.buttons.find((b) => b.style === "cancel");
    if (cancelButton) press(cancelButton);
    else dismissDialog(current.id);
  };

  // Two buttons sit in a row; three or more stack, as the platform does.
  const stacked = current.buttons.length > 2;
  // With one or two buttons, the last plain one is the primary action.
  let primary = -1;
  if (!stacked) {
    current.buttons.forEach((b, i) => {
      if ((b.style ?? "default") === "default") primary = i;
    });
  }
  const toneOf = (b: DialogButton, i: number): Tone =>
    i === primary ? "primary" : (b.style ?? "default");

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={cancel}
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: t.scrim }]}
        onPress={cancel}
        accessibilityRole="none"
      >
        <Animated.View
          key={current.id}
          entering={reduce ? undefined : ENTER}
          style={styles.cardWrap}
        >
          <Pressable
            onPress={() => undefined}
            accessibilityViewIsModal
            onAccessibilityEscape={cancel}
          >
            <Glass radius={t.radius.xl} style={[styles.card, { backgroundColor: t.glass.sheet }]}>
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: t.ink.primary }]}
              >
                {current.title}
              </Text>
              {current.message ? (
                <ScrollView style={styles.messageScroll}>
                  <Text style={[styles.message, { color: t.ink.secondary }]}>
                    {current.message}
                  </Text>
                </ScrollView>
              ) : null}
              <View style={stacked ? styles.actionsStacked : styles.actionsRow}>
                {current.buttons.map((button, i) => (
                  <DialogAction
                    key={`${i}-${button.text}`}
                    button={button}
                    tone={toneOf(button, i)}
                    stretch={!stacked}
                    onPress={() => press(button)}
                  />
                ))}
              </View>
            </Glass>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  cardWrap: { width: "100%", maxWidth: 360 },
  card: { padding: 22 },
  title: { fontSize: 18, fontWeight: "800", letterSpacing: -0.2 },
  messageScroll: { maxHeight: 320, marginTop: 8 },
  message: { fontSize: 15, lineHeight: 21 },
  actionsRow: { marginTop: 20, flexDirection: "row", gap: 10 },
  actionsStacked: { marginTop: 20, gap: 8 },
  action: {
    minHeight: 46,
    borderRadius: 999,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  actionStretch: { flex: 1 },
  actionText: { fontSize: 15, textAlign: "center" },
});
