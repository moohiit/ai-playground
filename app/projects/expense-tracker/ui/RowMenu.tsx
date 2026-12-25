"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../../../lib/utils";

export type RowMenuItem = {
  label: string;
  /** A Lucide icon element, e.g. <Pencil />; the menu sizes it. */
  icon?: ReactNode;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
};

type Mode = "popover" | "sheet";

const PHONE = "(max-width: 639px)";
const GAP = 6;
const EDGE = 8;

// The menu is portalled to <body>, but React still bubbles its events to the
// row it sits in; a row that opens on click must not see menu clicks.
const stop = (e: SyntheticEvent) => e.stopPropagation();

/**
 * A "⋯" button that opens a small glass menu of row actions. Under 640px it
 * opens as a bottom sheet instead. Closes on outside click, Escape and
 * selection; arrow keys, Home and End move between items.
 */
export function RowMenu({
  items,
  label = "More actions",
  title,
  className,
}: {
  items: RowMenuItem[];
  /** Accessible name of the ⋯ button, e.g. `Actions for ${description}`. */
  label?: string;
  /** Heading shown at the top of the phone sheet, e.g. the row's name. */
  title?: string;
  /** Extra classes for the ⋯ button. */
  className?: string;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerId = useId();

  function close(returnFocus: boolean) {
    setMode(null);
    setPos(null);
    if (returnFocus) triggerRef.current?.focus();
  }

  function openMenu() {
    setPos(null);
    setMode(window.matchMedia?.(PHONE).matches ? "sheet" : "popover");
  }

  function menuItems(): HTMLButtonElement[] {
    return Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? []
    );
  }

  // Place the popover under the button, right-aligned, flipping above it
  // when there's no room below and staying inside the viewport.
  useLayoutEffect(() => {
    if (mode !== "popover") return;
    const place = () => {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;
      const t = trigger.getBoundingClientRect();
      const m = menu.getBoundingClientRect();
      const left = Math.min(Math.max(EDGE, t.right - m.width), window.innerWidth - m.width - EDGE);
      let top = t.bottom + GAP;
      if (top + m.height > window.innerHeight - EDGE) {
        top = Math.max(EDGE, t.top - m.height - GAP);
      }
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [mode]);

  // Focus the first item once the menu is on screen.
  const placed = mode === "sheet" || pos !== null;
  useEffect(() => {
    const menu = menuRef.current;
    if (!mode || !placed || !menu || menu.contains(document.activeElement)) return;
    menu
      .querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
      ?.focus({ preventScroll: true });
  }, [mode, placed]);

  // Outside press closes the popover (the sheet has its own backdrop), and
  // Escape closes either, wherever focus is.
  useEffect(() => {
    if (!mode) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setMode(null);
      setPos(null);
    };
    // Capture phase, and stopped there, so Escape closes only this menu and
    // not the sheet or dialog underneath it as well.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setMode(null);
      setPos(null);
      triggerRef.current?.focus();
    };
    if (mode === "popover") document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [mode]);

  function onMenuKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    e.stopPropagation();
    const list = menuItems();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const focus = (i: number) => list[(i + list.length) % list.length]?.focus();
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        focus(at + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        focus(at < 0 ? list.length - 1 : at - 1);
        break;
      case "Home":
        e.preventDefault();
        focus(0);
        break;
      case "End":
        e.preventDefault();
        focus(list.length - 1);
        break;
      case "Tab":
        // The sheet lets Tab reach its Cancel button; the popover just closes.
        if (mode === "popover") {
          e.preventDefault();
          close(true);
        }
        break;
    }
  }

  function select(item: RowMenuItem) {
    if (item.disabled) return;
    close(true);
    item.onSelect();
  }

  const list = (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-labelledby={triggerId}
      aria-orientation="vertical"
      onKeyDown={onMenuKey}
      className="flex flex-col gap-0.5"
    >
      {items.map((item, i) => (
        <button
          key={`${item.label}-${i}`}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={() => select(item)}
          className={cn(
            "flex w-full items-center gap-3 rounded-xl px-3 text-left font-medium outline-none transition-colors",
            "hover:bg-white/[0.08] focus-visible:bg-white/[0.1] active:bg-white/[0.1] disabled:opacity-40",
            mode === "sheet" ? "min-h-[52px] text-[15px]" : "min-h-[44px] text-sm",
            item.destructive ? "text-[#ff6b8a]" : "text-zinc-100"
          )}
        >
          {item.icon != null && (
            <span aria-hidden="true" className="grid w-5 shrink-0 place-items-center leading-none [&_svg]:h-[18px] [&_svg]:w-[18px]">
              {item.icon}
            </span>
          )}
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={mode !== null}
        aria-controls={mode ? menuId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          if (mode) close(false);
          else openMenu();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (!mode && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={cn(
          "inline-grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors",
          "hover:bg-white/[0.07] hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70",
          mode && "bg-white/[0.08] text-zinc-100",
          className
        )}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>

      {mode === "popover" &&
        createPortal(
          <div className="splitzy" onClick={stop} onPointerDown={stop} onMouseDown={stop}>
            <div
              className="glass-sheet splitzy-pop-in fixed z-[10005] min-w-[200px] max-w-[min(280px,calc(100vw-16px))] rounded-2xl p-1.5"
              style={
                pos
                  ? { top: pos.top, left: pos.left }
                  : { top: 0, left: 0, visibility: "hidden" }
              }
            >
              {list}
            </div>
          </div>,
          document.body
        )}

      {mode === "sheet" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title ?? label}
            className="splitzy fixed inset-0 z-[10005] flex items-end"
            onClick={stop}
            onPointerDown={stop}
            onMouseDown={stop}
          >
            <div
              aria-hidden="true"
              className="splitzy-fade-in absolute inset-0 bg-black/55 backdrop-blur-[2px]"
              onClick={() => close(true)}
            />
            <div className="glass-sheet splitzy-sheet-up sheet-safe relative w-full rounded-t-[28px] px-3 pt-2">
              <div aria-hidden="true" className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-white/25" />
              {title && (
                <p className="truncate px-3 pb-2 text-center text-xs font-medium text-zinc-400">
                  {title}
                </p>
              )}
              {list}
              <button
                type="button"
                onClick={() => close(true)}
                className="mt-2 min-h-[52px] w-full rounded-2xl bg-white/[0.07] text-[15px] font-semibold text-zinc-200 transition-colors active:bg-white/[0.12]"
              >
                Cancel
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
