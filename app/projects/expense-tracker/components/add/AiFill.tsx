"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "../../../../../lib/utils";
import { useAuth } from "../../../../../lib/authContext";

/** What /parse returns: a personal draft, never saved by the server. */
export type AiDraft = {
  type?: "personal" | "group";
  direction?: "expense" | "income";
  amount?: number;
  currency?: string;
  category?: string;
  description?: string;
  date?: string;
};

/**
 * "Type it the way you'd say it": free text goes to the same /parse endpoint
 * the Dashboard's quick add used, and the draft fills the sheet's fields.
 */
export function AiFill({ onDraft }: { onDraft: (draft: AiDraft) => void }) {
  const { authFetch } = useAuth();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filled, setFilled] = useState(false);

  async function run() {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    setError(null);
    setFilled(false);
    try {
      const res = await authFetch("/api/projects/expense-tracker/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't understand that");
      onDraft((data.draft ?? {}) as AiDraft);
      setText("");
      setFilled(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't understand that");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div
        className={cn(
          "relative flex items-center gap-2 rounded-2xl border bg-gradient-to-r from-brand-500/[0.12] via-white/[0.03] to-fuchsia-500/[0.1] p-1.5 pl-3 transition-colors",
          busy ? "!border-brand-400/50" : "!border-white/10 focus-within:!border-brand-400/50"
        )}
      >
        <Sparkles
          aria-hidden="true"
          className={cn("h-4 w-4 shrink-0 text-brand-300", busy && "animate-pulse motion-reduce:animate-none")}
        />
        <label htmlFor="splitzy-ai-text" className="sr-only">
          Describe it in words and Splitzy fills the form
        </label>
        <input
          id="splitzy-ai-text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (filled) setFilled(false);
          }}
          onKeyDown={(e) => {
            // Inside the sheet's form: Enter reads the text instead of saving.
            if (e.key === "Enter") {
              e.preventDefault();
              run();
            }
          }}
          placeholder="Type it: 250 coffee yesterday"
          enterKeyHint="go"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        <button
          type="button"
          onClick={run}
          disabled={busy || !text.trim()}
          className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-r from-brand-600 to-brand-500 px-3.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] transition-[opacity,transform] active:scale-95 disabled:opacity-40 motion-reduce:transition-none"
        >
          {busy ? "Reading…" : "Fill"}
        </button>
      </div>
      <div aria-live="polite" className="min-h-0">
        {error && <p className="mt-1.5 px-1 text-xs text-[#ff6b8a]">{error}</p>}
        {filled && !error && (
          <p className="mt-1.5 px-1 text-xs text-brand-300">Filled in from your text. Check it, then save.</p>
        )}
      </div>
    </div>
  );
}
