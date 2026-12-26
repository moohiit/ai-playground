import { useEffect, useState } from "react";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { usePathname, useRouter } from "expo-router";
import { Platform } from "react-native";
import { useAuth } from "./auth";

/**
 * App-icon shortcuts: long-press the Splitzy icon for Add expense, Scan
 * receipt and Ask coach.
 *
 * expo-quick-actions is a native module that Expo Go does not have, so this
 * file is the only place that touches it, and only through load(): never in
 * Expo Go, and behind a try/catch for a build made without it. When it is
 * missing everything here quietly does nothing. Do not import the package
 * anywhere else.
 */
type QuickActions = typeof import("expo-quick-actions");

type Shortcut = {
  id: string;
  title: string;
  /** SF Symbol name, iOS only. */
  symbol: string;
  /** Image resource name on Android: a key of `androidIcons` in app.json. */
  androidIcon: string;
  pathname: "/add-expense" | "/more/coach";
  params?: Record<string, string>;
};

const SHORTCUTS: readonly Shortcut[] = [
  { id: "add-expense", title: "Add expense", symbol: "plus.circle", androidIcon: "shortcut_add", pathname: "/add-expense" },
  {
    id: "scan-receipt",
    title: "Scan receipt",
    symbol: "doc.text.viewfinder",
    androidIcon: "shortcut_scan",
    pathname: "/add-expense",
    // add-expense opens the receipt scanner straight away when it sees scan=1.
    params: { scan: "1" },
  },
  { id: "ask-coach", title: "Ask coach", symbol: "sparkles", androidIcon: "shortcut_coach", pathname: "/more/coach" },
];

// Screens a shortcut must not pull someone away from.
const BUSY_PATHS = new Set(["/login", "/onboarding", "/forgot-password"]);

let cached: QuickActions | null | undefined;

function load(): QuickActions | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (Platform.OS !== "ios" && Platform.OS !== "android") return cached;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require("expo-quick-actions") as QuickActions;
  } catch {
    cached = null;
  }
  return cached;
}

// The shortcut that launched the app is reported once per launch, however
// often the component below mounts.
let launchRead = false;

/**
 * Mount once in the root layout, inside the auth provider. Shows the
 * shortcuts only while someone is signed in, and opens the screen for a
 * tapped one. Signed out, a shortcut just opens the app.
 */
export function QuickActionsSetup() {
  const { user, loading } = useAuth();
  const signedIn = !!user;
  const router = useRouter();
  const pathname = usePathname();
  // The id of a tapped shortcut that has not been opened yet.
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    const qa = load();
    if (!qa) return;
    const items = signedIn
      ? SHORTCUTS.map((s) => ({
          id: s.id,
          title: s.title,
          // Android uses image resources built by the plugin from
          // `androidIcons` in app.json (assets/shortcut_*.png).
          icon: Platform.OS === "ios" ? `symbol:${s.symbol}` : s.androidIcon,
        }))
      : [];
    try {
      qa.setItems(items).catch(() => undefined);
    } catch {
      // No shortcuts is the worst case.
    }
  }, [loading, signedIn]);

  useEffect(() => {
    const qa = load();
    if (!qa) return;
    try {
      // A cold start from a shortcut happens before any JS runs, so it is
      // not delivered to the listener; it is read once here.
      if (!launchRead) {
        launchRead = true;
        if (qa.initial?.id) setPending(qa.initial.id);
      }
      const sub = qa.addListener((action) => setPending(action.id));
      return () => sub.remove();
    } catch {
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (!pending || loading) return;
    if (!signedIn || BUSY_PATHS.has(pathname)) {
      setPending(null);
      return;
    }
    // Still on the launch screen: wait for it to hand over to Home, or the
    // redirect would replace the screen opened here.
    if (pathname === "/" || pathname === "") return;
    const shortcut = SHORTCUTS.find((s) => s.id === pending);
    setPending(null);
    if (!shortcut) return;
    // Already on that screen: leave it alone, so a half-entered expense is
    // not buried under a second copy. (Scan receipt still opens a fresh one.)
    if (pathname === shortcut.pathname && !shortcut.params) return;
    router.push(
      shortcut.params
        ? { pathname: shortcut.pathname, params: shortcut.params }
        : shortcut.pathname
    );
  }, [pending, loading, signedIn, pathname, router]);

  return null;
}
