"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Smartphone } from "lucide-react";
import { currentOpenInAppHref, noSubscription } from "../../androidApp";

const SEEN_KEY = "splitzy-android-app-tip-seen";

function alreadySeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    // Storage blocked: better never than on every visit.
    return true;
  }
}

/** Called by the header's "Open in the app" button too: no tip after that. */
export function markAndroidAppTipSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* private mode: it may show again next visit */
  }
}

/**
 * A one-time suggestion, on Android only, to use the Play Store app. Its
 * button opens Splitzy when installed and the Play Store when not (see
 * androidApp.ts). iPhone has its own tip (HomeScreenTip: Add to Home Screen),
 * and there is nothing to suggest on a computer.
 *
 * Shown to signed-out visitors as well. Signed in, it sits above the + button
 * and the tab bar on phones, and is held back while a sheet or the intro is up
 * (`suppressed`).
 */
export function AndroidAppTip({
  suppressed = false,
  aboveTabBar = false,
}: {
  suppressed?: boolean;
  aboveTabBar?: boolean;
}) {
  // null unless this is an Android browser (and on the server).
  const href = useSyncExternalStore(noSubscription, currentOpenInAppHref, () => null);
  const [show, setShow] = useState(false);
  const [closed, setClosed] = useState(false);

  // Counts as seen only once it has actually been on screen, so an intro or
  // sheet that happens to be open at load doesn't use up the one showing.
  useEffect(() => {
    if (!href || show || closed || suppressed) return;
    // Let the page settle first; a tip that lands with the page gets ignored.
    const t = setTimeout(() => {
      if (alreadySeen()) {
        setClosed(true);
        return;
      }
      setShow(true);
      markAndroidAppTipSeen();
    }, 2500);
    return () => clearTimeout(t);
  }, [href, show, closed, suppressed]);

  if (!href || !show || closed || suppressed || typeof document === "undefined") return null;

  const close = () => setClosed(true);

  return createPortal(
    <div
      className="splitzy fixed inset-x-3 z-40 sm:inset-x-auto sm:left-6 sm:w-[24rem]"
      style={{
        bottom: aboveTabBar
          ? "calc(max(calc(env(safe-area-inset-bottom) - 16px), 6px) + 134px)"
          : "calc(env(safe-area-inset-bottom) + 12px)",
      }}
    >
      <div
        role="region"
        aria-label="Splitzy app for Android"
        className="glass-strong splitzy-pop-in relative flex flex-col gap-3 rounded-[22px] p-3"
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]"
          >
            <Smartphone className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1 py-0.5">
            <p className="text-sm font-semibold text-zinc-50">Splitzy is on Android</p>
            <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
              Get the free app from Google Play. It uses the same account and groups as this page,
              and your groups’ updates arrive as phone notifications. Already have it? This opens it.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={close}
            className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60"
          >
            Not now
          </button>
          <a
            href={href}
            // After the tap has started the navigation, not during it.
            onClick={() => setTimeout(close, 300)}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
          >
            Get the app
          </a>
        </div>
      </div>
    </div>,
    document.body
  );
}
