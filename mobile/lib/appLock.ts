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

/** What this device can unlock with — null when it has no enrolled biometrics. */
export async function biometricLabel(): Promise<string | null> {
  try {
    if (!(await LocalAuthentication.hasHardwareAsync())) return null;
    if (!(await LocalAuthentication.isEnrolledAsync())) return null;
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return "Face ID";
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return "Fingerprint";
    return "Biometrics";
  } catch {
    return null;
  }
}

/** Ask for Face ID / fingerprint, falling back to the device passcode. */
export async function unlock(prompt = "Unlock Splitzy"): Promise<boolean> {
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: prompt,
      cancelLabel: "Cancel",
      disableDeviceFallback: false,
    });
    return res.success;
  } catch {
    return false;
  }
}
