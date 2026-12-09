import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Modal, Text, View } from "react-native";
import { useAuth } from "../lib/auth";
import { isAppLockEnabled, unlock } from "../lib/appLock";
import { haptic } from "../lib/haptics";
import { theme } from "../lib/theme";
import { AppBackground } from "./ui";
import { Glass, GlassButton } from "./glass";

/** Away this long, and the app asks again when it comes back. */
const RELOCK_AFTER_MS = 30_000;

/**
 * Covers the app until Face ID / fingerprint succeeds — at launch, and after
 * it has been in the background for 30s. Only for a signed-in user who
 * turned the lock on in Settings. A Modal, so it also covers the native tab
 * bar.
 */
export function AppLock() {
  const { user } = useAuth();
  const [locked, setLocked] = useState(false);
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

  if (!locked) return null;
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      <View style={{ flex: 1 }}>
        <AppBackground />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28 }}>
          <Glass radius={theme.radius.xl} style={{ padding: 28, alignItems: "center", width: "100%", maxWidth: 360 }}>
            <Text style={{ fontSize: 40 }}>🔒</Text>
            <Text style={{ color: theme.ink.primary, fontSize: 20, fontWeight: "800", marginTop: 10 }}>
              Splitzy is locked
            </Text>
            <Text style={{ color: theme.ink.secondary, fontSize: 13, marginTop: 6, textAlign: "center" }}>
              Unlock with Face ID, fingerprint or your passcode.
            </Text>
            <View style={{ marginTop: 20, alignSelf: "stretch" }}>
              <GlassButton prominent size="lg" label="Unlock" onPress={tryUnlock} />
            </View>
          </Glass>
        </View>
      </View>
    </Modal>
  );
}
