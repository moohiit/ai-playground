import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useReducedMotion,
} from "react-native-reanimated";
import { usePathname, useRouter, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { hasSeenOnboarding } from "../app/onboarding";
import { useAuth } from "../lib/auth";
import { haptic } from "../lib/haptics";
import { Sparkles } from "../lib/icons";
import { useTheme } from "../lib/theme";
import { WHATS_NEW, type WhatsNewItem } from "../lib/whatsNew";
import { Glass, GlassButton } from "./glass";
import { readMoment, writeMoment } from "./screens/celebrateOnce";
import { GradientButton } from "./ui";

// The last release whose notes this person has seen (or was spared), per
// account on this phone.
const seenKey = (userId: string) => `whats-new.${userId}`;

// Only Home shows it: never the sign-in or intro screens, and never on top
// of somewhere a notification, a shared message or an app shortcut opened.
const HOME = "/dashboard";
// Let Home land first; a sheet that arrives with the screen gets swiped away.
const SETTLE_MS = 700;
const RADIUS = 30;

/**
 * "What's new", once per release, for people who were already using
 * Splitzy. The notes live in lib/whatsNew.ts.
 *
 * Who counts as already using it: anyone still signed in from before this
 * launch, or signing back in on a phone where they have been through the
 * intro. Someone signing in for the first time on this phone gets the intro
 * (app/onboarding.tsx) instead, and the release is marked seen for them
 * without showing anything.
 *
 * Mounted once in the root layout, after the navigator. It is drawn in the
 * tree, not as a Modal: the app lock is a Modal, and iOS will not present
 * one while another is up, so this can never sit over the lock or stop it
 * appearing.
 */
export function WhatsNew() {
  const { user, loading } = useAuth();
  const userId = user?.userId ?? null;
  const pathname = usePathname();
  const router = useRouter();
  // Who the saved session belonged to when the app opened: undefined until
  // that has been checked, null when nobody was signed in.
  const signedInAtLaunch = useRef<string | null | undefined>(undefined);
  const [dueFor, setDueFor] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (signedInAtLaunch.current === undefined) signedInAtLaunch.current = userId;
    setDueFor(null);
    setOpen(false);
    if (!userId) return;
    let live = true;
    (async () => {
      if ((await readMoment(seenKey(userId))) === WHATS_NEW.release) return;
      const usedBefore =
        signedInAtLaunch.current === userId || (await hasSeenOnboarding(userId));
      if (!live) return;
      if (usedBefore) setDueFor(userId);
      // New on this phone: the intro covers it, so skip this release quietly.
      else void writeMoment(seenKey(userId), WHATS_NEW.release);
    })();
    return () => {
      live = false;
    };
  }, [loading, userId]);

  const ready = dueFor !== null && dueFor === userId && pathname === HOME;
  useEffect(() => {
    if (!ready || open) return;
    const timer = setTimeout(() => setOpen(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [ready, open]);

  const close = useCallback(
    (thenOpen?: Href) => {
      if (userId) void writeMoment(seenKey(userId), WHATS_NEW.release);
      setOpen(false);
      setDueFor(null);
      if (thenOpen) router.push(thenOpen);
    },
    [userId, router]
  );

  // Android's back button closes the sheet instead of leaving the app.
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [open, close]);

  if (!open) return null;
  return <Sheet onClose={() => close()} onAction={() => close(WHATS_NEW.action.href)} />;
}

function Sheet({ onClose, onAction }: { onClose: () => void; onAction: () => void }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility("What's new in Splitzy");
  }, []);

  // Two siblings, each with its own exit, so both animate out when the
  // sheet closes.
  return (
    <>
      <Animated.View
        entering={FadeIn.duration(200)}
        exiting={FadeOut.duration(180)}
        style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close what's new"
          onPress={() => {
            haptic.select();
            onClose();
          }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <Animated.View
        entering={reduce ? FadeIn.duration(150) : SlideInDown.duration(340)}
        exiting={reduce ? FadeOut.duration(120) : SlideOutDown.duration(220)}
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center" }}
      >
        {/* The bottom corners sit below the screen edge, so only the top is rounded. */}
        <Glass
          radius={RADIUS}
          style={{
            width: "100%",
            maxWidth: 560,
            maxHeight: height * 0.9 + RADIUS,
            marginBottom: -RADIUS,
            paddingBottom: RADIUS + Math.max(insets.bottom, 12) + 4,
            backgroundColor: t.glass.sheet,
          }}
        >
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              alignSelf: "center",
              width: 38,
              height: 5,
              borderRadius: 3,
              marginTop: 8,
              backgroundColor: t.scheme === "light" ? "rgba(20,22,50,0.18)" : "rgba(255,255,255,0.22)",
            }}
          />

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingHorizontal: 20,
              paddingTop: 12,
              paddingBottom: 10,
            }}
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "rgba(139,124,255,0.16)",
                borderWidth: StyleSheet.hairlineWidth * 2,
                borderColor: "rgba(139,124,255,0.4)",
              }}
            >
              <Sparkles size={22} color={t.accent.violet} strokeWidth={2.25} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  color: t.ink.muted,
                  fontSize: 11,
                  fontWeight: "700",
                  letterSpacing: 0.9,
                  textTransform: "uppercase",
                }}
              >
                Splitzy {WHATS_NEW.release}
              </Text>
              <Text
                accessibilityRole="header"
                style={{ marginTop: 2, color: t.ink.primary, fontSize: 22, fontWeight: "800" }}
              >
                What's new
              </Text>
            </View>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 1 }}
            contentContainerStyle={{ gap: 14, paddingHorizontal: 20, paddingVertical: 6 }}
          >
            {WHATS_NEW.items.map((item) => (
              <Row key={item.title} item={item} />
            ))}
          </ScrollView>

          <View style={{ gap: 8, paddingHorizontal: 20, paddingTop: 16 }}>
            <GradientButton label={WHATS_NEW.action.label} onPress={onAction} />
            <GlassButton label="Got it" onPress={onClose} />
          </View>
        </Glass>
      </Animated.View>
    </>
  );
}

function Row({ item }: { item: WhatsNewItem }) {
  const t = useTheme();
  const Icon = item.icon;
  return (
    <View
      accessible
      accessibilityLabel={`${item.title}. ${item.text}`}
      style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "rgba(139,124,255,0.14)",
        }}
      >
        <Icon size={18} color={t.accent.violet} strokeWidth={2.25} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: t.ink.primary, fontSize: 15, fontWeight: "700", lineHeight: 20 }}>
          {item.title}
        </Text>
        <Text style={{ marginTop: 1, color: t.ink.secondary, fontSize: 13, lineHeight: 18 }}>
          {item.text}
        </Text>
      </View>
    </View>
  );
}
