import { useRef, useState } from "react";
import { Text, View, type TextInputInstance } from "react-native";
import Animated, { FadeIn, FadeInDown, useReducedMotion } from "react-native-reanimated";
import { useRouter } from "expo-router";
import { useAuth } from "../lib/auth";
import { apiUrl } from "../lib/api";
import { haptic } from "../lib/haptics";
import { useTheme } from "../lib/theme";
import { ArrowLeft, KeyRound } from "../lib/icons";
import { AppBackground, GradientButton, KeyboardAwareScreen } from "../components/ui";
import { Glass } from "../components/glass";
import { AuthBrand, AuthField, Notice, TextLink } from "./login";
import { homeAfterSignIn } from "./onboarding";

type Stage = "email" | "code";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { applyAuth } = useAuth();
  const t = useTheme();
  const reduceMotion = useReducedMotion();

  const [stage, setStage] = useState<Stage>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  function fail(message: string) {
    haptic.warning();
    setError(message);
  }

  async function handleRequest() {
    setError(null);
    setInfo(null);
    if (!email.trim()) return fail("Enter your email");
    setLoading(true);
    try {
      const res = await fetch(apiUrl("/api/auth/password-reset/request"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Something went wrong");
      setInfo(data.message ?? "If that email exists, we sent a 6-digit code.");
      setStage("code");
    } catch (err) {
      fail(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify() {
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) return fail("Enter the 6-digit code");
    if (newPassword.length < 6) return fail("Password must be at least 6 characters");
    setLoading(true);
    try {
      const res = await fetch(apiUrl("/api/auth/password-reset/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          otp: otp.trim(),
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Reset failed");
      await applyAuth(data.token, {
        userId: data.user.id,
        email: data.user.email,
        name: data.user.name,
      });
      haptic.success();
      router.replace(await homeAfterSignIn(data.user.id));
    } catch (err) {
      fail(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <AppBackground />
      <KeyboardAwareScreen
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 24 }}
      >
        <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(500)}>
          <AuthBrand
            icon={KeyRound}
            subtitle={
              stage === "email"
                ? "Enter your email to get a reset code"
                : "Enter the code we emailed and a new password"
            }
          />
        </Animated.View>

        <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(450).delay(60)}>
          <Glass radius={t.radius.xl} style={{ padding: 22, gap: 14 }}>
            <Text
              accessibilityRole="header"
              style={{ color: t.ink.primary, fontSize: 20, fontWeight: "800", textAlign: "center" }}
            >
              Reset password
            </Text>

            {stage === "email" ? (
              <>
                <AuthField
                  value={email}
                  onChangeText={setEmail}
                  placeholder="Email"
                  accessibilityLabel="Email"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="go"
                  onSubmitEditing={handleRequest}
                />
                {error && <Notice tone="error" text={error} />}
                <GradientButton label="Send reset code" onPress={handleRequest} loading={loading} />
              </>
            ) : (
              <>
                {info && <Notice tone="info" text={info} />}
                <AuthField
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="6-digit code"
                  accessibilityLabel="Reset code"
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  maxLength={6}
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  submitBehavior="submit"
                  inputStyle={{ textAlign: "center", fontSize: 22, letterSpacing: 8 }}
                />
                <AuthField
                  ref={passwordRef}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="New password"
                  accessibilityLabel="New password"
                  secure
                  autoComplete="new-password"
                  textContentType="newPassword"
                  returnKeyType="go"
                  onSubmitEditing={handleVerify}
                />
                {error && <Notice tone="error" text={error} />}
                <GradientButton label="Reset & sign in" onPress={handleVerify} loading={loading} />
                <TextLink
                  label="Didn’t get a code? Try again"
                  onPress={() => {
                    setError(null);
                    setStage("email");
                  }}
                />
              </>
            )}

            <TextLink icon={ArrowLeft} label="Back to sign in" onPress={() => router.replace("/login")} />
          </Glass>
        </Animated.View>
      </KeyboardAwareScreen>
    </View>
  );
}
