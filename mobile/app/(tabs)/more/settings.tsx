import { useCallback, useState } from "react";
import { Image, Linking, Platform, Text, View, Switch } from "react-native";
import { showAlert } from "../../../lib/dialog";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { useAuth } from "../../../lib/auth";
import { invalidatePrefs } from "../../../lib/prefs";
import { WEB_BASE_URL } from "../../../lib/api";
import { AppBackground, Input, KeyboardAwareScreen } from "../../../components/ui";
import { SUPPORTED_CURRENCIES, currencySymbol } from "../../../lib/currency";
import { Glass, GlassSegmented } from "../../../components/glass";
import { Avatar } from "../../../components/Avatar";
import { EmptyState } from "../../../components/EmptyState";
import { SkeletonCard } from "../../../components/Skeleton";
import { HeaderButton, ScreenHeader } from "../../../components/screens/ScreenHeader";
import { ChoiceChip } from "../../../components/screens/ChoiceChip";
import { IconTile } from "../../../components/screens/IconTile";
import { FIELD_CLASS } from "../../../components/screens/SheetFrame";
import { haptic } from "../../../lib/haptics";
import { theme, useTheme } from "../../../lib/theme";
import {
  BadgeCheck,
  Bell,
  CalendarDays,
  Camera,
  Coins,
  ExternalLink,
  Globe,
  KeyRound,
  Lock,
  Smartphone,
  UserRound,
  WifiOff,
  type LucideIcon,
} from "../../../lib/icons";
import { biometricLabel, isAppLockEnabled, setAppLockEnabled, unlock } from "../../../lib/appLock";
const WEB_APP_URL = `${WEB_BASE_URL}/projects/expense-tracker`;

type Prefs = {
  baseCurrency: string;
  locale: string;
  weekStart: number;
  upiId?: string | null;
  /** Missing from servers that predate the weekly check-in. */
  weeklyCheckinPush?: boolean;
};
type Profile = {
  name: string;
  email: string;
  emailVerified: boolean;
  profilePhotoUrl: string | null;
};

export default function SettingsScreen() {
  const theme = useTheme();
  const { authFetch, user, logout, updateUserName, applyAuth } = useAuth();
  const router = useRouter();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingBase, setSavingBase] = useState(false);
  const [savingWeek, setSavingWeek] = useState(false);
  const [savingCheckin, setSavingCheckin] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Profile name editing
  const [name, setName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  // Change password
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      authFetch("/api/projects/expense-tracker/prefs")
        .then((r) => r.json())
        .then((d) => {
          setPrefs(d.prefs ?? null);
          setUpiText(d.prefs?.upiId ?? "");
        })
        .catch(() => {}),
      authFetch("/api/profile")
        .then((r) => r.json())
        .then((d) => {
          if (d.user) {
            setProfile(d.user);
            setName(d.user.name ?? "");
          }
        })
        .catch(() => {}),
    ]).finally(() => setLoading(false));
  }, [authFetch]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function patch(body: Record<string, unknown>): Promise<Prefs> {
    const res = await authFetch("/api/projects/expense-tracker/prefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Failed to save");
    return data.prefs as Prefs;
  }

  async function changeBase(next: string) {
    if (!prefs || next === prefs.baseCurrency) return;
    setSavingBase(true);
    setNote(null);
    const prev = prefs.baseCurrency;
    try {
      const updated = await patch({ baseCurrency: next });
      setPrefs(updated);
      // Every other screen reads the base currency from the session cache.
      invalidatePrefs();
      haptic.success();
      setNote(`Base set to ${next}. Existing entries re-converted from ${prev}.`);
    } catch {
      showAlert("Couldn't change base currency", "Please try again.");
    } finally {
      setSavingBase(false);
    }
  }

  // App lock (Face ID / fingerprint). `lockLabel` null = no enrolled biometrics.
  const [lockOn, setLockOn] = useState(false);
  const [lockLabel, setLockLabel] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      isAppLockEnabled().then(setLockOn);
      biometricLabel().then(setLockLabel);
    }, [])
  );
  async function toggleLock(next: boolean) {
    if (next) {
      if (!lockLabel) {
        showAlert(
          Platform.OS === "ios" ? "Set up Face ID first" : "Set up a fingerprint or face unlock first",
          "Add one in your phone's settings, then turn App lock on here."
        );
        return;
      }
      // Prove it works before relying on it.
      if (!(await unlock("Turn on App lock"))) return;
    }
    await setAppLockEnabled(next);
    setLockOn(next);
    haptic.select();
  }

  const [upiText, setUpiText] = useState("");
  const [savingUpi, setSavingUpi] = useState(false);
  async function saveUpi() {
    if (!prefs) return;
    const next = upiText.trim();
    if (next === (prefs.upiId ?? "")) return;
    setSavingUpi(true);
    try {
      const updated = await patch({ upiId: next || null });
      setPrefs(updated);
      setUpiText(updated.upiId ?? "");
      showAlert(next ? "UPI ID saved" : "UPI ID removed");
    } catch (e) {
      showAlert("Couldn't save", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setSavingUpi(false);
    }
  }

  async function changeWeek(next: 0 | 1) {
    if (!prefs || next === prefs.weekStart) return;
    setSavingWeek(true);
    try {
      setPrefs(await patch({ weekStart: next }));
    } catch {
      /* keep previous */
    } finally {
      setSavingWeek(false);
    }
  }

  async function toggleCheckinPush(next: boolean) {
    if (!prefs) return;
    haptic.select();
    setSavingCheckin(true);
    setPrefs({ ...prefs, weeklyCheckinPush: next });
    try {
      setPrefs(await patch({ weeklyCheckinPush: next }));
    } catch {
      setPrefs((p) => (p ? { ...p, weeklyCheckinPush: !next } : p));
      showAlert("Couldn't save", "Please try again.");
    } finally {
      setSavingCheckin(false);
    }
  }

  async function saveName() {
    const trimmed = name.trim();
    if (!trimmed || trimmed === profile?.name) return;
    setSavingName(true);
    try {
      const res = await authFetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to update name");
      const newName = data.user?.name ?? trimmed;
      setProfile((p) => (p ? { ...p, name: newName } : p));
      updateUserName(newName);
      showAlert("Saved", "Your name was updated.");
    } catch (e) {
      showAlert("Error", e instanceof Error ? e.message : "Failed to update name");
    } finally {
      setSavingName(false);
    }
  }

  async function pickPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showAlert("Permission needed", "Allow photo access to set a picture.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];

    setPhotoBusy(true);
    try {
      const form = new FormData();
      form.append("file", {
        uri: asset.uri,
        name: asset.fileName ?? "photo.jpg",
        type: asset.mimeType ?? "image/jpeg",
      } as unknown as Blob);
      const res = await authFetch("/api/profile/photo", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Upload failed");
      setProfile((p) => (p ? { ...p, profilePhotoUrl: data.profilePhotoUrl } : p));
    } catch (e) {
      showAlert("Error", e instanceof Error ? e.message : "Upload failed");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    setPhotoBusy(true);
    try {
      const res = await authFetch("/api/profile/photo", { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to remove photo");
      setProfile((p) => (p ? { ...p, profilePhotoUrl: null } : p));
    } catch (e) {
      showAlert("Error", e instanceof Error ? e.message : "Failed to remove photo");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function changePassword() {
    setPwMsg(null);
    if (!currentPw || !newPw) {
      setPwMsg({ ok: false, text: "Fill in both password fields." });
      return;
    }
    if (newPw.length < 6) {
      setPwMsg({ ok: false, text: "New password must be at least 6 characters." });
      return;
    }
    setSavingPw(true);
    try {
      const res = await authFetch("/api/profile/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to change password");
      // The server revokes all old sessions (tokenVersion bump) and returns a
      // fresh token — apply it so THIS device stays signed in.
      if (data.token && user) await applyAuth(data.token, user);
      setCurrentPw("");
      setNewPw("");
      setPwMsg({ ok: true, text: "Password changed. Other devices were signed out." });
    } catch (e) {
      setPwMsg({
        ok: false,
        text: e instanceof Error ? e.message : "Failed to change password",
      });
    } finally {
      setSavingPw(false);
    }
  }

  function confirmDeleteAccount() {
    showAlert(
      "Delete account",
      "This permanently deletes your account and all your data. Your personal expenses are deleted; groups you created pass to another member, or are deleted if no one else is in them. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await authFetch("/api/auth/account", { method: "DELETE" });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(data.error ?? "Failed to delete account");
              await logout();
              router.replace("/login");
            } catch (err) {
              showAlert(
                "Error",
                err instanceof Error ? err.message : "Failed to delete account"
              );
            }
          },
        },
      ]
    );
  }

  const nameUnchanged = !name.trim() || name.trim() === profile?.name;
  const upiUnchanged = upiText.trim() === (prefs?.upiId ?? "");
  const displayName = profile?.name ?? user?.name ?? "";

  return (
    <SafeAreaView className="flex-1" edges={["top"]}>
      <AppBackground />
      <ScreenHeader title="Settings" subtitle="Make Splitzy yours" onBack={() => router.back()} />

      {!prefs ? (
        loading ? (
          <View style={{ padding: 16, gap: 16 }}>
            <SkeletonCard lines={1} />
            <SkeletonCard lines={2} />
            <SkeletonCard lines={1} />
          </View>
        ) : (
          <EmptyState
            icon={WifiOff}
            title="Couldn't load your settings"
            text="Check your connection and try again."
            action={{ label: "Try again", onPress: load }}
            tone={theme.accent.cyan}
          />
        )
      ) : (
        <KeyboardAwareScreen contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 132, gap: 16 }}>
          {/* Profile */}
          <Glass radius={theme.radius.xl} tint="rgba(139,124,255,0.10)" style={{ padding: 18 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
              {profile?.profilePhotoUrl ? (
                <Image
                  source={{ uri: profile.profilePhotoUrl }}
                  accessibilityIgnoresInvertColors
                  accessibilityLabel="Your profile photo"
                  style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: theme.glass.rim }}
                />
              ) : (
                <Avatar name={displayName || "?"} seed={user?.userId} size="xl" decorative />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: theme.ink.primary, fontSize: 18, fontWeight: "700" }}>
                  {displayName}
                </Text>
                <Text numberOfLines={1} style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 2 }}>
                  {profile?.email ?? user?.email}
                </Text>
                {profile && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 }}>
                    {profile.emailVerified ? (
                      <BadgeCheck size={12} color={theme.money.owed} strokeWidth={2.5} />
                    ) : null}
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "700",
                        color: profile.emailVerified ? theme.money.owed : theme.accent.amber,
                      }}
                    >
                      {profile.emailVerified ? "Email verified" : "Email not verified yet"}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
              <HeaderButton
                compact
                label={photoBusy ? "Working…" : profile?.profilePhotoUrl ? "Change photo" : "Add photo"}
                icon={Camera}
                disabled={photoBusy}
                onPress={pickPhoto}
              />
              {profile?.profilePhotoUrl && !photoBusy && (
                <HeaderButton compact label="Remove" onPress={removePhoto} accessibilityLabel="Remove photo" />
              )}
            </View>

            <Text style={{ marginTop: 18, marginBottom: 6, color: theme.ink.muted, fontSize: 11, fontWeight: "700", letterSpacing: 0.9, textTransform: "uppercase" }}>
              Display name
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Input
                value={name}
                onChangeText={setName}
                placeholder="Your name"
                accessibilityLabel="Display name"
                className={`flex-1 ${FIELD_CLASS}`}
              />
              <HeaderButton
                label={savingName ? "…" : "Save"}
                prominent
                disabled={savingName || nameUnchanged}
                onPress={saveName}
                accessibilityLabel="Save name"
              />
            </View>
          </Glass>

          <Card
            icon={Coins}
            tone={theme.accent.cyan}
            title="Base currency"
            description="Every total and report is shown in this currency. Changing it re-converts all your existing entries at current rates."
          >
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <ChoiceChip
                  key={c}
                  label={`${currencySymbol(c)} ${c}`}
                  active={prefs.baseCurrency === c}
                  disabled={savingBase}
                  onPress={() => changeBase(c)}
                />
              ))}
            </View>
            {savingBase && (
              <Text style={{ marginTop: 10, color: theme.ink.secondary, fontSize: 12 }}>
                Re-converting your entries…
              </Text>
            )}
            {note && (
              <Glass radius={theme.radius.sm} tint="rgba(99,102,241,0.14)" style={{ marginTop: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
                <Text style={{ color: theme.ink.primary, fontSize: 12 }}>{note}</Text>
              </Glass>
            )}
          </Card>

          <Card icon={CalendarDays} tone={theme.accent.violet} title="Week starts on" description="Used by weekly views and reports.">
            <View style={{ opacity: savingWeek ? 0.5 : 1 }} pointerEvents={savingWeek ? "none" : "auto"}>
              <GlassSegmented
                options={[
                  { id: "1", label: "Monday" },
                  { id: "0", label: "Sunday" },
                ]}
                value={String(prefs.weekStart) as "0" | "1"}
                onChange={(id) => changeWeek(id === "1" ? 1 : 0)}
              />
            </View>
          </Card>

          <Card
            icon={Lock}
            tone={theme.money.owed}
            title="App lock"
            description={
              lockLabel
                ? `Ask for ${lockLabel} when Splitzy opens, and after 30 seconds away.`
                : Platform.OS === "ios"
                  ? "Needs Face ID or Touch ID set up on this phone."
                  : "Needs a fingerprint or face unlock set up on this phone."
            }
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
              <Text style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
                {lockOn ? "On" : "Off"}
              </Text>
              <Switch
                accessibilityLabel="App lock"
                value={lockOn}
                onValueChange={toggleLock}
                trackColor={{ true: theme.accent.indigo }}
              />
            </View>
          </Card>

          <Card
            icon={Bell}
            tone={theme.accent.violet}
            title="Weekly check-in"
            description="Every Monday morning, a short note from your AI coach about last week's spending. It still shows on Home either way."
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
              <Text style={{ color: theme.ink.primary, fontSize: 15, fontWeight: "600" }}>
                {(prefs.weeklyCheckinPush ?? true) ? "On" : "Off"}
              </Text>
              <Switch
                accessibilityLabel="Weekly check-in notification"
                value={prefs.weeklyCheckinPush ?? true}
                disabled={savingCheckin}
                onValueChange={toggleCheckinPush}
                trackColor={{ true: theme.accent.indigo }}
              />
            </View>
          </Card>

          <Card
            icon={Smartphone}
            tone={theme.accent.amber}
            title="UPI ID (optional)"
            description="Only people who owe you in a rupee group see it, on their Settle Up row, so they can pay you in one tap."
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Input
                value={upiText}
                onChangeText={setUpiText}
                onSubmitEditing={saveUpi}
                placeholder="name@okhdfcbank"
                accessibilityLabel="UPI ID"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                className={`flex-1 ${FIELD_CLASS}`}
              />
              <HeaderButton
                label={savingUpi ? "…" : "Save"}
                prominent
                disabled={savingUpi || upiUnchanged}
                onPress={saveUpi}
                accessibilityLabel="Save UPI ID"
              />
            </View>
          </Card>

          <Card
            icon={KeyRound}
            tone={theme.accent.pink}
            title="Change password"
            description="Enter your current password and a new one (at least 6 characters)."
          >
            <View style={{ gap: 10 }}>
              <Input
                value={currentPw}
                onChangeText={setCurrentPw}
                placeholder="Current password"
                accessibilityLabel="Current password"
                secureTextEntry
                className={FIELD_CLASS}
              />
              <Input
                value={newPw}
                onChangeText={setNewPw}
                placeholder="New password"
                accessibilityLabel="New password"
                secureTextEntry
                className={FIELD_CLASS}
              />
              {pwMsg && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={{ fontSize: 12, color: pwMsg.ok ? theme.money.owed : theme.money.owe }}
                >
                  {pwMsg.text}
                </Text>
              )}
              <View style={{ flexDirection: "row" }}>
                <HeaderButton
                  label={savingPw ? "Saving…" : "Update password"}
                  disabled={savingPw}
                  onPress={changePassword}
                />
              </View>
            </View>
          </Card>

          <Card
            icon={Globe}
            tone={theme.accent.indigo}
            title="Open on the web"
            description="Use the full Splitzy AI in your browser: same account, same data."
          >
            <View style={{ flexDirection: "row" }}>
              <HeaderButton label="Open web app" icon={ExternalLink} onPress={() => Linking.openURL(WEB_APP_URL)} />
            </View>
          </Card>

          <Card icon={UserRound} tone={theme.ink.muted} title="Account" description={user?.email ?? ""}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <HeaderButton label="Log out" onPress={logout} />
              <HeaderButton label="Delete account" tone={theme.money.owe} onPress={confirmDeleteAccount} />
            </View>
            <Text style={{ marginTop: 12, color: theme.ink.muted, fontSize: 11, lineHeight: 16 }}>
              Deleting your account permanently removes your personal expenses.
              Groups you created pass to another member, or are deleted if no one
              else is in them. This cannot be undone.
            </Text>
          </Card>
        </KeyboardAwareScreen>
      )}
    </SafeAreaView>
  );
}

function Card({
  icon,
  tone,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Glass radius={theme.radius.lg} style={{ padding: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconTile color={tone} size={36} icon={icon} />
        <Text accessibilityRole="header" style={{ flex: 1, color: theme.ink.primary, fontSize: 16, fontWeight: "700" }}>
          {title}
        </Text>
      </View>
      {description ? (
        <Text style={{ marginTop: 8, marginBottom: 12, color: theme.ink.secondary, fontSize: 12, lineHeight: 17 }}>
          {description}
        </Text>
      ) : (
        <View style={{ height: 12 }} />
      )}
      {children}
    </Glass>
  );
}
