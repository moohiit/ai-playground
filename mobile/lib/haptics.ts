import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/**
 * Light haptic vocabulary for the glass UI. Every call is fire-and-forget:
 * a device without a taptic engine (or the web) simply does nothing, and a
 * failed haptic must never surface as an error.
 */
const on = Platform.OS === "ios" || Platform.OS === "android";

export const haptic = {
  /** Selecting a tab, chip or option. */
  select: () => {
    if (on) Haptics.selectionAsync().catch(() => undefined);
  },
  /** Pressing a button. */
  press: () => {
    if (on) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  },
  /** Something saved or settled. */
  success: () => {
    if (on)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  },
  /** A refusal or validation error. */
  warning: () => {
    if (on)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
  },
};
