import * as SecureStore from "expo-secure-store";
import { celebrate, type CelebrateOptions } from "../Celebrate";

// SecureStore keys may only hold letters, digits, ".", "-" and "_".
const storeKey = (key: string) => `splitzy.moment.${key}`.replace(/[^A-Za-z0-9._-]/g, "_");

// Within a session the store is only read once per key, and two screens
// focusing together can't both fire the same moment.
const memo = new Map<string, string | null>();

/** A small persisted marker, e.g. "celebrated" or "checked". */
export async function readMoment(key: string): Promise<string | null> {
  const k = storeKey(key);
  if (memo.has(k)) return memo.get(k) ?? null;
  const value = await SecureStore.getItemAsync(k).catch(() => null);
  if (!memo.has(k)) memo.set(k, value);
  return memo.get(k) ?? null;
}

export async function writeMoment(key: string, value: string): Promise<void> {
  const k = storeKey(key);
  memo.set(k, value);
  await SecureStore.setItemAsync(k, value).catch(() => undefined);
}

/**
 * Celebrates a moment only the first time it happens for this key (e.g.
 * once per user per month), across launches. Returns whether it fired.
 */
export async function celebrateOnce(key: string, options: CelebrateOptions): Promise<boolean> {
  const k = storeKey(key);
  if (memo.get(k) === "celebrated") return false;
  // Claim it before the await, so a second call in the same tick backs off.
  const prior = memo.has(k) ? memo.get(k) : undefined;
  memo.set(k, "celebrated");
  const stored = prior !== undefined ? prior : await SecureStore.getItemAsync(k).catch(() => null);
  if (stored === "celebrated") return false;
  await SecureStore.setItemAsync(k, "celebrated").catch(() => undefined);
  celebrate(options);
  return true;
}
