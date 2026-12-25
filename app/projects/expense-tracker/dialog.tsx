"use client";

import { useEffect, useRef, useState } from "react";

/**
 * In-app replacement for window.alert and window.confirm.
 *
 * The browser dialogs are unstyled, block the tab, and look nothing like the
 * app. showAlert(message) and confirmDialog(message) draw the same thing in
 * the app's own style through <DialogHost />, mounted once at the root.
 * confirmDialog resolves true or false, so a call site reads
 * `if (!(await confirmDialog("Delete?"))) return;`.
 */
type Spec =
  | { id: number; kind: "alert"; title?: string; message: string; resolve: () => void }
  | {
      id: number;
      kind: "confirm";
      title?: string;
      message: string;
      confirmText: string;
      cancelText: string;
      destructive: boolean;
      resolve: (ok: boolean) => void;
    };

type Listener = (queue: Spec[]) => void;

let queue: Spec[] = [];
let seq = 0;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) listener(queue);
}

function push(spec: Spec) {
  queue = [...queue, spec];
  emit();
}

function remove(id: number) {
  queue = queue.filter((d) => d.id !== id);
  emit();
}

export function showAlert(message: string, title?: string): Promise<void> {
  return new Promise((resolve) => {
    push({ id: ++seq, kind: "alert", title, message, resolve });
  });
}

export function confirmDialog(
  message: string,
  opts: {
    title?: string;
    confirmText?: string;
    cancelText?: string;
    /** Red primary button, for deletes and other one-way actions. */
    destructive?: boolean;
  } = {}
): Promise<boolean> {
  return new Promise((resolve) => {
    push({
      id: ++seq,
      kind: "confirm",
      title: opts.title,
      message,
      confirmText: opts.confirmText ?? "OK",
      cancelText: opts.cancelText ?? "Cancel",
      destructive: opts.destructive ?? false,
      resolve,
    });
  });
}

export function DialogHost() {
  const [items, setItems] = useState<Spec[]>([]);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Where focus was before the first dialog opened; it goes back there after
  // the last one closes.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const current = items[0];

  useEffect(() => {
    listeners.add(setItems);
    setItems(queue);
    return () => {
      listeners.delete(setItems);
    };
  }, []);

  // Enter confirms, Escape cancels — what the browser dialogs did. Listening
  // on window in the capture phase and stopping there keeps the keys away
  // from a sheet open underneath, which would otherwise close on Escape too.
  useEffect(() => {
    if (!current) {
      const back = returnFocusRef.current;
      returnFocusRef.current = null;
      // Only if nothing else has taken focus since, such as a sheet the
      // caller opened after the answer.
      const idle = !document.activeElement || document.activeElement === document.body;
      if (back?.isConnected && idle) back.focus();
      return;
    }
    if (!returnFocusRef.current && document.activeElement instanceof HTMLElement) {
      returnFocusRef.current = document.activeElement;
    }
    primaryRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const card = cardRef.current;
      const onButton =
        document.activeElement instanceof HTMLButtonElement && !!card?.contains(document.activeElement);
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        settle(false);
      } else if (e.key === "Enter") {
        e.stopPropagation();
        // A focused button answers for itself, so Enter on Cancel cancels.
        if (onButton) return;
        e.preventDefault();
        settle(true);
      } else if (e.key === "Tab" && card) {
        // Keep focus on the dialog's buttons while it is open.
        const buttons = Array.from(card.querySelectorAll<HTMLButtonElement>("button"));
        if (buttons.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : (at + 1) % buttons.length;
        buttons[next].focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // settle closes over `current`; re-bind when the dialog changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  if (!current) return null;

  function settle(ok: boolean) {
    if (!current) return;
    remove(current.id);
    if (current.kind === "alert") current.resolve();
    else current.resolve(ok);
  }

  const isConfirm = current.kind === "confirm";
  const destructive = isConfirm && current.destructive;

  return (
    // Glass alert, centred like the iPhone's own. Portalled sheets sit at
    // z-index 9999; this stays above them and below celebrations (10050).
    <div className="splitzy fixed inset-0 z-[10000] flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        className="splitzy-fade-in absolute inset-0 bg-black/60 backdrop-blur-[3px]"
        onMouseDown={() => settle(false)}
      />
      <div
        ref={cardRef}
        key={current.id}
        role={isConfirm ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={current.title ? "app-dialog-title" : undefined}
        aria-describedby="app-dialog-message"
        className="glass-sheet splitzy-pop-in relative w-full max-w-sm rounded-[28px] p-5 text-center sm:p-6"
      >
        {destructive && (
          <div
            aria-hidden="true"
            className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-red-500/10 text-red-400 ring-1 ring-inset ring-red-500/25"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18" />
              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
          </div>
        )}
        {current.title && (
          <h2 id="app-dialog-title" className="text-[17px] font-semibold leading-snug text-zinc-50">
            {current.title}
          </h2>
        )}
        <p
          id="app-dialog-message"
          className={`whitespace-pre-line text-sm leading-6 text-zinc-300 ${current.title ? "mt-1.5" : ""}`}
        >
          {current.message}
        </p>
        <div className={`mt-5 grid gap-2 ${isConfirm ? "grid-cols-2" : "grid-cols-1"}`}>
          {isConfirm && (
            <button
              type="button"
              onClick={() => settle(false)}
              className="min-h-[44px] rounded-2xl border border-white/10 bg-white/[0.06] px-4 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/[0.1] hover:text-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60"
            >
              {current.cancelText}
            </button>
          )}
          <button
            ref={primaryRef}
            type="button"
            onClick={() => settle(true)}
            className={`min-h-[44px] rounded-2xl px-4 text-sm font-semibold text-white transition-[filter,transform] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 ${
              destructive ? "bg-red-600 hover:bg-red-500" : "bg-brand-600"
            }`}
          >
            {isConfirm ? current.confirmText : "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
