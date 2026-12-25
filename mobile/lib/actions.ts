import { ActionSheetIOS, Appearance, Platform } from "react-native";
import { showAlert } from "./dialog";
import { haptic } from "./haptics";

export type ActionOption = {
  label: string;
  destructive?: boolean;
  onPress: () => void;
};

/**
 * A long-press menu: the native action sheet on iOS, the app's own dialog
 * with stacked buttons on Android. A Cancel option is always added last.
 * Gives a light press haptic itself, so callers don't add one.
 */
export function showActions(title: string, options: ActionOption[], message?: string) {
  if (options.length === 0) return;
  haptic.press();

  if (Platform.OS === "ios") {
    const destructive = options
      .map((o, i) => (o.destructive ? i : -1))
      .filter((i) => i >= 0);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        options: [...options.map((o) => o.label), "Cancel"],
        cancelButtonIndex: options.length,
        destructiveButtonIndex: destructive.length > 0 ? destructive : undefined,
        // Match the phone's appearance (light mode follows the system).
        userInterfaceStyle: Appearance.getColorScheme() === "dark" ? "dark" : "light",
      },
      (index) => {
        if (index >= 0 && index < options.length) options[index].onPress();
      }
    );
    return;
  }

  showAlert(title, message, [
    ...options.map((o) => ({
      text: o.label,
      style: o.destructive ? ("destructive" as const) : ("default" as const),
      onPress: o.onPress,
    })),
    { text: "Cancel", style: "cancel" as const },
  ]);
}
