import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Modal, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useAuth } from "../lib/auth";
import { biometricLabel, isAppLockEnabled, reportAppLockShowing, unlock } from "../lib/appLock";
import { haptic } from "../lib/haptics";
import { useTheme } from "../lib/theme";
import { Lock } from "../lib/icons";
import { AppBackground } from "./ui";
import { Glass, GlassButton } from "./glass";

/** Away this long, and the app asks again when it comes back. */
const RELOCK_AFTER_MS = 30_000;

const BADGE = 92;
const GLOW = BADGE * 2;

/** The padlock in a glass circle, with a glow that breathes slowly. */
function LockBadge() {
  const t = useTheme();
  const reduce = useReducedMotion();
  const breathe = useSharedValue(0);

  useEffect(() => {
    if (reduce) return;
    breathe.value = withRepeat(
      withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
    return () => cancelAnimation(breathe);
  }, [reduce, breathe]);

  const glowStyle = useAnimatedStyle(() => ({
    opacity: 0.75 + 0.25 * breathe.value,
    transform: [{ scale: 0.94 + 0.08 * breathe.value }],
  }));

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: GLOW,
        height: GLOW,
        alignItems: "center",
        justifyContent: "center",
        marginVertical: -(GLOW - BADGE) / 2,
      }}
    >
      <Animated.View style={[{ position: "absolute", width: GLOW, height: GLOW }, glowStyle]}>
        <Svg width={GLOW} height={GLOW}>
          <Defs>
            <RadialGradient id={`lock-glow-${t.scheme}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={t.accent.violet} stopOpacity={t.scheme === "light" ? 0.3 : 0.5} />
              <Stop offset="55%" stopColor={t.accent.indigo} stopOpacity={0.12} />
              <Stop offset="100%" stopColor={t.accent.indigo} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width={GLOW} height={GLOW} fill={`url(#lock-glow-${t.scheme})`} />
        </Svg>
      </Animated.View>
      <Glass
        native
        radius={BADGE / 2}
        style={{ width: BADGE, height: BADGE, alignItems: "center", justifyContent: "center" }}
      >
        <Lock size={38} color={t.accent.violet} strokeWidth={1.75} />
      </Glass>
    </View>
  );
}

/**
 * Covers the app until Face ID / fingerprint succeeds — at launch, and after
 * it has been in the background for 30s. Only for a signed-in user who
 * turned the lock on in Settings. A Modal, so it also covers the native tab
 * bar.
 */
export function AppLock() {
  const { user } = useAuth();
  const t = useTheme();
  const [locked, setLocked] = useState(false);
  // What this phone unlocks with, for the line under the title.
  const [method, setMethod] = useState<string | null>(null);
  useEffect(() => {
    if (locked) biometricLabel().then(setMethod);
  }, [locked]);
  const busy = useRef(false);
  const backgroundedAt = useRef<number | null>(null);

  const tryUnlock = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const ok = await unlock();
    busy.current = false;
    if (ok) {
      haptic.success();
      setLocked(false);
    }
  }, []);

  // At launch (and after signing in).
  useEffect(() => {
    if (!user) {
      setLocked(false);
      return;
    }
    let live = true;
    isAppLockEnabled().then((on) => {
      if (live && on) setLocked(true);
    });
    return () => {
      live = false;
    };
  }, [user]);

  // Coming back after a while.
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "background") {
        backgroundedAt.current = Date.now();
        return;
      }
      if (state !== "active" || !user) return;
      const away = backgroundedAt.current ? Date.now() - backgroundedAt.current : 0;
      backgroundedAt.current = null;
      if (away >= RELOCK_AFTER_MS && (await isAppLockEnabled())) setLocked(true);
    });
    return () => sub.remove();
  }, [user]);

  // Ask straight away when the lock appears.
  useEffect(() => {
    if (locked) void tryUnlock();
  }, [locked, tryUnlock]);

  // Let the rest of the app know (lib/appLock.ts): a share from another app
  // waits for the lock to clear before it opens anything.
  useEffect(() => {
    reportAppLockShowing(locked);
    return () => reportAppLockShowing(false);
  }, [locked]);

  if (!locked) return null;
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      {/* The lock is its own page; its status bar follows the scheme. */}
      <StatusBar style={t.statusBar} />
      <View style={{ flex: 1 }} accessibilityViewIsModal>
        <AppBackground />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28 }}>
          <Glass
            radius={t.radius.xl}
            style={{ paddingHorizontal: 28, paddingVertical: 32, alignItems: "center", width: "100%", maxWidth: 360 }}
          >
            <LockBadge />
            <Text
              accessibilityRole="header"
              style={{
                color: t.ink.primary,
                fontSize: 22,
                fontWeight: "800",
                letterSpacing: -0.3,
                marginTop: 18,
                textAlign: "center",
              }}
            >
              Splitzy is locked
            </Text>
            <Text
              style={{
                color: t.ink.secondary,
                fontSize: 15,
                lineHeight: 21,
                marginTop: 6,
                textAlign: "center",
              }}
            >
              {method ? `Unlock with ${method} or your passcode.` : "Unlock with your passcode."}
            </Text>
            <View style={{ marginTop: 24, alignSelf: "stretch" }}>
              <GlassButton prominent size="lg" label="Unlock" onPress={tryUnlock} />
            </View>
          </Glass>
        </View>
      </View>
    </Modal>
  );
}
