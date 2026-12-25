"use client";

import {
  Children,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "../../../../lib/utils";
import { useReducedMotion } from "./motion";

/**
 * Swipeable cards: a horizontal scroll-snap row with dot indicators, and
 * arrow buttons from 640px up. Each child is one slide; size slides with
 * `slideClassName` (default: most of the width on phones, two per row from
 * 640px). Left/Right arrow keys move between slides when it has focus.
 */
export function Carousel({
  children,
  label,
  slideClassName = "w-[86%] sm:w-[calc(50%-6px)]",
  bleed = false,
  className,
}: {
  children: ReactNode;
  /** What the cards are, e.g. "Insights". */
  label: string;
  slideClassName?: string;
  /** On phones, let cards run to the screen edges past the page's 16px gutter. */
  bleed?: boolean;
  className?: string;
}) {
  const slides = Children.toArray(children);
  const count = slides.length;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const kids = Array.from(el.children) as HTMLElement[];
    if (kids.length === 0) return;
    const max = el.scrollWidth - el.clientWidth;
    const base = kids[0].offsetLeft;
    let index = 0;
    if (max > 2 && el.scrollLeft >= max - 2) {
      index = kids.length - 1;
    } else {
      let best = Infinity;
      kids.forEach((kid, i) => {
        const distance = Math.abs(kid.offsetLeft - base - el.scrollLeft);
        if (distance < best) {
          best = distance;
          index = i;
        }
      });
    }
    setActive(index);
    setEdges({ start: el.scrollLeft <= 2, end: el.scrollLeft >= max - 2 });
  }, []);

  useEffect(() => {
    measure();
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [measure, count]);

  function onScroll() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(measure);
  }

  function go(index: number) {
    const el = scrollerRef.current;
    if (!el) return;
    const kids = Array.from(el.children) as HTMLElement[];
    const target = kids[Math.max(0, Math.min(kids.length - 1, index))];
    if (!target) return;
    el.scrollTo({ left: target.offsetLeft - kids[0].offsetLeft, behavior: reduced ? "auto" : "smooth" });
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      go(active + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(active - 1);
    }
  }

  const scrollable = !(edges.start && edges.end);

  return (
    <div className={cn("relative", className)}>
      <div
        ref={scrollerRef}
        role="region"
        aria-roledescription="carousel"
        aria-label={label}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        className={cn(
          "relative flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 outline-none",
          "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          "focus-visible:ring-2 focus-visible:ring-brand-400/60",
          bleed && "-mx-4 scroll-px-4 px-4 sm:mx-0 sm:scroll-px-0 sm:px-0"
        )}
      >
        {slides.map((slide, i) => (
          <div
            key={i}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}`}
            className={cn("shrink-0 snap-start", slideClassName)}
          >
            {slide}
          </div>
        ))}
      </div>

      {scrollable && (
        <>
          <ArrowButton side="left" hidden={edges.start} onClick={() => go(active - 1)} />
          <ArrowButton side="right" hidden={edges.end} onClick={() => go(active + 1)} />
        </>
      )}

      {scrollable && count > 1 && (
        <div role="group" aria-label={`${label} pages`} className="flex items-center justify-center">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => go(i)}
              aria-label={`Show card ${i + 1} of ${count}`}
              aria-current={i === active ? "true" : undefined}
              className="group grid h-11 min-w-[24px] place-items-center px-1"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "block h-1.5 rounded-full transition-all duration-300",
                  i === active ? "w-5 bg-white/90" : "w-1.5 bg-white/30 group-hover:bg-white/50"
                )}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ArrowButton({
  side,
  hidden,
  onClick,
}: {
  side: "left" | "right";
  hidden: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Previous card" : "Next card"}
      tabIndex={hidden ? -1 : undefined}
      aria-hidden={hidden || undefined}
      className={cn(
        "glass-strong absolute top-[calc(50%-22px-22px)] z-10 hidden h-11 w-11 place-items-center rounded-full text-zinc-100 transition-opacity duration-200 sm:grid",
        side === "left" ? "-left-3" : "-right-3",
        hidden ? "pointer-events-none opacity-0" : "opacity-100 hover:brightness-125"
      )}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {side === "left" ? <path d="M15 18l-6-6 6-6" /> : <path d="M9 18l6-6-6-6" />}
      </svg>
    </button>
  );
}
