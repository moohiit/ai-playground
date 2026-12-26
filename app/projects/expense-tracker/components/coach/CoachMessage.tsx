"use client";

import { Sparkles } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { ActionCard } from "./ActionCard";
import { CoachCards } from "./CoachCards";
import type { CoachAction } from "./stream";
import type { ActionRun, CoachMessage as Msg } from "./useCoachChat";

/**
 * One turn of the conversation. A reply that hasn't started shows the
 * coach's status as a shimmering line; then the text streams in with a
 * caret, and cards, action cards and follow-ups sit underneath.
 */
export function CoachMessage({
  message,
  latest,
  busy,
  actionRuns,
  onConfirm,
  onDismiss,
  onOpenTab,
  onFollowup,
}: {
  message: Msg;
  /** The newest assistant reply: only it offers follow-ups. */
  latest: boolean;
  busy: boolean;
  actionRuns: Record<string, ActionRun>;
  onConfirm: (action: CoachAction) => void;
  onDismiss: (action: CoachAction) => void;
  onOpenTab: (tab: string) => void;
  onFollowup: (text: string) => void;
}) {
  if (message.role === "user") {
    return (
      <div className="splitzy-fade-in flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[20px] rounded-br-md bg-gradient-to-br from-brand-500 to-brand-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-[0_10px_24px_-14px_rgba(99,102,241,0.9)] sm:max-w-[75%]">
          <span className="sr-only">You: </span>
          {message.content}
        </div>
      </div>
    );
  }

  const waiting = message.streaming && !message.content;
  const cards = message.cards ?? [];
  const actions = message.actions ?? [];
  const followups = latest && !busy ? message.followups ?? [] : [];

  return (
    <div className="splitzy-fade-in flex flex-col items-start gap-2">
      {waiting ? (
        <StatusLine text={message.status} />
      ) : (
        <div
          aria-busy={message.streaming || undefined}
          className="max-w-[88%] whitespace-pre-wrap break-words rounded-[20px] rounded-bl-md bg-white/[0.07] px-4 py-2.5 text-sm leading-relaxed text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] sm:max-w-[78%]"
        >
          <span className="sr-only">Coach: </span>
          {message.content}
          {message.streaming && (
            <span
              aria-hidden="true"
              className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[3px] rounded-full bg-brand-400 motion-safe:animate-pulse"
            />
          )}
          {message.stopped && <span className="mt-1 block text-[11px] text-zinc-500">Stopped</span>}
        </div>
      )}

      {(cards.length > 0 || actions.length > 0) && (
        <div className="flex w-full max-w-[88%] flex-col gap-2 sm:max-w-[78%]">
          <CoachCards cards={cards} />
          {actions.map((a) => (
            <ActionCard
              key={a.id}
              action={a}
              run={actionRuns[a.id]}
              onConfirm={() => onConfirm(a)}
              onDismiss={() => onDismiss(a)}
              onOpen={onOpenTab}
            />
          ))}
        </div>
      )}

      {followups.length > 0 && (
        <div role="group" aria-label="Suggested questions" className="flex max-w-full flex-wrap gap-2 pt-0.5">
          {followups.map((f, i) => (
            <button
              key={`${i}-${f}`}
              type="button"
              onClick={() => onFollowup(f)}
              className="splitzy-pop-in min-h-[44px] max-w-full rounded-full bg-white/[0.06] px-4 text-left text-xs font-medium text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] ring-1 ring-brand-400/20 transition-colors hover:bg-white/[0.1] hover:text-white"
            >
              {f}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Looking at your expenses…" with a light sweeping across it (still under reduced motion). */
function StatusLine({ text }: { text?: string }) {
  return (
    <div
      role="status"
      className="flex max-w-[88%] items-center gap-2 rounded-[20px] rounded-bl-md bg-white/[0.07] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
    >
      <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-300 motion-safe:animate-pulse" />
      <span
        className={cn(
          "truncate text-sm text-zinc-400",
          "motion-safe:bg-[linear-gradient(90deg,currentColor_0%,currentColor_35%,#8b5cf6_50%,currentColor_65%,currentColor_100%)]",
          "motion-safe:bg-[length:200%_100%] motion-safe:bg-clip-text motion-safe:[-webkit-text-fill-color:transparent]",
          "motion-safe:animate-[shimmer_1.8s_linear_infinite]"
        )}
      >
        {text || "Thinking…"}
      </span>
    </div>
  );
}
