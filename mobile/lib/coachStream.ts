// The coach's wire format and the code that reads it. No imports, so it also
// runs in Node tests. Kept in step with the web copy at
// app/projects/expense-tracker/components/coach/stream.ts; the streaming
// fetch itself is in ./streamFetch.ts.
//
// POST /api/projects/expense-tracker/coach answers with NDJSON: one JSON
// object per line — chat, status…, delta…, cards?, actions?, followups?,
// done — or an error line. Errors before streaming are plain JSON {error}.

export const COACH_PATH = "/api/projects/expense-tracker/coach";
export const COACH_CHATS_PATH = "/api/projects/expense-tracker/coach/chats";
export const COACH_MAX_MESSAGE = 1000;

export type CoachCard =
  | { kind: "stat"; label: string; value: number; currency: string; sub?: string }
  | { kind: "bars"; title: string; currency: string; items: { label: string; value: number }[] }
  | {
      kind: "list";
      title: string;
      currency: string;
      items: { label: string; value: number; sub?: string }[];
    };

export type CoachActionKind = "set_budget" | "create_goal" | "add_recurring" | "add_expense";
export type CoachActionStatus = "pending" | "done" | "dismissed";

export type CoachAction = {
  id: string;
  kind: CoachActionKind;
  title: string;
  lines: string[];
  request: { method: "POST" | "PATCH"; path: string; body: unknown };
  status: CoachActionStatus;
};

export type CoachEvent =
  | { type: "chat"; chatId: string; title: string }
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "cards"; cards: CoachCard[] }
  | { type: "actions"; actions: CoachAction[] }
  | { type: "followups"; items: string[] }
  | { type: "done"; messageId: string }
  | { type: "error"; message: string };

export type CoachChatSummary = { _id: string; title: string; preview: string; updatedAt: string };

export type CoachStoredMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  cards?: CoachCard[];
  actions?: CoachAction[];
  followups?: string[];
  createdAt?: string;
};

// ── Validation ──────────────────────────────────────────────────────────
// The server is ours, but a half-deployed or older server must not crash
// the screen: anything that doesn't match the contract is dropped.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function toItems(v: unknown, withSub: boolean): { label: string; value: number; sub?: string }[] {
  if (!Array.isArray(v)) return [];
  const out: { label: string; value: number; sub?: string }[] = [];
  for (const it of v) {
    if (!isObj(it) || !str(it.label) || !num(it.value)) continue;
    out.push(withSub && str(it.sub) ? { label: it.label, value: it.value, sub: it.sub } : { label: it.label, value: it.value });
  }
  return out;
}

export function toCoachCard(v: unknown): CoachCard | null {
  if (!isObj(v)) return null;
  const currency = str(v.currency) ? v.currency : "INR";
  if (v.kind === "stat" && str(v.label) && num(v.value)) {
    return { kind: "stat", label: v.label, value: v.value, currency, ...(str(v.sub) ? { sub: v.sub } : {}) };
  }
  if ((v.kind === "bars" || v.kind === "list") && str(v.title)) {
    const items = toItems(v.items, v.kind === "list");
    if (items.length === 0) return null;
    return v.kind === "bars"
      ? { kind: "bars", title: v.title, currency, items }
      : { kind: "list", title: v.title, currency, items };
  }
  return null;
}

const ACTION_KINDS: readonly CoachActionKind[] = ["set_budget", "create_goal", "add_recurring", "add_expense"];
const ACTION_STATUSES: readonly CoachActionStatus[] = ["pending", "done", "dismissed"];

export function toCoachAction(v: unknown): CoachAction | null {
  if (!isObj(v) || !str(v.id) || !str(v.title) || !isObj(v.request)) return null;
  if (!ACTION_KINDS.includes(v.kind as CoachActionKind)) return null;
  const r = v.request;
  if ((r.method !== "POST" && r.method !== "PATCH") || !str(r.path)) return null;
  return {
    id: v.id,
    kind: v.kind as CoachActionKind,
    title: v.title,
    lines: Array.isArray(v.lines) ? v.lines.filter(str) : [],
    request: { method: r.method, path: r.path, body: r.body },
    status: ACTION_STATUSES.includes(v.status as CoachActionStatus) ? (v.status as CoachActionStatus) : "pending",
  };
}

function list<T>(v: unknown, map: (x: unknown) => T | null): T[] {
  if (!Array.isArray(v)) return [];
  return v.map(map).filter((x): x is T => x !== null);
}

export const toCoachCards = (v: unknown) => list(v, toCoachCard);
export const toCoachActions = (v: unknown) => list(v, toCoachAction);
export const toFollowups = (v: unknown) =>
  list(v, (x) => (str(x) && x.trim() ? x.trim() : null)).slice(0, 4);

/** One parsed line → an event, or null to skip it. */
export function toCoachEvent(v: unknown): CoachEvent | null {
  if (!isObj(v)) return null;
  switch (v.type) {
    case "chat":
      return str(v.chatId) ? { type: "chat", chatId: v.chatId, title: str(v.title) ? v.title : "" } : null;
    case "status":
      return str(v.text) ? { type: "status", text: v.text } : null;
    case "delta":
      return str(v.text) ? { type: "delta", text: v.text } : null;
    case "cards":
      return { type: "cards", cards: toCoachCards(v.cards) };
    case "actions":
      return { type: "actions", actions: toCoachActions(v.actions) };
    case "followups":
      return { type: "followups", items: toFollowups(v.items) };
    case "done":
      return { type: "done", messageId: str(v.messageId) ? v.messageId : "" };
    case "error":
      return { type: "error", message: str(v.message) && v.message ? v.message : "The coach ran into a problem." };
  }
  // Untyped objects: a JSON error body, or the old server's {reply}.
  if (str(v.error)) return { type: "error", message: v.error };
  return null;
}

/** Turns an untyped legacy body ({reply}) into the events the stream would have sent. */
function legacyEvents(v: unknown): CoachEvent[] | null {
  if (!isObj(v) || v.type !== undefined) return null;
  if (str(v.reply)) return [{ type: "delta", text: v.reply }, { type: "done", messageId: "" }];
  if (str(v.error)) return [{ type: "error", message: v.error }];
  return null;
}

// ── Lines and bytes ─────────────────────────────────────────────────────

/** Splits streamed text into lines; a line cut across two chunks is held until its newline arrives. */
export function createLineSplitter(onLine: (line: string) => void) {
  let buf = "";
  return {
    push(text: string) {
      buf += text;
      let nl = buf.indexOf("\n");
      while (nl >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) onLine(line);
        nl = buf.indexOf("\n");
      }
    },
    /** The stream ended: whatever is left is the last line. */
    flush() {
      const line = buf.trim();
      buf = "";
      if (line) onLine(line);
    },
  };
}

export type Utf8Decoder = { decode(chunk: Uint8Array): string; flush(): string };

/**
 * UTF-8 decoding for engines without TextDecoder. Holds back the bytes of a
 * character split across chunks (₹ is three bytes) until the rest arrives.
 */
export function createFallbackUtf8Decoder(): Utf8Decoder {
  let pending: number[] = [];
  const need = (b: number) => (b < 0x80 ? 1 : b >> 5 === 6 ? 2 : b >> 4 === 14 ? 3 : b >> 3 === 30 ? 4 : 0);
  return {
    decode(chunk) {
      const bytes = pending.length ? pending.concat(Array.from(chunk)) : Array.from(chunk);
      pending = [];
      let out = "";
      let i = 0;
      while (i < bytes.length) {
        const b = bytes[i];
        const n = need(b);
        if (n === 0) {
          out += "\uFFFD";
          i += 1;
          continue;
        }
        if (i + n > bytes.length) {
          pending = bytes.slice(i);
          break;
        }
        let cp = n === 1 ? b : b & (0xff >> (n + 1));
        let ok = true;
        for (let k = 1; k < n; k++) {
          const c = bytes[i + k];
          if (c >> 6 !== 2) {
            ok = false;
            break;
          }
          cp = (cp << 6) | (c & 0x3f);
        }
        if (!ok || cp > 0x10ffff) {
          out += "\uFFFD";
          i += 1;
          continue;
        }
        out += String.fromCodePoint(cp);
        i += n;
      }
      return out;
    },
    flush() {
      const tail = pending.length ? "\uFFFD" : "";
      pending = [];
      return tail;
    },
  };
}

type TextDecoderLike = { decode(input?: Uint8Array, opts?: { stream?: boolean }): string };
type TextDecoderCtor = new (label?: string) => TextDecoderLike;

export function createUtf8Decoder(): Utf8Decoder {
  const TD = (globalThis as { TextDecoder?: TextDecoderCtor }).TextDecoder;
  if (!TD) return createFallbackUtf8Decoder();
  const d = new TD("utf-8");
  return { decode: (chunk) => d.decode(chunk, { stream: true }), flush: () => d.decode() };
}

// ── Responses ───────────────────────────────────────────────────────────

type ReaderLike = {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel?(reason?: unknown): Promise<void>;
};

/** The parts of a fetch Response this reads; browser fetch and expo/fetch both fit. */
export type CoachResponseLike = {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body?: { getReader(): ReaderLike } | null;
  text(): Promise<string>;
};

/** A failed request before any streaming: carries the server's own message. */
export class CoachHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "CoachHttpError";
    this.status = status;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function httpErrorMessage(status: number, body: unknown): string {
  if (isObj(body) && str(body.error) && body.error) return body.error;
  if (status === 429) return "The coach is taking a breather. Try again in a little while.";
  if (status >= 500) return "The coach is unavailable right now. Try again soon.";
  return "Something went wrong. Try again.";
}

/**
 * Reads a coach response and hands each event to `onEvent`, in order.
 * Throws CoachHttpError for a non-2xx answer. A plain JSON body (an older
 * server's {reply}) comes through as one delta and a done. Lines that
 * aren't valid JSON are skipped.
 */
export async function readCoachResponse(
  res: CoachResponseLike,
  onEvent: (e: CoachEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new CoachHttpError(httpErrorMessage(res.status, parseJson(text)), res.status);
  }

  const splitter = createLineSplitter((line) => {
    const ev = toCoachEvent(parseJson(line));
    if (ev) onEvent(ev);
  });

  const type = (res.headers.get("content-type") ?? "").toLowerCase();
  const streamed = type.includes("ndjson") && !!res.body && typeof res.body.getReader === "function";

  if (!streamed) {
    const text = await res.text();
    const legacy = legacyEvents(parseJson(text.trim()));
    if (legacy) {
      legacy.forEach(onEvent);
      return;
    }
    splitter.push(text);
    splitter.flush();
    return;
  }

  const reader = res.body!.getReader();
  const decoder = createUtf8Decoder();
  for (;;) {
    if (signal?.aborted) {
      await reader.cancel?.().catch(() => undefined);
      throw abortError();
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.length) splitter.push(decoder.decode(value));
  }
  splitter.push(decoder.flush());
  splitter.flush();
}

function abortError(): Error {
  const e = new Error("Stopped");
  e.name = "AbortError";
  return e;
}

/** True for the error a fetch or reader throws once its signal aborts. */
export function isAbortError(e: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return isObj(e) && (e as { name?: unknown }).name === "AbortError";
}

// ── Actions ─────────────────────────────────────────────────────────────

const ACTION_PATH = /^\/api\/projects\/expense-tracker\/(budgets|goals|recurring|expenses)(\/[a-f0-9]{24})?$/;

/**
 * Only these requests may run from a coach card: a POST or PATCH with a JSON
 * object body to budgets, goals, recurring or expenses (optionally one item).
 */
export function isAllowedActionRequest(
  r: unknown
): r is { method: "POST" | "PATCH"; path: string; body: Record<string, unknown> } {
  if (!isObj(r)) return false;
  if (r.method !== "POST" && r.method !== "PATCH") return false;
  return str(r.path) && ACTION_PATH.test(r.path) && isObj(r.body);
}

/** The device's own calendar day, "YYYY-MM-DD". */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A stored message → the shape the screen draws. */
export function fromStoredMessage(m: unknown): CoachStoredMessage | null {
  if (!isObj(m) || (m.role !== "user" && m.role !== "assistant")) return null;
  const id = str(m.id) ? m.id : str(m._id) ? m._id : "";
  return {
    id,
    role: m.role,
    content: str(m.content) ? m.content : "",
    cards: toCoachCards(m.cards),
    actions: toCoachActions(m.actions),
    followups: toFollowups(m.followups),
    createdAt: str(m.createdAt) ? m.createdAt : undefined,
  };
}

export function toChatSummaries(v: unknown): CoachChatSummary[] {
  return list(v, (c) =>
    isObj(c) && str(c._id)
      ? {
          _id: c._id,
          title: str(c.title) && c.title.trim() ? c.title : "Untitled chat",
          preview: str(c.preview) ? c.preview : "",
          updatedAt: str(c.updatedAt) ? c.updatedAt : "",
        }
      : null
  );
}
