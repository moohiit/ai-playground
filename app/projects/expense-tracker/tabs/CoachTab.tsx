"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HandCoins, History, Repeat, Sparkles, Square, SquarePen, Target, UtensilsCrossed } from "lucide-react";
import { useAuth } from "../../../../lib/authContext";
import { EmptyState, useReducedMotion } from "../ui";
import { emitExpenseSaved, navigateTo } from "../components/shell/events";
import { CoachMessage } from "../components/coach/CoachMessage";
import { HistorySheet } from "../components/coach/HistorySheet";
import { COACH_MAX_MESSAGE, type CoachAction } from "../components/coach/stream";
import { useCoachChat } from "../components/coach/useCoachChat";

/** Other screens (Home's "Ask coach") leave a question here; it is read once. */
export const COACH_PREFILL_KEY = "splitzy:coach-prefill";
/** The open chat, so leaving the tab (it unmounts) and coming back picks it up again. */
const CURRENT_CHAT_KEY = "splitzy:coach-chat";

const STARTERS = [
  { icon: UtensilsCrossed, text: "How much did I spend on food last month?" },
  { icon: HandCoins, text: "Who owes me the most?" },
  { icon: Target, text: "Set a ₹5,000 food budget" },
  { icon: Repeat, text: "Which subscriptions should I review?" },
];

const headerButton =
  "inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50";

export function CoachTab() {
  const { authFetch } = useAuth();

  const onActionDone = useCallback((action: CoachAction) => {
    // Budgets, Goals and Recurring load fresh when their tab opens; Home and
    // an open group listen for this.
    if (action.kind === "add_expense") {
      const body = action.request.body as { groupId?: unknown } | null;
      emitExpenseSaved(typeof body?.groupId === "string" ? { groupId: body.groupId } : {});
    }
  }, []);

  const coach = useCoachChat({ authFetch, onActionDone });
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  // Follow the reply down unless the person has scrolled up to read.
  const stickRef = useRef(true);
  const reduced = useReducedMotion();

  // On open: a question handed over from another screen goes in the box (not
  // sent) and starts a fresh chat; otherwise pick up the chat left open.
  const { open: openChat } = coach;
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try {
      const q = sessionStorage.getItem(COACH_PREFILL_KEY);
      if (q) {
        sessionStorage.removeItem(COACH_PREFILL_KEY);
        setInput(q.slice(0, COACH_MAX_MESSAGE));
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }
      const last = sessionStorage.getItem(CURRENT_CHAT_KEY);
      if (last) openChat(last, { quiet: true });
    } catch {
      // storage blocked (private mode): nothing to prefill or restore
    }
  }, [openChat]);

  useEffect(() => {
    if (!started.current) return;
    try {
      if (coach.chatId) sessionStorage.setItem(CURRENT_CHAT_KEY, coach.chatId);
      else sessionStorage.removeItem(CURRENT_CHAT_KEY);
    } catch {
      // storage blocked: the chat just won't come back after a tab switch
    }
  }, [coach.chatId]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickRef.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced || coach.streaming ? "auto" : "smooth" });
  }, [coach.messages, coach.streaming, coach.error, coach.loadingChat, reduced]);

  function submit(text: string) {
    if (!coach.send(text)) return;
    setInput("");
    stickRef.current = true;
  }

  function startNew() {
    coach.reset();
    setInput("");
    stickRef.current = true;
    inputRef.current?.focus();
  }

  const closeHistory = useCallback(() => {
    setHistoryOpen(false);
    // Back to the History button, unless the sheet already moved focus (New chat → the box).
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) historyButtonRef.current?.focus();
    });
  }, []);

  const hasChat = coach.messages.length > 0 || !!coach.chatId;
  const lastAssistant = (() => {
    for (let i = coach.messages.length - 1; i >= 0; i--) {
      if (coach.messages[i].role === "assistant") return coach.messages[i].key;
    }
    return null;
  })();

  return (
    <div className="glass flex h-[calc(100vh-16rem)] supports-[height:100dvh]:h-[calc(100dvh-16rem)] min-h-[440px] flex-col overflow-hidden rounded-[28px]">
      <div className="flex items-center gap-3 border-b border-zinc-800/60 px-5 py-3.5">
        <span
          aria-hidden="true"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500/40 to-fuchsia-500/30 text-brand-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
        >
          <Sparkles className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-zinc-50">Spending coach</h2>
          <p className="truncate text-[11px] text-zinc-400">
            {coach.title || "Answers from your own numbers · not financial advice"}
          </p>
        </div>
        <div className="-mr-2 flex shrink-0 items-center">
          <button
            ref={historyButtonRef}
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={historyOpen}
            aria-label="Saved chats"
            className={headerButton}
          >
            <History aria-hidden="true" className="h-4 w-4" />
            <span className="hidden sm:inline">History</span>
          </button>
          {hasChat && (
            <button type="button" onClick={startNew} aria-label="New chat" className={headerButton}>
              <SquarePen aria-hidden="true" className="h-4 w-4" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          )}
        </div>
      </div>

      <section
        ref={scrollRef}
        aria-label="Conversation with your spending coach"
        aria-busy={coach.loadingChat || undefined}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5"
      >
        {coach.loadingChat ? (
          <ChatSkeleton />
        ) : coach.messages.length === 0 ? (
          !coach.error && (
            <div className="flex min-h-full flex-col items-center justify-center">
              <EmptyState
                compact
                icon={<Sparkles />}
                title="Ask me about your money"
                text="I can look up your spending, see who owes you, and set budgets or goals when you say so. I only use your own data."
              />
              <div className="flex max-w-md flex-wrap justify-center gap-2 px-2">
                {STARTERS.map((s) => (
                  <button
                    key={s.text}
                    type="button"
                    onClick={() => submit(s.text)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-colors hover:bg-white/[0.1] hover:text-white"
                  >
                    <s.icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-300" />
                    {s.text}
                  </button>
                ))}
              </div>
            </div>
          )
        ) : (
          coach.messages.map((m) => (
            <CoachMessage
              key={m.key}
              message={m}
              latest={m.key === lastAssistant}
              busy={coach.streaming}
              actionRuns={coach.actionRuns}
              onConfirm={(a) => coach.confirmAction(m.key, a)}
              onDismiss={(a) => coach.dismissAction(m.key, a)}
              onOpenTab={(tab) => navigateTo(tab)}
              onFollowup={submit}
            />
          ))
        )}
        {coach.error && (
          <div role="alert" className="flex flex-col items-center gap-1 text-center">
            <p className="text-xs text-rose-300">{coach.error.message}</p>
            {coach.error.retry && (
              <button
                type="button"
                onClick={() => {
                  stickRef.current = true;
                  coach.retry();
                }}
                disabled={coach.streaming}
                className="min-h-[44px] rounded-xl px-3 text-xs font-semibold text-brand-300 transition-colors hover:bg-white/[0.06] hover:text-brand-200"
              >
                Try again
              </button>
            )}
          </div>
        )}
      </section>

      {/* The finished reply is read out once here, not word by word. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {coach.announcement}
      </p>

      <form
        className="border-t border-zinc-800/60 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask your coach…"
            aria-label="Message your coach"
            enterKeyHint="send"
            maxLength={COACH_MAX_MESSAGE}
            disabled={coach.loadingChat}
            className="min-h-[44px] w-full rounded-full border border-zinc-800 bg-zinc-950/60 px-4 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500/60 focus:outline-none disabled:opacity-60"
          />
          {coach.streaming ? (
            <button
              type="button"
              onClick={coach.stop}
              aria-label="Stop reply"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-transform active:scale-95 motion-reduce:active:scale-100"
            >
              <Square aria-hidden="true" className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() || coach.loadingChat}
              aria-label="Send"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-600 text-white shadow-[0_8px_20px_-10px_rgba(99,102,241,0.9)] transition-transform active:scale-95 disabled:opacity-40 disabled:active:scale-100 motion-reduce:active:scale-100"
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          )}
        </div>
      </form>

      {historyOpen && (
        <HistorySheet
          authFetch={authFetch}
          currentId={coach.chatId}
          onOpen={(id) => {
            stickRef.current = true;
            coach.open(id);
          }}
          onNew={startNew}
          onDeleted={(id) => {
            if (id === coach.chatId) coach.reset();
          }}
          onClose={closeHistory}
        />
      )}
    </div>
  );
}

/** Placeholder bubbles while a saved chat loads. */
function ChatSkeleton() {
  return (
    <div role="status" aria-label="Loading chat" className="flex flex-col gap-3">
      {[
        ["justify-end", "w-2/5"],
        ["justify-start", "w-3/4"],
        ["justify-end", "w-1/3"],
        ["justify-start", "w-2/3"],
      ].map(([side, width], i) => (
        <div key={i} className={`flex ${side}`}>
          <div className={`splitzy-skeleton h-11 ${width} rounded-[20px]`} />
        </div>
      ))}
    </div>
  );
}
