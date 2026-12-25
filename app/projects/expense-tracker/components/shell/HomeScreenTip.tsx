"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Smartphone } from "lucide-react";

const SEEN_KEY = "splitzy-a2hs-tip-seen";

/** iPhone/iPad Safari itself — not Chrome, Firefox, Edge or an in-app browser. */
function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const iPadOs = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  const ios = /iPhone|iPad|iPod/.test(ua) || iPadOs;
  if (!ios || !/Safari\//.test(ua)) return false;
  return !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|YaBrowser|FBAN|FBAV|Instagram|Line\//.test(ua);
}

function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    !!window.matchMedia?.("(display-mode: standalone)").matches
  );
}

/**
 * A one-time hint on iPhone Safari that Splitzy can live on the Home Screen
 * and open full screen. Sits above the + button and the tab bar; hidden
 * while a sheet or the intro is up (`suppressed`).
 */
export function HomeScreenTip({ suppressed }: { suppressed: boolean }) {
  const [eligible, setEligible] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(SEEN_KEY) === "1") return;
    } catch {
      return;
    }
    setEligible(isIosSafari() && !isStandalone());
  }, []);

  // Counts as seen only once it has actually been on screen, so an intro or
  // sheet that happens to be open at load doesn't use up the one showing.
  useEffect(() => {
    if (!eligible || show || suppressed) return;
    // Let the page settle first; a tip that lands with the page gets ignored.
    const t = setTimeout(() => {
      setShow(true);
      try {
        localStorage.setItem(SEEN_KEY, "1");
      } catch {
        /* private mode: it may show again next visit */
      }
    }, 3500);
    return () => clearTimeout(t);
  }, [eligible, show, suppressed]);

  if (!show || suppressed || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="splitzy fixed inset-x-3 z-40 sm:hidden"
      style={{ bottom: "calc(max(calc(env(safe-area-inset-bottom) - 16px), 6px) + 134px)" }}
    >
      <div
        role="status"
        className="glass-strong splitzy-pop-in relative flex items-start gap-3 rounded-[22px] p-3 pr-2"
      >
        <span
          aria-hidden="true"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]"
        >
          <Smartphone className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 py-0.5">
          <p className="text-sm font-semibold text-zinc-50">Put Splitzy on your Home Screen</p>
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
            Tap Share{" "}
            <ShareIcon />{" "}
            then <span className="font-semibold text-zinc-100">Add to Home Screen</span>. It opens
            full screen, like an app.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShow(false);
            setEligible(false);
          }}
          aria-label="Dismiss home screen tip"
          className="-my-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>,
    document.body
  );
}

function ShareIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label="the Share icon"
      className="inline -translate-y-px text-sky-300"
    >
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
      <path d="M8 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2" />
    </svg>
  );
}
