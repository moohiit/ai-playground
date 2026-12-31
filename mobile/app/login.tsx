import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from "react-native";
import Animated, { FadeIn, FadeInDown, useReducedMotion } from "react-native-reanimated";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { AuthApiError, useAuth } from "../lib/auth";
import { AppBackground, GradientButton, KeyboardAwareScreen } from "../components/ui";
import { Glass, GlassButton, GlassSegmented } from "../components/glass";
import { haptic } from "../lib/haptics";
import { useTheme } from "../lib/theme";
import { ArrowLeft, FlaskConical, HandCoins, MailCheck, type LucideIcon } from "../lib/icons";
import { apiUrl } from "../lib/api";
import { localISODate } from "../lib/dates";
import { homeAfterSignIn, markOnboardingSeen } from "./onboarding";

import { Tap } from "../components/Tap";
type Mode = "login" | "register";
type VerificationPrompt = { email: string; message: string };

export default function LoginScreen() {
  const { user, login, register, applyAuth } = useAuth();
  const router = useRouter();
  const t = useTheme();
  const reduceMotion = useReducedMotion();

  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [prompt, setPrompt] = useState<VerificationPrompt | null>(null);
  const [otp, setOtp] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  // Every way in from here (sign in, register, email code) ends with a
  // session; this is the one place that moves on — to the intro the first
  // time on this phone, Home after that. Only while this screen is in front:
  // a reset on the forgot-password screen above it moves on by itself.
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let cancelled = false;
      homeAfterSignIn(user.userId).then((dest) => {
        if (!cancelled) router.replace(dest);
      });
      return () => {
        cancelled = true;
      };
    }, [user, router])
  );

  function fail(message: string) {
    haptic.warning();
    setError(message);
  }

  async function handleSubmit() {
    setError(null);
    setPrompt(null);
    setLoading(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        const result = await register(name.trim(), email.trim(), password);
        if (result.kind !== "verified") {
          setPrompt({ email: result.email, message: result.message });
          setLoading(false);
        }
      }
    } catch (err) {
      if (err instanceof AuthApiError && err.code === "EMAIL_NOT_VERIFIED") {
        setOtp("");
        setInfo(null);
        setPrompt({
          email: err.email ?? email,
          message:
            "Your email isn't verified yet. Enter the 6-digit code we emailed you, or resend a new one.",
        });
      } else {
        fail(err instanceof Error ? err.message : "Something went wrong");
      }
      setLoading(false);
    }
  }

  // "Try the demo", as on the website: one tap, no form. The server makes a
  // private account with sample data (deleted after 24 hours) and answers
  // like a sign-in. What a demo account may not do is enforced there.
  async function handleTryDemo() {
    setError(null);
    setDemoError(null);
    setDemoLoading(true);
    try {
      const res = await fetch(apiUrl("/api/auth/demo"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The phone's own date, so the sample data is dated from its today.
        body: JSON.stringify({ today: localISODate() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        throw new Error(data.error ?? "Couldn't start the demo. Please try again.");
      }
      // The sample data is the tour: go straight to Home, not the intro.
      await markOnboardingSeen(data.user.id);
      await applyAuth(data.token, {
        userId: data.user.id,
        email: data.user.email,
        name: data.user.name,
      });
      // The focus effect above moves on once the session is set.
    } catch (err) {
      haptic.warning();
      setDemoError(err instanceof Error ? err.message : "Couldn't start the demo. Please try again.");
      setDemoLoading(false);
    }
  }

  async function handleVerifyOtp() {
    if (!prompt) return;
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) return fail("Enter the 6-digit code");
    setVerifying(true);
    try {
      const res = await fetch(apiUrl("/api/auth/verify-email-otp"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: prompt.email, otp: otp.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Verification failed");
      await applyAuth(data.token, {
        userId: data.user.id,
        email: data.user.email,
        name: data.user.name,
      });
    } catch (err) {
      fail(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setVerifying(false);
    }
  }

  async function handleResend() {
    if (!prompt) return;
    setError(null);
    setInfo(null);
    try {
      await fetch(apiUrl("/api/auth/resend-verification"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: prompt.email }),
      });
      setInfo("A new code has been sent to your email.");
    } catch {
      setInfo("Couldn't resend right now — try again shortly.");
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <AppBackground />

      <KeyboardAwareScreen
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 24 }}
      >
        <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(600)}>
          <AuthBrand
            subtitle={
              prompt
                ? "One last step"
                : mode === "login"
                  ? "Welcome back"
                  : "Split bills. Track spending. Stay friends."
            }
          />
        </Animated.View>

        <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(500).delay(80)}>
          <Glass radius={t.radius.xl} style={{ padding: 22, gap: 14 }}>
            {prompt ? (
              <>
                <View style={{ alignItems: "center", gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <MailCheck size={20} color={t.accent.violet} strokeWidth={2.25} />
                    <Text accessibilityRole="header" style={[styles.cardTitle, { color: t.ink.primary }]}>
                      Verify your email
                    </Text>
                  </View>
                  <Text style={{ color: t.ink.secondary, fontSize: 14, textAlign: "center" }}>
                    {prompt.message}
                  </Text>
                  <Text style={{ color: t.ink.muted, fontSize: 12 }}>Sent to {prompt.email}</Text>
                </View>

                <AuthField
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="6-digit code"
                  accessibilityLabel="Verification code"
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  maxLength={6}
                  returnKeyType="go"
                  onSubmitEditing={handleVerifyOtp}
                  inputStyle={{ textAlign: "center", fontSize: 22, letterSpacing: 8 }}
                />

                {info && <Notice tone="info" text={info} />}
                {error && <Notice tone="error" text={error} />}

                <GradientButton label="Verify & sign in" onPress={handleVerifyOtp} loading={verifying} />

                <TextLink label="Resend code" onPress={handleResend} />
                <TextLink
                  icon={ArrowLeft}
                  label="Back to sign in"
                  onPress={() => {
                    setPrompt(null);
                    setError(null);
                    setInfo(null);
                    setMode("login");
                  }}
                />
              </>
            ) : (
              <>
                <GlassSegmented
                  options={[
                    { id: "login", label: "Sign in" },
                    { id: "register", label: "Create account" },
                  ]}
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    setError(null);
                  }}
                />

                {mode === "register" && (
                  <AuthField
                    value={name}
                    onChangeText={setName}
                    placeholder="Full name"
                    accessibilityLabel="Full name"
                    autoComplete="name"
                    textContentType="name"
                    returnKeyType="next"
                    onSubmitEditing={() => emailRef.current?.focus()}
                    submitBehavior="submit"
                  />
                )}
                <AuthField
                  ref={emailRef}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="Email"
                  accessibilityLabel="Email"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  autoComplete="email"
                  textContentType={mode === "login" ? "username" : "emailAddress"}
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  submitBehavior="submit"
                />
                <AuthField
                  ref={passwordRef}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Password"
                  accessibilityLabel="Password"
                  secure
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  textContentType={mode === "login" ? "password" : "newPassword"}
                  returnKeyType="go"
                  onSubmitEditing={handleSubmit}
                />

                {error && <Notice tone="error" text={error} />}

                <GradientButton
                  label={mode === "login" ? "Sign in" : "Create account"}
                  onPress={handleSubmit}
                  loading={loading}
                />

                {mode === "login" && (
                  <TextLink label="Forgot password?" onPress={() => router.push("/forgot-password")} />
                )}

                <View style={[styles.divider, { backgroundColor: t.glass.stroke }]} />
                <GlassButton
                  size="lg"
                  label={demoLoading ? "Setting up your demo…" : "Try the demo"}
                  accessibilityLabel="Try the demo"
                  icon={
                    demoLoading ? (
                      <ActivityIndicator color={t.ink.primary} />
                    ) : (
                      <FlaskConical size={18} color={t.accent.violet} strokeWidth={2.25} />
                    )
                  }
                  disabled={demoLoading || loading}
                  onPress={handleTryDemo}
                />
                <Text style={{ color: t.ink.muted, fontSize: 12, textAlign: "center" }}>
                  No sign-up. You get sample data to play with; it is deleted after 24 hours.
                </Text>
                {demoError && <Notice tone="error" text={demoError} />}
              </>
            )}
          </Glass>
        </Animated.View>
      </KeyboardAwareScreen>
    </View>
  );
}

/** The brand mark over the auth card: a lit gradient tile, the name, a line. */
export function AuthBrand({ subtitle, icon: Icon = HandCoins }: { subtitle: string; icon?: LucideIcon }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 10 }}>
      <View style={styles.brandGlow}>
        <View style={styles.brandTile}>
          <LinearGradient
            colors={t.brandGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={["rgba(255,255,255,0.4)", "rgba(255,255,255,0)"]}
            locations={[0, 0.55]}
            style={StyleSheet.absoluteFill}
          />
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Icon size={32} color={t.ink.onAccent} strokeWidth={2} />
          </View>
        </View>
      </View>
      <Text accessibilityRole="header" style={{ color: t.ink.primary, fontSize: 30, fontWeight: "800", letterSpacing: -0.5 }}>
        Splitzy
      </Text>
      <Text style={{ color: t.ink.secondary, fontSize: 15, textAlign: "center" }}>{subtitle}</Text>
    </View>
  );
}

/**
 * A glass text field for the auth screens. `secure` adds a Show / Hide
 * toggle; the typed colour is pinned in style (NativeWind skips it on Android).
 */
export function AuthField({
  secure,
  inputStyle,
  ref,
  ...props
}: Omit<TextInputProps, "style"> & {
  secure?: boolean;
  inputStyle?: TextInputProps["style"];
  ref?: Ref<TextInputInstance>;
}) {
  const t = useTheme();
  const [hidden, setHidden] = useState(true);
  return (
    <View
      style={[
        styles.field,
        { backgroundColor: t.glass.fill, borderColor: t.glass.stroke, borderTopColor: t.glass.rim },
      ]}
    >
      <TextInput
        ref={ref}
        selectionColor={t.accent.indigo}
        keyboardAppearance={t.scheme}
        placeholderTextColor={t.ink.placeholder}
        secureTextEntry={secure ? hidden : props.secureTextEntry}
        {...props}
        style={[{ flex: 1, color: t.ink.primary, fontSize: 16, paddingVertical: 12 }, inputStyle]}
      />
      {secure && (
        <Pressable
          onPress={() => {
            haptic.select();
            setHidden((h) => !h);
          }}
          accessibilityRole="button"
          accessibilityLabel={hidden ? "Show password" : "Hide password"}
          hitSlop={8}
          style={{ minHeight: 44, justifyContent: "center", paddingLeft: 10 }}
        >
          <Text style={{ color: t.accent.violet, fontSize: 13, fontWeight: "700" }}>
            {hidden ? "Show" : "Hide"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** A tinted banner: rose for errors (announced), mint for good news. */
export function Notice({ tone, text }: { tone: "error" | "info"; text: string }) {
  const t = useTheme();
  const color = tone === "error" ? t.accent.rose : t.money.owed;
  // Android reads the live region by itself; VoiceOver has to be told.
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.notice, { borderColor: `${color}55`, backgroundColor: `${color}1a` }]}
    >
      <Text style={{ color, fontSize: 13, fontWeight: "600" }}>{text}</Text>
    </View>
  );
}

/** A quiet text button with a full 44pt target. */
export function TextLink({
  label,
  onPress,
  icon: Icon,
}: {
  label: string;
  onPress: () => void;
  /** A decorative Lucide icon before the label, e.g. a back arrow. */
  icon?: LucideIcon;
}) {
  const t = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.textLink, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {Icon ? <Icon size={15} color={t.ink.secondary} strokeWidth={2.25} /> : null}
        <Text style={{ color: t.ink.secondary, fontSize: 14, fontWeight: "600" }}>{label}</Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  cardTitle: { fontSize: 20, fontWeight: "800", textAlign: "center" },
  // The glow sits on a wrapper: iOS clips a shadow on a view that clips its content.
  brandGlow: {
    borderRadius: 22,
    shadowColor: "#7c3aed",
    shadowOpacity: 0.5,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  brandTile: {
    width: 68,
    height: 68,
    borderRadius: 22,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  notice: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  textLink: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  divider: { height: StyleSheet.hairlineWidth * 2, marginVertical: 2 },
});
