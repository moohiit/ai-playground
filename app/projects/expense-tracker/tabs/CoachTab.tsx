"use client";

import { useEffect, useRef, useState } from "react";
import { Compass, Scissors, Sparkles, Target, Tv } from "lucide-react";
import { cn } from "../../../../lib/utils";
import { useAuth } from "../../../../lib/authContext";
import { EmptyState, useReducedMotion } from "../ui";

type Msg = { role: "user" | "assistant"; content: string };

const STARTERS = [
  { icon: Compass, text: "Where is most of my money going?" },
  { icon: Scissors, text: "Where can I cut spending this month?" },
  { icon: Target, text: "Am I on track for my budget?" },
  { icon: Tv, text: "Which subscriptions should I review?" },
];

export function CoachTab() {
  const { authFetch } = useAuth();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: reduced ? "auto" : "smooth",
    });
  }, [messages, sending, reduced]);

  async function ask(history: Msg[]) {
    setError(null);
    setSending(true);
    try {
      const res = await authFetch("/api/projects/expense-tracker/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-12) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Coach is unavailable");
      setMessages((m) => [...m, { role: "assistant", content: data.reply }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Coach is unavailable");
    } finally {
      setSending(false);
    }
  }

  function send(text: string) {
    const content = text.trim();
    if (!content || sending) return;
    const next = [...messages, { role: "user" as const, content }];
    setMessages(next);
    setInput("");
    ask(next);
  }

  // After a failure the question is already on screen; ask it again as is.
  function retry() {
    if (sending || messages.length === 0) return;
    if (messages[messages.length - 1].role !== "user") return;
    ask(messages);
  }

  const canRetry = !!error && messages.length > 0 && messages[messages.length - 1].role === "user";

  return (
    <div className="glass flex h-[calc(100vh-16rem)] supports-[height:100dvh]:h-[calc(100dvh-16rem)] min-h-[440px] flex-col overflow-hidden rounded-[28px]">
      <div className="flex items-center gap-3 border-b border-zinc-800/60 px-5 py-3.5">
        <span
          aria-hidden="true"
          className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500/40 to-fuchsia-500/30 text-brand-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
        >
          <Sparkles className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-zinc-50">Spending coach</h2>
          <p className="text-[11px] text-zinc-400">Answers from your own numbers · not financial advice</p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setError(null);
              inputRef.current?.focus();
            }}
            disabled={sending}
            className="ml-auto inline-flex min-h-[44px] items-center rounded-xl px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-50"
          >
            New chat
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="Conversation with your spending coach"
        className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5"
      >
        {messages.length === 0 ? (
          <div className="flex min-h-full flex-col items-center justify-center">
            <EmptyState
              compact
              icon={<Sparkles />}
              title="Ask me about your money"
              text="Where it goes, what to cut, how your budgets are doing. I only look at your own data."
            />
            <div className="flex max-w-md flex-wrap justify-center gap-2 px-2">
              {STARTERS.map((s) => (
                <button
                  key={s.text}
                  type="button"
                  onClick={() => send(s.text)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-colors hover:bg-white/[0.1] hover:text-white"
                >
                  <s.icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-300" />
                  {s.text}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              className={cn(
                "splitzy-fade-in flex",
                m.role === "user" ? "justify-end" : "justify-start"
              )}
            >
              <div
                className={cn(
                  "max-w-[85%] whitespace-pre-wrap px-4 py-2.5 text-sm leading-relaxed sm:max-w-[75%]",
                  m.role === "user"
                    ? "rounded-[20px] rounded-br-md bg-gradient-to-br from-brand-500 to-brand-600 text-white shadow-[0_10px_24px_-14px_rgba(99,102,241,0.9)]"
                    : "rounded-[20px] rounded-bl-md bg-white/[0.07] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                )}
              >
                <span className="sr-only">{m.role === "user" ? "You: " : "Coach: "}</span>
                {m.content}
              </div>
            </div>
          ))
        )}
        {sending && (
          <div className="flex justify-start" role="status" aria-label="Coach is thinking">
            <div className="flex items-center gap-1 rounded-[20px] rounded-bl-md bg-white/[0.07] px-4 py-3.5">
              {[0, 1, 2].map((d) => (
                <span
                  key={d}
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-zinc-300 motion-safe:animate-bounce"
                  style={{ animationDelay: `${d * 140}ms` }}
                />
              ))}
            </div>
          </div>
        )}
        {error && (
          <div role="alert" className="flex flex-col items-center gap-1 text-center">
            <p className="text-xs text-[#ff8fab]">{error}</p>
            {canRetry && (
              <button
                type="button"
                onClick={retry}
                className="min-h-[44px] rounded-xl px-3 text-xs font-semibold text-brand-300 transition-colors hover:bg-white/[0.06] hover:text-brand-200"
              >
                Try again
              </button>
            )}
          </div>
        )}
      </div>

      <form
        className="border-t border-zinc-800/60 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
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
            disabled={sending}
            className="min-h-[44px] w-full rounded-full border border-zinc-800 bg-zinc-950/60 px-4 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-brand-500/60 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-600 text-white shadow-[0_8px_20px_-10px_rgba(99,102,241,0.9)] transition-transform active:scale-95 disabled:opacity-40 disabled:active:scale-100 motion-reduce:active:scale-100"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        </div>
      </form>
    </div>
  );
}
