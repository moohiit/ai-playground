"use client";

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion, useReducedMotion } from "../../ui";

/**
 * Eases a number from where it last stood (0 on mount) to `target`, for
 * headline figures that count up. Jumps straight there under reduced motion.
 */
export function useCountUp(target: number, duration = 900): number {
  const reduced = useReducedMotion();
  const safe = Number.isFinite(target) ? target : 0;
  const [value, setValue] = useState(0);
  const shown = useRef(0);

  useEffect(() => {
    // The hook reports false on the first render, so ask the media query too.
    if (reduced || prefersReducedMotion()) {
      shown.current = safe;
      setValue(safe);
      return;
    }
    const from = shown.current;
    if (from === safe) {
      setValue(safe);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = t >= 1 ? safe : from + (safe - from) * eased;
      shown.current = next;
      setValue(next);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [safe, duration, reduced]);

  return value;
}
