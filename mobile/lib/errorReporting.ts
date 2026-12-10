import { Platform } from "react-native";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { apiUrl } from "./api";

/**
 * Splitzy's own crash log (instead of Sentry): JS errors and crashes go to
 * POST /client-errors with the screen, app version and platform. Native
 * crashes are still Play vitals' job. Every call is fire-and-forget — the
 * reporter must never be the thing that crashes.
 */
let currentScreen: string | null = null;
export function setCurrentScreen(path: string | null) {
  currentScreen = path;
}

const appVersion =
  Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? null;

export function reportError(
  error: unknown,
  extra: { fatal?: boolean; componentStack?: string | null } = {}
) {
  try {
    const err = error instanceof Error ? error : new Error(String(error));
    const body = JSON.stringify({
      platform: Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
      appVersion,
      message: (err.message || err.name || "Unknown error").slice(0, 1000),
      stack: err.stack ? err.stack.slice(0, 4000) : null,
      componentStack: extra.componentStack ? extra.componentStack.slice(0, 4000) : null,
      screen: currentScreen,
      fatal: !!extra.fatal,
    });
    SecureStore.getItemAsync("auth_token")
      .catch(() => null)
      .then((token) =>
        fetch(apiUrl("/api/projects/expense-tracker/client-errors"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body,
        })
      )
      .catch(() => undefined);
  } catch {
    /* never throw from the reporter */
  }
}

let installed = false;
/** Report uncaught JS errors, then hand them on to React Native as before. */
export function installGlobalErrorHandler() {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as {
    ErrorUtils?: {
      getGlobalHandler: () => (e: unknown, fatal?: boolean) => void;
      setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void;
    };
  };
  const eu = g.ErrorUtils;
  if (!eu) return;
  const previous = eu.getGlobalHandler();
  eu.setGlobalHandler((e, fatal) => {
    reportError(e, { fatal });
    previous(e, fatal);
  });
}
