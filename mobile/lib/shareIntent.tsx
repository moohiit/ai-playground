/**
 * Share to Splitzy (Android): a bank SMS, a message or a screenshot shared
 * from another app opens the add screen with it, on top of expo-share-intent.
 *
 * The package is native, so no screen imports it. It is required here, once,
 * inside a try/catch, on Android only (the iOS share extension is switched
 * off in app.json) and never in Expo Go. Where it is missing, <ShareIntake />
 * renders nothing and sharing is simply not offered by the system.
 *
 * What a share becomes:
 * - text  → /add-expense?sharedText=…   the AI box reads it straight away
 * - image → /add-expense?sharedImage=…&sharedMime=…   scanned like a receipt
 *
 * It waits for whatever stands between the share and the add screen: the
 * session loading, a sign-in (held for ten minutes), the first-run intro,
 * and the app lock, which always comes first.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { usePathname, useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { isAppLockEnabled, isAppLockShowing, watchAppLock } from "./appLock";
import { useAuth } from "./auth";
import { showAlert } from "./dialog";

type SharePackage = typeof import("expo-share-intent");
type ShareIntent = import("expo-share-intent").ShareIntent;

function loadShare(): SharePackage | null {
  if (Platform.OS !== "android") return null;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-share-intent") as SharePackage;
  } catch {
    return null;
  }
}

const share = loadShare();

/**
 * The package's JS loads even when its native half is not in the binary (it
 * asks for the module optionally). The hook is then run with `disabled: true`,
 * the switch its README gives for running without the native side.
 */
const nativeMissing = !share?.ShareIntentModule;

/** True only in an Android build that contains the share module. */
export const shareIntentAvailable = share !== null && !nativeMissing;

/** The AI box takes this much text (add-expense.tsx). */
const MAX_TEXT = 1500;
/** A share that has to wait (signed out, locked) is kept this long, then dropped. */
const HOLD_MS = 10 * 60_000;
/** Screens a signed-in person is only passing through; the add screen waits for them to go. */
const PASSING_THROUGH = new Set(["/", "/login", "/forgot-password", "/onboarding"]);
const LAST_LAUNCH_SHARE = "splitzy.lastLaunchShare";
/** With App lock on: how long the lock screen gets to appear before a share may open. */
const LOCK_SETTLE_MS = 400;

type Incoming =
  | { kind: "text"; text: string; at: number }
  | { kind: "image"; uri: string; mime?: string; name?: string; size?: number | null; at: number };

const IMAGE_FILE = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i;

/** The part of a share Splitzy can use, or null (a video, a document, nothing at all). */
function read(intent: ShareIntent): Incoming | null {
  const at = Date.now();
  const text = intent.text?.trim();
  if (text) return { kind: "text", text: text.slice(0, MAX_TEXT), at };
  const file = intent.files?.find((f) => !!f?.path);
  if (!file) return null;
  const isImage = file.mimeType
    ? file.mimeType.startsWith("image/")
    : IMAGE_FILE.test(file.fileName ?? file.path);
  if (!isImage) return null;
  return {
    kind: "image",
    uri: file.path,
    mime: file.mimeType || undefined,
    name: file.fileName || undefined,
    size: file.size,
    at,
  };
}

/** Short, stable fingerprint of a share: enough to tell "the same one again". */
function signature(item: Incoming): string {
  if (item.kind === "image") return `i:${item.name ?? item.uri}:${item.size ?? ""}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < item.text.length; i++) {
    h ^= item.text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `t:${item.text.length}:${(h >>> 0).toString(36)}`;
}

/** Whether Android started this run of the app with a share (read before the hook consumes it). */
function startedByShare(): boolean {
  try {
    return share?.ShareIntentModule?.hasShareIntent("") === true;
  } catch {
    return false;
  }
}

/**
 * Mounted once in the root layout, inside AuthProvider. Renders nothing.
 * A no-op in Expo Go, on iOS, and in a build without the native module.
 */
export function ShareIntake() {
  return share ? <Intake useShareIntent={share.useShareIntent} /> : null;
}

function Intake({ useShareIntent }: { useShareIntent: SharePackage["useShareIntent"] }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { hasShareIntent, shareIntent, resetShareIntent, error } = useShareIntent({
    disabled: nativeMissing,
  });
  // The share waiting to be opened: for the session to load, for a sign-in,
  // for the first-run intro to finish, for the app lock to be passed.
  const [waiting, setWaiting] = useState<Incoming | null>(null);
  const lockShowing = useSyncExternalStore(watchAppLock, isAppLockShowing);
  // `at` of the share the lock check below has passed for.
  const [lockChecked, setLockChecked] = useState<number | null>(null);
  const toldToSignIn = useRef(false);
  // Only the first share of a run can be the one the app was started with.
  const launch = useRef<boolean | null>(null);
  if (launch.current === null) launch.current = startedByShare();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    // The launch share arrives within moments of mounting; anything later is a new one.
    const id = setTimeout(() => {
      launch.current = false;
    }, 5000);
    return () => {
      mounted.current = false;
      clearTimeout(id);
    };
  }, []);

  // Take the share out of the library at once and clear it there, so it
  // cannot fire a second time (on resume, or when this re-renders).
  useEffect(() => {
    if (!hasShareIntent) return;
    const item = read(shareIntent);
    const fromLaunch = launch.current === true;
    launch.current = false;
    resetShareIntent();
    if (!item) {
      showAlert("Can't add that", "Splitzy can take text, like a bank SMS, or a picture of a receipt or payment.");
      return;
    }
    if (!fromLaunch) {
      setWaiting(item);
      return;
    }
    // Android starts a closed app again with the intent it was first opened
    // with. If that was a share, reopening the app days later would replay
    // it. So the share that started the app is remembered, and the same one
    // arriving at launch again is dropped.
    // (No cleanup here: the reset above re-runs this effect before the
    // stored value has been read.)
    const sig = signature(item);
    SecureStore.getItemAsync(LAST_LAUNCH_SHARE)
      .catch(() => null)
      .then((last) => {
        if (!mounted.current || last === sig) return;
        SecureStore.setItemAsync(LAST_LAUNCH_SHARE, sig).catch(() => undefined);
        setWaiting(item);
      });
    // resetShareIntent is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasShareIntent, shareIntent]);

  // A share the library could not read at all. It can also report a problem
  // a moment before a share that is fine, so wait and see if one follows.
  useEffect(() => {
    if (!error || hasShareIntent) return;
    const id = setTimeout(() => {
      resetShareIntent();
      showAlert("Couldn't open that", "Try sharing it again, or paste it into Add expense.");
    }, 800);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, hasShareIntent]);

  // The app lock comes first. It appears a moment after the app starts or
  // comes back (components/AppLock.tsx reads its setting first), so with the
  // lock turned on a share gives it that moment, then waits for it to clear.
  // Nothing is opened, read or shown behind or over the lock screen.
  const ready = !!waiting && !loading && !!user && !PASSING_THROUGH.has(pathname);
  const waitingAt = waiting?.at ?? null;
  useEffect(() => {
    if (!ready || waitingAt === null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    isAppLockEnabled().then((on) => {
      if (!live) return;
      if (!on) setLockChecked(waitingAt);
      else timer = setTimeout(() => setLockChecked(waitingAt), LOCK_SETTLE_MS);
    });
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [ready, waitingAt]);

  useEffect(() => {
    if (!waiting || loading) return;
    if (Date.now() - waiting.at > HOLD_MS) {
      setWaiting(null);
      return;
    }
    if (!user) {
      // Held, not dropped: it opens as soon as they are in.
      if (!toldToSignIn.current) {
        toldToSignIn.current = true;
        showAlert("Sign in to add this", "Splitzy will open what you shared as soon as you're signed in.");
      }
      return;
    }
    // Signing in and the first-run intro move on by themselves (login.tsx,
    // onboarding.tsx); pushing over them would be replaced a moment later.
    if (PASSING_THROUGH.has(pathname)) return;
    if (lockChecked !== waiting.at || lockShowing) return;
    setWaiting(null);
    toldToSignIn.current = false;
    // Route params are URI-decoded on the way out (useLocalSearchParams), so
    // they go in encoded: a "%" in an SMS or a content:// uri survives.
    router.push(
      waiting.kind === "text"
        ? { pathname: "/add-expense", params: { sharedText: encodeURIComponent(waiting.text) } }
        : {
            pathname: "/add-expense",
            params: {
              sharedImage: encodeURIComponent(waiting.uri),
              ...(waiting.mime ? { sharedMime: waiting.mime } : null),
              ...(waiting.name ? { sharedName: encodeURIComponent(waiting.name) } : null),
              ...(waiting.size ? { sharedSize: String(waiting.size) } : null),
            },
          }
    );
  }, [waiting, user, loading, pathname, router, lockChecked, lockShowing]);

  return null;
}
