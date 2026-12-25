"use client";

import { createPortal } from "react-dom";

/**
 * The one + for adding, on every tab: above the docked tab bar on phones
 * (.splitzy-fab sets the height), bottom-right on larger screens. Portalled
 * so an ancestor's entrance transform can't re-anchor `fixed` to itself.
 */
export function AddFab({ onPress, label }: { onPress: () => void; label: string }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    // The entrance animation sits on the wrapper: its fill would otherwise
    // pin the button's transform and cancel the press spring.
    <div
      className="splitzy splitzy-fab splitzy-pop-in fixed right-5 z-40 sm:right-8 sm:!bottom-8"
      style={{ viewTransitionName: "splitzy-fab" }}
    >
      <button
        type="button"
        onClick={() => {
          try {
            navigator.vibrate?.(8);
          } catch {
            /* not supported */
          }
          onPress();
        }}
        aria-label={label}
        title={label}
        className="group relative inline-flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 via-[#8b7cff] to-fuchsia-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_14px_34px_-10px_rgba(139,124,255,0.85)] ring-1 ring-white/25 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 active:scale-90 motion-reduce:transition-none sm:h-16 sm:w-16"
      >
        {/* Lit top rim, like the rest of the glass. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 top-1 h-1/3 rounded-full bg-gradient-to-b from-white/35 to-transparent"
        />
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          aria-hidden="true"
          className="relative transition-transform duration-300 group-hover:rotate-90 motion-reduce:transition-none"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </div>,
    document.body
  );
}
