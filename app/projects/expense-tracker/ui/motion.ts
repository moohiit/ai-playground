"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

const QUERY = "(prefers-reduced-motion: reduce)";

/** True when the user asked the OS for less motion. Safe to call during SSR (false). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(QUERY).matches;
}

/** Live prefers-reduced-motion; false on the server and the first client render. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.(QUERY);
    if (!mq) return;
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

/**
 * Runs a React state update inside a View Transition, so the swap cross-fades
 * and slides (styles in globals.css). Falls back to a plain update where the
 * API is missing (older Safari) or the user prefers reduced motion.
 * flushSync makes React commit inside the callback, which is when the
 * browser snapshots the new view.
 */
export function withViewTransition(update: () => void): void {
  const doc = typeof document !== "undefined" ? document : null;
  if (!doc || typeof doc.startViewTransition !== "function" || prefersReducedMotion()) {
    update();
    return;
  }
  doc.startViewTransition(() => {
    flushSync(update);
  });
}
