"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { PartyPopper, Sparkles } from "lucide-react";
import { prefersReducedMotion } from "./motion";

/**
 * Small moments of delight: celebrate({ message: "All settled!" }) bursts
 * confetti from the top centre; kind "glow" pulses a soft light instead.
 * A message shows as a toast either way. Under reduced motion only the toast
 * appears. <CelebrateHost /> is mounted once in ExpenseApp and draws above
 * sheets and dialogs.
 */
export type CelebrateKind = "confetti" | "glow";

type Piece = {
  color: string;
  left: number; // vw offset from the centre where it starts
  dx: number; // vw drift by the end
  rise: number; // vh it bursts down to before falling
  rot: number; // deg of spin while falling
  w: number;
  h: number;
  round: boolean;
  delay: number;
  duration: number;
  spin: number; // ms per flutter turn
};

type Burst = {
  id: number;
  kind: CelebrateKind;
  message?: string;
  pieces: Piece[];
  reduced: boolean;
};

const COLORS = ["#6366f1", "#8b7cff", "#c084fc", "#f472b6", "#ff6bd6", "#5ee7ff", "#5cf2b5", "#fbbf24"];
const PIECES = 60;
const CONFETTI_MS = 1600;
const TOAST_MS = 2600;

let bursts: Burst[] = [];
let seq = 0;
const listeners = new Set<(b: Burst[]) => void>();

function emit() {
  for (const listener of listeners) listener(bursts);
}

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function makePieces(): Piece[] {
  return Array.from({ length: PIECES }, () => {
    const spread = rand(-1, 1);
    return {
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      left: rand(-4, 4),
      dx: spread * rand(18, 46),
      rise: rand(8, 26),
      rot: rand(-720, 720),
      w: rand(6, 10),
      h: rand(9, 15),
      round: Math.random() < 0.25,
      delay: rand(0, 140),
      duration: rand(CONFETTI_MS * 0.8, CONFETTI_MS * 1.15),
      spin: rand(380, 700),
    };
  });
}

export function celebrate(opts: { kind?: CelebrateKind; message?: string } = {}): void {
  if (typeof window === "undefined") return;
  const kind = opts.kind ?? "confetti";
  const reduced = prefersReducedMotion();
  try {
    navigator.vibrate?.(12);
  } catch {
    // Some browsers throw without a user gesture; the haptic is optional.
  }
  if (reduced && !opts.message) return;
  const burst: Burst = {
    id: ++seq,
    kind,
    message: opts.message,
    pieces: kind === "confetti" && !reduced ? makePieces() : [],
    reduced,
  };
  bursts = [...bursts, burst];
  emit();
  const life = opts.message ? TOAST_MS : CONFETTI_MS * 1.15 + 200;
  window.setTimeout(() => {
    bursts = bursts.filter((b) => b.id !== burst.id);
    emit();
  }, life);
}

export function CelebrateHost() {
  const [items, setItems] = useState<Burst[]>([]);
  const [mounted, setMounted] = useState(false);
  // The live region keeps the last message after the toast fades, so it is
  // never emptied mid-announcement.
  const [announce, setAnnounce] = useState("");

  useEffect(() => {
    setMounted(true);
    let lastId = 0;
    const listener = (next: Burst[]) => {
      setItems(next);
      const latest = next[next.length - 1];
      // Announce new bursts only; removals must not re-read an older one.
      if (latest && latest.id > lastId) {
        lastId = latest.id;
        if (latest.message) setAnnounce(latest.message);
      }
    };
    listeners.add(listener);
    setItems(bursts);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  if (!mounted) return null;

  const toast = [...items].reverse().find((b) => b.message);

  return createPortal(
    <div className="splitzy-celebrate">
      <div role="status" aria-live="polite" className="sr-only">
        {announce}
      </div>
      {items.map((b) =>
        b.reduced ? null : b.kind === "glow" ? (
          <div key={b.id} aria-hidden="true" className="splitzy-glow" />
        ) : (
          <div key={b.id} aria-hidden="true" className="splitzy-confetti">
            {b.pieces.map((p, i) => (
              <span
                key={i}
                className="splitzy-confetti-piece"
                style={
                  {
                    "--x": `${p.left}vw`,
                    "--dx": `${p.dx}vw`,
                    "--rise": `${p.rise}vh`,
                    "--rot": `${p.rot}deg`,
                    animationDelay: `${p.delay}ms`,
                    animationDuration: `${p.duration}ms`,
                  } as CSSProperties
                }
              >
                <span
                  style={{
                    width: p.w,
                    height: p.round ? p.w : p.h,
                    background: p.color,
                    borderRadius: p.round ? 9999 : 2,
                    animationDuration: `${p.spin}ms`,
                  }}
                />
              </span>
            ))}
          </div>
        )
      )}
      {toast && (
        <div key={toast.id} aria-hidden="true" className="splitzy-celebrate-toast">
          {toast.kind === "glow" ? (
            <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-brand-300" />
          ) : (
            <PartyPopper aria-hidden="true" className="h-4 w-4 shrink-0 text-brand-300" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>,
    document.body
  );
}
