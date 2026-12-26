import { Platform } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

/**
 * Optional Face ID / fingerprint lock (Dec 2026). The switch lives in
 * Settings; the preference is per device, in the secure store.
 */
const KEY = "splitzy.appLock";

export async function isAppLockEnabled(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEY).catch(() => null)) === "1";
}

export async function setAppLockEnabled(on: boolean): Promise<void> {
  if (on) await SecureStore.setItemAsync(KEY, "1");
  else await SecureStore.deleteItemAsync(KEY).catch(() => undefined);
}

/**
 * What this device can unlock with, in the phone's own words ("Face ID" on
 * an iPhone, "face unlock" on Android), or null when nothing is enrolled.
 */
export async function biometricLabel(): Promise<string | null> {
  try {
    if (!(await LocalAuthentication.hasHardwareAsync())) return null;
    if (!(await LocalAuthentication.isEnrolledAsync())) return null;
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    const finger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
    if (Platform.OS === "ios") return face ? "Face ID" : finger ? "Touch ID" : "biometrics";
    // An Android phone can have both; which one it offers is the phone's choice.
    if (face && finger) return "fingerprint or face unlock";
    if (face) return "face unlock";
    if (finger) return "fingerprint";
    return "biometrics";
  } catch {
    return null;
  }
}

/**
 * Ask for face or fingerprint, falling back to the device passcode.
 *
 * - iOS: Face ID needs the app's own NSFaceIDUsageDescription (set by the
 *   expo-local-authentication plugin in app.json). Expo Go has none, so
 *   there iOS goes straight to the passcode; a real build shows Face ID.
 * - Android: "weak" also accepts camera-based face unlock (Class 2), where
 *   the phone offers its face unlock to apps at all. Many phones keep it for
 *   the lock screen only, and then the prompt shows fingerprint or PIN.
 */
export async function unlock(prompt = "Unlock Splitzy"): Promise<boolean> {
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: prompt,
      cancelLabel: "Cancel",
      disableDeviceFallback: false,
      biometricsSecurityLevel: "weak",
    });
    return res.success;
  } catch {
    return false;
  }
}

/**
 * Whether the lock screen is covering the app right now.
 * components/AppLock.tsx reports it. Code that opens a screen from outside
 * the app (lib/shareIntent.tsx: something shared from another app) waits for
 * it to clear, so the lock always comes first and nothing is read, filled in
 * or shown in a sheet behind or above it.
 */
let lockShowing = false;
const lockWatchers = new Set<() => void>();

export function reportAppLockShowing(on: boolean): void {
  if (lockShowing === on) return;
  lockShowing = on;
  for (const notify of lockWatchers) notify();
}

export function isAppLockShowing(): boolean {
  return lockShowing;
}

/** Subscribe to changes of isAppLockShowing(); returns the unsubscribe. */
export function watchAppLock(onChange: () => void): () => void {
  lockWatchers.add(onChange);
  return () => {
    lockWatchers.delete(onChange);
  };
}
