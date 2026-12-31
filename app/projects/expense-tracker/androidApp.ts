/**
 * Links from the Splitzy web page to the Android app.
 *
 * App links (android.intentFilters in mobile/app.json, proved by
 * public/.well-known/assetlinks.json) open the app only when a link is tapped
 * somewhere else: in WhatsApp, Gmail or another site. A page already open in
 * Chrome, a typed address or a bookmark stays in the browser. So the web page
 * offers its own button, built on an intent: link. Chrome, Samsung Internet,
 * Edge and Firefox on Android open the named app when it is installed and go
 * to S.browser_fallback_url (the Play Store listing) when it is not.
 *
 * Pure functions of the user agent, so tests can run them without a browser.
 */

export const APP_PACKAGE = "com.moohiit.expensetracker";
export const PLAY_URL = `https://play.google.com/store/apps/details?id=${APP_PACKAGE}`;

// The host the app's intent filters claim. Always this one, also from a local
// or preview copy of the site: any other host matches nothing in the app, and
// the intent would only ever fall back to the Play Store.
const APP_HOST = "aiplayground.mohitpatel.org";
const TRACKER_PATH = "/projects/expense-tracker";

/** Any Android phone or tablet browser. */
export function isAndroid(userAgent: string): boolean {
  return /Android/i.test(userAgent);
}

/**
 * A web view inside another app (Instagram, Facebook, some mail apps). Most of
 * them ignore intent: links, so the button there goes to the Play Store
 * listing, which itself offers "Open" when the app is installed.
 */
export function isAndroidWebView(userAgent: string): boolean {
  return isAndroid(userAgent) && /; wv\)/.test(userAgent);
}

/**
 * The address of the "Open in the app" button: the app when it is installed,
 * the Play Store when it is not. `path` is the web page being shown. Only the
 * paths the app handles (see mobile/app/+native-intent.ts) are passed on; any
 * other path opens the app's home screen.
 */
export function openInAppHref(userAgent: string, path: string = TRACKER_PATH): string {
  if (!isAndroid(userAgent) || isAndroidWebView(userAgent)) return PLAY_URL;
  const handled = path.startsWith(TRACKER_PATH) || /^\/share\/[^/?#]+/.test(path);
  const target = handled ? path : TRACKER_PATH;
  return (
    `intent://${APP_HOST}${target}#Intent;scheme=https;package=${APP_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(PLAY_URL)};end`
  );
}

/**
 * For useSyncExternalStore: this browser's "Open in the app" address when it
 * is Android, null elsewhere and during the server render. A string, so the
 * same browser always gives an equal snapshot.
 */
export function currentOpenInAppHref(): string | null {
  if (typeof navigator === "undefined" || !isAndroid(navigator.userAgent)) return null;
  return openInAppHref(navigator.userAgent, window.location.pathname);
}

/** The user agent never changes while the page is open: nothing to watch. */
export const noSubscription = () => () => {};
