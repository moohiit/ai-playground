"use client";

import { useEffect, useState } from "react";

const SELECTOR = '[aria-modal="true"]';

/**
 * True while any modal sheet or dialog is on screen. Sheets are rendered by
 * many components (most portalled to <body>), so rather than threading state
 * through every one, this watches the DOM for an element with aria-modal.
 */
export function useAnySheetOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setOpen(!!document.querySelector(SELECTOR));
    };
    check();
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(check);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-modal"],
    });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return open;
}

/**
 * Live media query; false on the server and the first client render.
 * `readNow` reads the window on the first render instead: only for things
 * that never render on the server, or hydration would disagree.
 */
export function useMediaQuery(query: string, readNow = false): boolean {
  const [matches, setMatches] = useState(
    () => readNow && typeof window !== "undefined" && !!window.matchMedia?.(query).matches
  );
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    setMatches(mq.matches);
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [query]);
  return matches;
}

/** Below Tailwind's `sm` breakpoint, where Splitzy docks its tab bar. */
export const PHONE_QUERY = "(max-width: 639px)";
