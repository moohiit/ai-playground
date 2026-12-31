/**
 * The web page's "Open in the app" link (app/projects/expense-tracker/androidApp.ts)
 * and the app's own URL handling (mobile/app/+native-intent.ts) must agree on
 * which paths the app takes.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PLAY_URL,
  isAndroid,
  isAndroidWebView,
  openInAppHref,
} from "../app/projects/expense-tracker/androidApp";
import { redirectSystemPath } from "../mobile/app/+native-intent";

const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const SAMSUNG =
  "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36";
const INSTAGRAM_WEBVIEW =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 360.0.0.0";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

const FALLBACK = `S.browser_fallback_url=${encodeURIComponent(PLAY_URL)};end`;

test("only Android browsers count as Android", () => {
  assert.equal(isAndroid(CHROME_ANDROID), true);
  assert.equal(isAndroid(SAMSUNG), true);
  assert.equal(isAndroid(INSTAGRAM_WEBVIEW), true);
  assert.equal(isAndroid(IPHONE), false);
  assert.equal(isAndroid(MAC_CHROME), false);
  assert.equal(isAndroidWebView(INSTAGRAM_WEBVIEW), true);
  assert.equal(isAndroidWebView(CHROME_ANDROID), false);
});

test("Android browsers get an intent link that falls back to the Play Store", () => {
  for (const ua of [CHROME_ANDROID, SAMSUNG]) {
    assert.equal(
      openInAppHref(ua, "/projects/expense-tracker"),
      "intent://aiplayground.mohitpatel.org/projects/expense-tracker#Intent;scheme=https;" +
        `package=com.moohiit.expensetracker;${FALLBACK}`
    );
  }
});

test("share pages open the same share in the app", () => {
  const href = openInAppHref(CHROME_ANDROID, "/share/abc123");
  assert.match(href, /^intent:\/\/aiplayground\.mohitpatel\.org\/share\/abc123#Intent;/);
});

test("a path the app does not handle opens its home screen", () => {
  const href = openInAppHref(CHROME_ANDROID, "/projects/resume-matcher");
  assert.match(href, /^intent:\/\/aiplayground\.mohitpatel\.org\/projects\/expense-tracker#Intent;/);
});

test("in-app web views, iPhone and computers get the Play Store listing", () => {
  assert.equal(openInAppHref(INSTAGRAM_WEBVIEW), PLAY_URL);
  assert.equal(openInAppHref(IPHONE), PLAY_URL);
  assert.equal(openInAppHref(MAC_CHROME), PLAY_URL);
});

test("the app maps every path the link sends to a screen", () => {
  const appPath = (href: string) => {
    const m = href.match(/^intent:\/\/([^#]+)#Intent;scheme=(\w+);/);
    assert.ok(m, href);
    return redirectSystemPath({ path: `${m[2]}://${m[1]}`, initial: true });
  };
  assert.equal(appPath(openInAppHref(CHROME_ANDROID, "/projects/expense-tracker")), "/");
  assert.equal(appPath(openInAppHref(CHROME_ANDROID, "/projects/expense-tracker?tab=Groups")), "/");
  assert.equal(appPath(openInAppHref(CHROME_ANDROID, "/share/abc123")), "/share/abc123");
});
