"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lock } from "lucide-react";
import { RELOCK_AFTER_MS, disableLock, isLockEnabled, verifyLock } from "./webLock";

/**
 * Covers the whole web app until the browser has verified the person (Face
 * ID, Touch ID or the device's screen lock): when Splitzy opens, and after it
 * has been in the background for 30 seconds. Only for someone who turned App
 * lock on in Settings in this browser. See ./webLock for how it works.
 */
export function AppLock({ userId, onSignOut }: { userId: string; onSignOut: () => void }) {
  // Read in the first render, so the cover is in the same paint as the app
  // and nothing shows underneath first.
  const [locked, setLocked] = useState(() => isLockEnabled(userId));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const hiddenAt = useRef<number | null>(null);
  const unlockButton = useRef<HTMLButtonElement>(null);

  // Lock again after time away. A page restored from the back/forward cache
  // counts as coming back too.
  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current === null ? 0 : Date.now() - hiddenAt.current;
      hiddenAt.current = null;
      if (away >= RELOCK_AFTER_MS && isLockEnabled(userId)) setLocked(true);
    }
    function onPageShow(e: PageTransitionEvent) {
      if (e.persisted && isLockEnabled(userId)) setLocked(true);
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [userId]);

  const tryUnlock = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    const ok = await verifyLock(userId);
    setBusy(false);
    if (ok) setLocked(false);
    else setFailed(true);
  }, [userId]);

  // While locked: the app underneath can't be scrolled, tabbed into or read
  // by a screen reader, and the Unlock button has the focus.
  useEffect(() => {
    if (!locked) return;
    const app = document.querySelector<HTMLElement>(".splitzy-app");
    app?.setAttribute("inert", "");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    unlockButton.current?.focus();
    return () => {
      app?.removeAttribute("inert");
      document.body.style.overflow = previousOverflow;
    };
  }, [locked]);

  if (!locked) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="splitzy-lock-title"
      className="splitzy splitzy-lock fixed inset-0 z-[10000] flex items-center justify-center p-6"
    >
      <div className="glass w-full max-w-sm rounded-3xl p-7 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-brand-500/30 bg-brand-500/10">
          <Lock aria-hidden="true" className="h-6 w-6 text-brand-400" strokeWidth={2} />
        </div>
        <h2 id="splitzy-lock-title" className="mt-4 text-xl font-bold text-zinc-100">
          Splitzy is locked
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
          Unlock with Face ID, Touch ID or your device&rsquo;s screen lock.
        </p>
        <button
          ref={unlockButton}
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={tryUnlock}
          className="mt-6 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-gradient-to-r from-brand-600 to-brand-500 px-4 text-sm font-semibold text-white shadow-[0_10px_28px_-12px_rgba(99,102,241,0.9)] transition-[transform,opacity] duration-150 hover:from-brand-500 hover:to-brand-400 active:scale-[0.97] disabled:opacity-60 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          {busy ? "Waiting…" : "Unlock"}
        </button>
        <p role="status" className="mt-3 min-h-[1.25rem] text-xs text-[#ff9fb4]">
          {failed ? "That didn’t work. Try again." : ""}
        </p>
        <button
          type="button"
          className="mt-1 min-h-[44px] rounded-xl px-3 text-xs font-medium text-zinc-400 hover:text-zinc-200"
          onClick={() => {
            // The way back in when the passkey is gone: the password.
            disableLock(userId);
            onSignOut();
          }}
        >
          Can&rsquo;t unlock? Sign out
        </button>
      </div>
    </div>,
    document.body
  );
}
