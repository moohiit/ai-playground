"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessagesSquare, SquarePen, Trash2, X } from "lucide-react";
import { cn, relativeTime } from "../../../../../lib/utils";
import { confirmDialog } from "../../dialog";
import { EmptyState, RowMenu, SkeletonList } from "../../ui";
import { COACH_CHATS_PATH, toChatSummaries, type CoachChatSummary } from "./stream";

type AuthFetch = (url: string, opts?: RequestInit) => Promise<Response>;

/**
 * Saved coach chats: a bottom sheet on phones, a centred panel from sm up.
 * Tap a chat to open it; ⋯ deletes it. "New chat" starts fresh.
 */
export function HistorySheet({
  authFetch,
  currentId,
  onOpen,
  onNew,
  onDeleted,
  onClose,
}: {
  authFetch: AuthFetch;
  currentId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  /** A chat was deleted, so the screen can let go of it if it is open. */
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const [chats, setChats] = useState<CoachChatSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await authFetch(COACH_CHATS_PATH);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? "Couldn't load your chats.");
      setChats(toChatSummaries(data?.chats));
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : "Couldn't load your chats. Check your connection.");
      setChats((c) => c ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // Lock the page behind, close on Escape, start focus on Close.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A confirm raised from here owns Escape while it is up.
      if (document.getElementById("app-dialog-message")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  async function remove(chat: CoachChatSummary) {
    const ok = await confirmDialog(`Delete "${chat.title}"? This can't be undone.`, {
      title: "Delete chat",
      confirmText: "Delete",
      destructive: true,
    });
    if (!ok) return;
    const before = chats;
    setChats((list) => (list ?? []).filter((c) => c._id !== chat._id));
    try {
      const res = await authFetch(`${COACH_CHATS_PATH}/${encodeURIComponent(chat._id)}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error ?? "Couldn't delete that chat.");
      }
      setNotice(`Deleted ${chat.title}`);
      onDeleted(chat._id);
      panelRef.current?.querySelector<HTMLElement>("[data-chat-row]")?.focus({ preventScroll: true });
    } catch (e) {
      setChats(before);
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : "Couldn't delete that chat. Check your connection.");
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="splitzy fixed inset-0 z-[9999] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="coach-history-title"
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="glass-sheet sheet-safe splitzy-sheet-up relative flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] sm:max-h-[80dvh] sm:rounded-3xl"
      >
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3 sm:pt-4">
          <h2 id="coach-history-title" className="text-lg font-semibold text-zinc-100">
            Saved chats
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 pb-2">
          <button
            type="button"
            onClick={() => {
              onNew();
              onClose();
            }}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 text-sm font-semibold text-white shadow-[0_10px_24px_-14px_rgba(99,102,241,0.9)] transition-transform active:scale-[0.98] motion-reduce:active:scale-100"
          >
            <SquarePen aria-hidden="true" className="h-4 w-4" />
            New chat
          </button>
        </div>

        <p className="sr-only" aria-live="polite">
          {notice}
        </p>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4">
          {error && (
            <div role="alert" className="flex items-center justify-between gap-2 px-2 py-2">
              <p className="text-xs text-rose-300">{error}</p>
              <button
                type="button"
                onClick={load}
                className="min-h-[44px] shrink-0 rounded-xl px-3 text-xs font-semibold text-brand-300 hover:bg-white/[0.06]"
              >
                Try again
              </button>
            </div>
          )}
          {chats === null ? (
            <SkeletonList rows={4} label="Loading chats" className="px-1 pt-1" />
          ) : chats.length === 0 ? (
            !error && (
              <EmptyState
                compact
                icon={<MessagesSquare />}
                title="No saved chats yet"
                text="Your conversations with the coach show up here."
              />
            )
          ) : (
            <ul className="flex flex-col gap-1">
              {chats.map((c) => {
                const current = c._id === currentId;
                const when = c.updatedAt ? relativeTime(c.updatedAt) : "";
                return (
                  <li key={c._id} className="flex items-center gap-1">
                    <button
                      type="button"
                      data-chat-row
                      aria-current={current ? "true" : undefined}
                      onClick={() => {
                        onOpen(c._id);
                        onClose();
                      }}
                      className={cn(
                        "flex min-h-[60px] min-w-0 flex-1 flex-col justify-center rounded-2xl px-3 py-2 text-left transition-colors hover:bg-white/[0.06]",
                        current && "bg-white/[0.07] ring-1 ring-brand-400/30"
                      )}
                    >
                      <span className="flex w-full items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100">{c.title}</span>
                        {when && <span className="shrink-0 text-[11px] text-zinc-500">{when}</span>}
                      </span>
                      {c.preview && <span className="mt-0.5 line-clamp-1 text-xs text-zinc-400">{c.preview}</span>}
                    </button>
                    <RowMenu
                      label={`Actions for ${c.title}`}
                      title={c.title}
                      items={[{ label: "Delete", icon: <Trash2 />, destructive: true, onSelect: () => remove(c) }]}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
