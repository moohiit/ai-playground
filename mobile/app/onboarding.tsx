import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Redirect, useRouter, type Href } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, {
  FadeIn,
  FadeInRight,
  FadeOutLeft,
  LinearTransition,
  useReducedMotion,
} from "react-native-reanimated";
import { useAuth } from "../lib/auth";
import { getPrefs, invalidatePrefs } from "../lib/prefs";
import { SUPPORTED_CURRENCIES, currencySymbol } from "../lib/currency";
import { haptic } from "../lib/haptics";
import { useTheme, type Theme } from "../lib/theme";
import { Coins, ReceiptText, Users, type LucideIcon } from "../lib/icons";
import { AppBackground, GradientButton } from "../components/ui";
import { Glass, GlassButton } from "../components/glass";
import { celebrate } from "../components/Celebrate";

// One flag per person on this phone. SecureStore keys allow only
// [A-Za-z0-9._-]; ids are hex, but the guard keeps a stray character from
// throwing.
const storageKey = (userId: string) => `onboarded_${userId.replace(/[^A-Za-z0-9._-]/g, "_")}`;

export async function hasSeenOnboarding(userId: string): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(storageKey(userId))) === "1";
  } catch {
    // An unreadable store must never trap someone in the intro.
    return true;
  }
}

export async function markOnboardingSeen(userId: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(storageKey(userId), "1");
  } catch {
    // Worst case the intro shows once more after the next sign-in.
  }
}

// Typed routes learn about this screen when `expo start` next regenerates
// .expo/types/router.d.ts; until then the literal is not in the list.
const ONBOARDING: Href = "/onboarding" as string as Href;

/** Where to land after signing in: the intro the first time, Home after that. */
export async function homeAfterSignIn(userId: string): Promise<Href> {
  return (await hasSeenOnboarding(userId)) ? "/dashboard" : ONBOARDING;
}

const CURRENCY_NAMES: Record<string, string> = {
  INR: "Indian rupee",
  USD: "US dollar",
  EUR: "Euro",
  GBP: "British pound",
  JPY: "Japanese yen",
  AUD: "Australian dollar",
  CAD: "Canadian dollar",
  SGD: "Singapore dollar",
  CHF: "Swiss franc",
  CNY: "Chinese yuan",
};

const STEPS = 3;

/**
 * First-run intro, once per person: base currency, the first expense, and
 * groups. Skippable from every step; finishing or skipping marks it seen.
 */
export default function OnboardingScreen() {
  const { user, loading, authFetch } = useAuth();
  const router = useRouter();
  const t = useTheme();
  const reduceMotion = useReducedMotion();

  const [step, setStep] = useState(0);
  const [base, setBase] = useState<string | null>(null);
  const [choice, setChoice] = useState("INR");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    getPrefs(authFetch).then((p) => {
      const current = p?.baseCurrency ?? "INR";
      setBase(current);
      setChoice(current);
    });
  }, [user, authFetch]);

  if (!loading && !user) return <Redirect href="/login" />;

  function go(next: number) {
    haptic.select();
    setError(null);
    setStep(next);
  }

  async function finish(dest: "/dashboard" | "/groups", completed: boolean) {
    if (user) await markOnboardingSeen(user.userId);
    router.replace(dest);
    if (completed) celebrate({ kind: "glow", message: "You're all set" });
  }

  async function saveCurrency() {
    if (saving) return;
    // Unchanged: nothing to write. (Prefs that failed to load mean the
    // server default, INR.)
    if (choice === (base ?? "INR")) return go(1);
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch("/api/projects/expense-tracker/prefs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseCurrency: choice }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't save that");
      // Every screen reads the base currency from the session cache.
      invalidatePrefs();
      setBase(choice);
      go(1);
    } catch (e) {
      haptic.warning();
      setError(e instanceof Error ? e.message : "Couldn't save that");
    } finally {
      setSaving(false);
    }
  }

  const entering = reduceMotion ? FadeIn.duration(150) : FadeInRight.duration(320);
  const exiting = reduceMotion ? undefined : FadeOutLeft.duration(160);

  return (
    <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
      <AppBackground />

      <View style={styles.topBar}>
        <View style={{ minWidth: 64 }}>
          {step > 0 && (
            <Pressable
              onPress={() => go(step - 1)}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={12}
              style={styles.topButton}
            >
              <Text style={{ color: t.ink.secondary, fontSize: 15, fontWeight: "600" }}>Back</Text>
            </Pressable>
          )}
        </View>
        <View
          accessible
          accessibilityLabel={`Step ${step + 1} of ${STEPS}`}
          style={{ flexDirection: "row", gap: 6 }}
        >
          {Array.from({ length: STEPS }, (_, i) => (
            <Animated.View
              key={i}
              layout={reduceMotion ? undefined : LinearTransition.springify().damping(18)}
              style={{
                height: 8,
                width: i === step ? 24 : 8,
                borderRadius: 4,
                backgroundColor: i === step ? t.accent.violet : t.glass.stroke,
              }}
            />
          ))}
        </View>
        <View style={{ minWidth: 64, alignItems: "flex-end" }}>
          <Pressable
            onPress={() => finish("/dashboard", false)}
            accessibilityRole="button"
            accessibilityLabel="Skip the introduction"
            hitSlop={12}
            style={styles.topButton}
          >
            <Text style={{ color: t.ink.secondary, fontSize: 15, fontWeight: "600" }}>Skip</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 20, gap: 20 }}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View key={step} entering={entering} exiting={exiting}>
          {step === 0 && (
            <StepCard
              t={t}
              icon={Coins}
              title="Pick your currency"
              text="Totals, budgets and reports use it. You can still add an expense in any currency — it's converted for you."
            >
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {SUPPORTED_CURRENCIES.map((c) => {
                  const on = choice === c;
                  return (
                    <Pressable
                      key={c}
                      onPress={() => {
                        if (!on) haptic.select();
                        setChoice(c);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${CURRENCY_NAMES[c] ?? c}, ${c}`}
                      style={[
                        styles.currencyTile,
                        {
                          backgroundColor: on ? `${t.accent.violet}2e` : t.glass.fill,
                          borderColor: on ? t.accent.violet : t.glass.stroke,
                        },
                      ]}
                    >
                      <Text style={{ color: t.ink.primary, fontSize: 20, fontWeight: "800" }}>
                        {currencySymbol(c).trim()}
                      </Text>
                      <View style={{ flexShrink: 1 }}>
                        <Text style={{ color: t.ink.primary, fontSize: 14, fontWeight: "700" }}>{c}</Text>
                        <Text numberOfLines={1} style={{ color: t.ink.muted, fontSize: 12 }}>
                          {CURRENCY_NAMES[c] ?? c}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              {error && (
                <Text accessibilityRole="alert" style={{ color: t.accent.rose, fontSize: 13 }}>
                  {error}
                </Text>
              )}
              <GradientButton label="Continue" onPress={saveCurrency} loading={saving} />
            </StepCard>
          )}

          {step === 1 && (
            <StepCard
              t={t}
              icon={ReceiptText}
              title="Add your first expense"
              text={
                "Tap + on any tab. Type it like a message — “250 coffee yesterday” — or punch in the amount and pick a category. Your recent ones come back as one-tap chips."
              }
            >
              <GradientButton
                label="Add an expense"
                onPress={() => {
                  router.push("/add-expense");
                  // Back from the add screen lands on the last step.
                  setStep(2);
                }}
              />
              <GlassButton label="Later" onPress={() => go(2)} />
            </StepCard>
          )}

          {step === 2 && (
            <StepCard
              t={t}
              icon={Users}
              title="Split with friends"
              text="Make a group for a trip, your flat or office lunches — or join one from an invite link. Splitzy keeps track of who owes whom, and settling up is one tap."
            >
              <GradientButton
                label="Create or join a group"
                onPress={() => finish("/groups", true)}
              />
              <GlassButton label="Go to Home" onPress={() => finish("/dashboard", true)} />
            </StepCard>
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StepCard({
  t,
  icon: Icon,
  title,
  text,
  children,
}: {
  t: Theme;
  icon: LucideIcon;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <Glass radius={t.radius.xl} style={{ padding: 24, gap: 18 }}>
      <View style={{ alignItems: "center", gap: 12 }}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.orb,
            { backgroundColor: `${t.accent.violet}22`, borderColor: `${t.accent.violet}55` },
          ]}
        >
          <Icon size={36} color={t.accent.violet} strokeWidth={1.75} />
        </View>
        <Text
          accessibilityRole="header"
          style={{ color: t.ink.primary, fontSize: 24, fontWeight: "800", textAlign: "center" }}
        >
          {title}
        </Text>
        <Text style={{ color: t.ink.secondary, fontSize: 15, lineHeight: 21, textAlign: "center" }}>
          {text}
        </Text>
      </View>
      {children}
    </Glass>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  topButton: { minHeight: 44, justifyContent: "center" },
  orb: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  currencyTile: {
    flexGrow: 1,
    flexBasis: "45%",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
});
