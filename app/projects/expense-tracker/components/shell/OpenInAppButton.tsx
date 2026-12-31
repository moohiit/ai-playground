"use client";

import { useSyncExternalStore } from "react";
import { Play, Smartphone } from "lucide-react";
import { PLAY_URL, currentOpenInAppHref, noSubscription } from "../../androidApp";
import { markAndroidAppTipSeen } from "./AndroidAppTip";

/**
 * The page header's app button. On Android it opens Splitzy, or the Play
 * Store when the app is not installed (see androidApp.ts). Everywhere else,
 * and in the server-rendered page, it is the Play Store link.
 */
export function OpenInAppButton({ className }: { className: string }) {
  // null on the server and while hydrating, so the page renders the Play
  // link first and switches on an Android browser.
  const appHref = useSyncExternalStore(noSubscription, currentOpenInAppHref, () => null);

  // In-app web views get the Play Store address (androidApp.ts), and the
  // Play Store wording with it.
  if (appHref && appHref !== PLAY_URL) {
    return (
      // Same tab: an intent: link in a new tab leaves an empty tab behind.
      <a href={appHref} onClick={markAndroidAppTipSeen} className={className}>
        <Smartphone aria-hidden="true" className="h-3.5 w-3.5" />
        Open in the Splitzy app
      </a>
    );
  }

  return (
    <a href={PLAY_URL} target="_blank" rel="noopener noreferrer" className={className}>
      <Play aria-hidden="true" className="h-3.5 w-3.5 fill-current" />
      Get Splitzy AI on Google Play
    </a>
  );
}
