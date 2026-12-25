import "../global.css";
import { createElement, useEffect, useRef, type ComponentType } from "react";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Stack, usePathname, useRouter, type ErrorBoundaryProps } from "expo-router";
import { Platform, Pressable, Text, View } from "react-native";
import { cssInterop } from "nativewind";
import { useReducedMotion } from "react-native-reanimated";
import { installGlobalErrorHandler, reportError, setCurrentScreen } from "../lib/errorReporting";
import { StatusBar } from "expo-status-bar";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { AuthProvider, useAuth } from "../lib/auth";
import { useTheme } from "../lib/theme";
import { AppDialog } from "../components/AppDialog";
import { AppLock } from "../components/AppLock";
import { CelebrateHost } from "../components/Celebrate";
import { WhatsNew } from "../components/WhatsNew";
import { QuickActionsSetup } from "../lib/quickActions";
import { ShareIntake } from "../lib/shareIntent";
import { useInAppUpdates } from "../lib/inAppUpdates";
import { setupNotificationHandler, registerPushToken } from "../lib/push";
import { routeForNotification } from "../lib/notificationRoute";

// Initialize notification handler before any screen renders
setupNotificationHandler();

/**
 * Dynamic Type, with a ceiling.
 *
 * Text follows the phone's text-size setting, but stops growing at 1.35× so
 * fixed layouts (tab-sized buttons, money rows, the keypad) don't break at
 * the accessibility sizes.
 *
 * The usual `Text.defaultProps = { maxFontSizeMultiplier }` does nothing any
 * more: React 19 ignores defaultProps on function components, and Text and
 * TextInput have been function components since React Native 0.7x. And the
 * native side has no global default. So Text and TextInput are swapped,
 * before any screen renders, for thin wrappers that only fill in the cap;
 * anything a caller passes (its own cap, allowFontScaling={false}) still wins.
 *
 * - react-native's exports are lazy getters, and Metro's import transform
 *   keeps live bindings, so every `import { Text } from "react-native"`
 *   reads the wrapper at render time.
 * - NativeWind maps className through a registry keyed on the component, so
 *   each wrapper is registered with the same mapping NativeWind gives the
 *   original (react-native-css-interop/dist/runtime/components.js).
 * - Statics (TextInput.State, which the keyboard controller reads) are copied.
 *
 * Library code that captured Text before this ran (Animated.Text) keeps the
 * uncapped component; pass maxFontSizeMultiplier there by hand.
 */
const MAX_FONT_SCALE = 1.35;

function capFontScaling() {
  // The module object itself: an `import *` namespace would be a copy.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rn = require("react-native") as Record<string, unknown>;
  type Wrappable = ComponentType<Record<string, unknown>> & { fontScaleCapped?: boolean };

  for (const name of ["Text", "TextInput"] as const) {
    const Base = rn[name] as Wrappable | undefined;
    if (!Base || Base.fontScaleCapped) continue; // already wrapped (fast refresh)
    const Capped = ((props: Record<string, unknown>) =>
      createElement(Base, { maxFontSizeMultiplier: MAX_FONT_SCALE, ...props })) as Wrappable;
    Object.assign(Capped, Base, { displayName: name, fontScaleCapped: true });
    cssInterop(
      Capped,
      name === "TextInput"
        ? { className: { target: "style", nativeStyleToProp: { textAlign: true } } }
        : { className: "style" }
    );
    Object.defineProperty(rn, name, { configurable: true, enumerable: true, get: () => Capped });
  }
}

try {
  capFontScaling();
} catch {
  // Worst case text scales without a cap, as it did before.
}

function PushSetup() {
  const { user, loading, authFetch } = useAuth();
  const router = useRouter();
  // One navigation per tap: the cold-start read and the live listener can
  // both report the same response.
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (user) {
      registerPushToken(authFetch);
    }
  }, [user, authFetch]);

  useEffect(() => {
    // Same Expo Go guard as lib/push.ts — expo-notifications crashes on import
    // there, so it stays behind a lazy require.
    if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const N = require("expo-notifications") as typeof import("expo-notifications");
    // Wait for the session: every target screen needs a user, and routing
    // before auth settles would bounce through /login and lose the target.
    if (loading || !user) return;

    const open = (response: import("expo-notifications").NotificationResponse | null) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (handled.current === id) return;
      handled.current = id;
      const route = routeForNotification(response.notification.request.content.data);
      if (route) router.push(route);
    };

    // The tap that LAUNCHED the app is not delivered to the listener below —
    // it happened before any JS ran — so it is read once here, then cleared
    // so a later ordinary launch does not replay it.
    open(N.getLastNotificationResponse());
    N.clearLastNotificationResponse();

    const sub = N.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router, user, loading]);

  return null;
}

// Crashes are reported to Splitzy's own error log (lib/errorReporting.ts).
installGlobalErrorHandler();

/** Keeps the error reporter told which screen is showing. */
function ScreenTracker() {
  const path = usePathname();
  useEffect(() => {
    setCurrentScreen(path);
  }, [path]);
  return null;
}

/**
 * A screen that throws while rendering lands here instead of a white
 * screen: the error is reported, and the person can try again.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const t = useTheme();
  useEffect(() => {
    reportError(error, { fatal: false });
  }, [error]);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.bg, padding: 28 }}>
      <Text
        accessibilityRole="header"
        style={{ color: t.ink.primary, fontSize: 18, fontWeight: "700", textAlign: "center" }}
      >
        Something went wrong
      </Text>
      <Text style={{ color: t.ink.secondary, fontSize: 13, marginTop: 8, textAlign: "center" }}>
        It has been reported. Try again, and if it keeps happening, restart the app.
      </Text>
      <Pressable
        onPress={retry}
        accessibilityRole="button"
        style={{ marginTop: 20, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 28, backgroundColor: "#6366f1" }}
      >
        <Text style={{ color: "#fff", fontWeight: "700" }}>Try again</Text>
      </Pressable>
    </View>
  );
}

// Asks Play whether a newer build is live; see lib/inAppUpdates.ts.
function UpdateCheck() {
  useInAppUpdates();
  return null;
}

export default function RootLayout() {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  // Pushes slide the platform's own way; with Reduce Motion on, everything
  // cross-fades instead (Apple's guidance for sliding transitions).
  const push = reduceMotion ? "fade" : Platform.OS === "android" ? "slide_from_right" : "default";

  return (
    // Swipeable rows (components/SwipeRow.tsx) need the gesture root.
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardProvider>
        <AuthProvider>
          <PushSetup />
          <QuickActionsSetup />
          {/* Share to Splitzy (Android): lib/shareIntent.tsx. Nothing in Expo Go. */}
          <ShareIntake />
          <AppDialog />
          <UpdateCheck />
          <ScreenTracker />
          <AppLock />
          <StatusBar style="auto" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: t.bg },
              animation: push,
            }}
          >
            {/* Signing in and out swaps whole worlds: a cross-fade, not a slide. */}
            <Stack.Screen name="index" options={{ animation: "none" }} />
            <Stack.Screen name="login" options={{ animation: "fade" }} />
            <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
            <Stack.Screen name="onboarding" options={{ animation: "fade", gestureEnabled: false }} />
            {/*
              The add screen rises from the bottom like a sheet but is a push,
              not a native modal: AppLock and AppDialog are React Native Modals
              mounted here at the root, and iOS refuses to present them over a
              view controller that is already presenting one — the lock screen
              would silently fail to cover the form.
            */}
            <Stack.Screen
              name="add-expense"
              options={{
                animation: reduceMotion ? "fade" : "slide_from_bottom",
                animationDuration: 340,
              }}
            />
          </Stack>
          {/* After the navigator so it draws over it; in the tree, not a Modal, so the app lock always covers it. */}
          <WhatsNew />
          <CelebrateHost />
        </AuthProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
