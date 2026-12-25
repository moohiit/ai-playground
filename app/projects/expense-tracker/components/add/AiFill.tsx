"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ClipboardPaste, Mic, Sparkles, Square, TriangleAlert } from "lucide-react";
import { cn, localISODate } from "../../../../../lib/utils";
import { useAuth } from "../../../../../lib/authContext";
import { draftsOf, type AiDraft, type ParseResponse } from "./smartDraft";
import { useDictation } from "./useDictation";

export type { AiDraft } from "./smartDraft";

const MAX_TEXT = 1500;
/** About four lines of the box, then it scrolls. */
const MAX_BOX_PX = 96;

/**
 * "Type it the way you'd say it": a note, several entries at once, a shared
 * expense with people from the groups, or a pasted bank SMS / UPI message.
 * One entry fills the sheet's fields (onDraft); several go to a review list
 * (onDrafts). Warnings about anything left to pick show under the box.
 */
export function AiFill({
  onDraft,
  onDrafts,
  groupId,
}: {
  onDraft: (draft: AiDraft) => void;
  onDrafts: (drafts: AiDraft[], warnings: string[]) => void;
  /** The group the sheet is on, if any: "split with everyone" means it. */
  groupId?: string;
}) {
  const { authFetch } = useAuth();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [filled, setFilled] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Grow with the text, up to about four lines.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_BOX_PX)}px`;
  }, [text]);

  // Speak: say the entry instead of typing it (useDictation.ts). The words
  // land in the box as they are heard, after anything already there, and stay
  // to be checked. Nothing is sent until Fill is tapped: a mis-heard sentence
  // would waste an AI request.
  const voiceBase = useRef("");
  const voiceWrote = useRef<string | null>(null);
  const voice = useDictation({
    onTranscript: (spoken) => {
      const base = voiceBase.current;
      const next = `${base}${base ? " " : ""}${spoken}`.slice(0, MAX_TEXT);
      voiceWrote.current = next;
      setText(next);
    },
    onProblem: (message, problem) => {
      // Silence is not a fault: say so quietly.
      if (problem === "no-speech") setHint(message);
      else setError(message);
    },
    onEnd: () => {
      navigator.vibrate?.(8);
      setHint("Stopped listening. Check the text, then tap Fill.");
    },
  });

  function toggleVoice() {
    if (voice.listening) {
      voice.stop();
      return;
    }
    // Tapped again while the browser is still asking for the microphone.
    if (voice.pending()) {
      voice.cancel();
      return;
    }
    if (busy) return;
    setError(null);
    setHint(null);
    setFilled(null);
    voiceBase.current = text.trim();
    voiceWrote.current = null;
    navigator.vibrate?.(8);
    voice.start();
  }

  async function run(source?: string) {
    const t = (source ?? text).trim().slice(0, MAX_TEXT);
    if (!t || busy) return;
    // The box empties when the answer lands; late words must not refill it.
    voice.cancel();
    setBusy(true);
    setError(null);
    setHint(null);
    setWarnings([]);
    setFilled(null);
    try {
      const res = await authFetch("/api/projects/expense-tracker/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t, groupId: groupId || undefined, today: localISODate() }),
      });
      const data = (await res.json().catch(() => ({}))) as ParseResponse;
      const drafts = res.ok ? draftsOf(data) : [];
      if (drafts.length === 0) {
        throw new Error(data.error ?? "Couldn't understand that — try rephrasing, or fill it in below.");
      }
      setText("");
      if (drafts.length > 1) {
        onDrafts(drafts, data.warnings ?? []);
        return;
      }
      onDraft(drafts[0]);
      setWarnings(data.warnings ?? []);
      setFilled(
        drafts[0].groupName
          ? `Filled in for ${drafts[0].groupName}. Check it, then save.`
          : "Filled in from your text. Check it, then save."
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't understand that");
    } finally {
      setBusy(false);
    }
  }

  // Paste: read the clipboard and parse it straight away. Browsers that
  // won't share it (or a refused permission) fall back to a normal paste.
  async function paste() {
    if (busy) return;
    setError(null);
    setHint(null);
    try {
      if (!navigator.clipboard?.readText) throw new Error("unsupported");
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        setHint("Nothing to paste. Copy the message first.");
        return;
      }
      setText(clip.slice(0, MAX_TEXT));
      await run(clip);
    } catch {
      boxRef.current?.focus();
      setHint("Your browser kept the clipboard private. Paste into the box, then tap Fill.");
    }
  }

  return (
    <div>
      <div
        className={cn(
          "relative flex items-end gap-2 rounded-2xl border bg-gradient-to-r from-brand-500/[0.12] via-white/[0.03] to-fuchsia-500/[0.1] p-1.5 pl-3 transition-colors",
          busy ? "!border-brand-400/50" : "!border-white/10 focus-within:!border-brand-400/50"
        )}
      >
        <Sparkles
          aria-hidden="true"
          className={cn(
            "mb-3.5 h-4 w-4 shrink-0 text-brand-300",
            busy && "animate-pulse motion-reduce:animate-none"
          )}
        />
        <label htmlFor="splitzy-ai-text" className="sr-only">
          Describe it in words, or paste a bank SMS, and Splitzy fills the form
        </label>
        <textarea
          id="splitzy-ai-text"
          ref={boxRef}
          rows={1}
          value={text}
          maxLength={MAX_TEXT}
          onChange={(e) => {
            // Typing takes over from the mic.
            if (voice.listening && e.target.value !== voiceWrote.current) voice.cancel();
            setText(e.target.value);
            if (filled) setFilled(null);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            // Inside the sheet's form: Enter reads the text instead of
            // saving; Shift+Enter starts a new line (one entry per line).
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              run();
            }
          }}
          placeholder="dinner 1200 with Rahul, I paid · or paste a bank SMS"
          enterKeyHint="go"
          autoComplete="off"
          aria-describedby="splitzy-ai-help"
          className="min-w-0 flex-1 resize-none self-center bg-transparent py-2.5 text-sm leading-5 text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        <button
          type="button"
          onClick={() => run()}
          disabled={busy || !text.trim()}
          className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-r from-brand-600 to-brand-500 px-3.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] transition-[opacity,transform] active:scale-95 disabled:opacity-40 motion-reduce:transition-none"
        >
          {busy ? "Reading…" : "Fill"}
        </button>
      </div>

      <div className="mt-2 flex items-center gap-2 px-0.5">
        <button
          type="button"
          onClick={paste}
          disabled={busy}
          aria-label="Paste and fill in"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border !border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-zinc-200 transition-colors hover:bg-white/[0.08] hover:text-zinc-50 active:scale-95 disabled:opacity-50 motion-reduce:transition-none"
        >
          <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5 text-brand-300" />
          Paste
        </button>
        {voice.supported && (
          <button
            type="button"
            onClick={toggleVoice}
            disabled={busy}
            aria-label={voice.listening ? "Stop listening" : "Speak the entry"}
            className={cn(
              "inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors active:scale-95 disabled:opacity-50 motion-reduce:transition-none",
              voice.listening
                ? "!border-[#ff6b8a]/50 bg-[#ff6b8a]/10 text-[#ff6b8a]"
                : "!border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08] hover:text-zinc-50"
            )}
          >
            {voice.listening ? (
              <Square
                aria-hidden="true"
                className="h-3 w-3 animate-pulse fill-current motion-reduce:animate-none"
              />
            ) : (
              <Mic aria-hidden="true" className="h-3.5 w-3.5 text-brand-300" />
            )}
            {voice.listening ? "Stop" : "Speak"}
          </button>
        )}
        <p id="splitzy-ai-help" className="min-w-0 text-[11px] leading-snug text-zinc-500">
          {voice.listening
            ? "Listening. Tap Stop when you're done, then check it and tap Fill."
            : "Several at once work too: coffee 120, uber 340"}
        </p>
      </div>

      <div aria-live="polite" className="min-h-0">
        {error && <p className="mt-1.5 px-1 text-xs text-[#ff6b8a]">{error}</p>}
        {hint && !error && <p className="mt-1.5 px-1 text-xs text-zinc-400">{hint}</p>}
        {warnings.length > 0 && (
          <ul className="mt-1.5 flex flex-col gap-1 px-1">
            {warnings.map((w) => (
              <li key={w} className="flex items-start gap-1.5 text-xs text-amber-300">
                <TriangleAlert aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}
        {filled && !error && <p className="mt-1.5 px-1 text-xs text-brand-300">{filled}</p>}
      </div>
    </div>
  );
}
