import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useAuth } from "../../lib/auth";
import {
  COACH_CHATS_PATH,
  COACH_MAX_MESSAGE,
  COACH_PATH,
  CoachHttpError,
  fromStoredMessage,
  isAbortError,
  isAllowedActionRequest,
  localDay,
  readCoachResponse,
  type CoachAction,
  type CoachActionStatus,
  type CoachCard,
} from "../../lib/coachStream";
import { haptic } from "../../lib/haptics";
import { useAuthStreamFetch } from "../../lib/streamFetch";

export type CoachMessage = {
  /** Stable React key: the server id once known, else a local one. */
  key: string;
  id?: string;
  role: "user" | "assistant";
  content: string;
  cards?: CoachCard[];
  actions?: CoachAction[];
  followups?: string[];
  /** What the coach is doing before its first words ("Looking at your expenses…"). */
  status?: string;
  streaming?: boolean;
  /** The person pressed Stop; the text is what had arrived. */
  stopped?: boolean;
};

/** An action card's request in flight, or the error it came back with. */
export type ActionRun = { phase: "running" } | { phase: "error"; message: string };

const JSON_HEADERS = { "Content-Type": "application/json" };
const OFFLINE = "Couldn't reach the coach. Check your connection and try again.";

let seq = 0;
const localKey = () => `local-${Date.now().toString(36)}-${++seq}`;

function friendly(e: unknown, fallback: string): string {
  if (e instanceof CoachHttpError) return e.message;
  // Network failures read badly: RN's "Network request failed" (a TypeError)
  // and expo/fetch's FetchError, whose message starts "fetch failed:".
  if (e instanceof TypeError || (e instanceof Error && /^fetch failed/i.test(e.message))) return fallback;
  return e instanceof Error && e.message ? e.message : fallback;
}

/**
 * The coach conversation: sends one message at a time and streams the reply
 * in (expo/fetch), keeps the server's chatId, opens saved chats and runs
 * action cards. Mirrors the web client's hook of the same name.
 */
export function useCoachChat({
  onActionDone,
}: {
  /** After an action's request succeeds. */
  onActionDone?: (action: CoachAction) => void;
} = {}) {
  const { authFetch } = useAuth();
  const streamFetch = useAuthStreamFetch();
  const [chatId, setChatId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [error, setError] = useState<{ message: string; retry?: string } | null>(null);
  const [actionRuns, setActionRuns] = useState<Record<string, ActionRun>>({});

  const chatIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const loadingRef = useRef(false);
  const runningActions = useRef(new Set<string>());
  const loadSeq = useRef(0);
  const mounted = useRef(true);
  const onActionDoneRef = useRef(onActionDone);
  onActionDoneRef.current = onActionDone;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const patch = useCallback((key: string, change: Partial<CoachMessage>) => {
    setMessages((list) => list.map((m) => (m.key === key ? { ...m, ...change } : m)));
  }, []);

  const setRun = useCallback((id: string, run: ActionRun | null) => {
    setActionRuns((all) => {
      const next = { ...all };
      if (run) next[id] = run;
      else delete next[id];
      return next;
    });
  }, []);

  const run = useCallback(
    async (content: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      const key = localKey();
      const controller = new AbortController();
      abortRef.current = controller;
      setMessages((list) => [...list, { key, role: "assistant", content: "", streaming: true }]);
      setStreaming(true);
      setError(null);

      let text = "";
      let frame: number | null = null;
      let failure: string | null = null;
      // Deltas land faster than frames; paint at most once a frame.
      const paint = () => {
        frame = null;
        patch(key, { content: text, status: undefined });
      };

      try {
        const res = await streamFetch(COACH_PATH, {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify({
            ...(chatIdRef.current ? { chatId: chatIdRef.current } : {}),
            message: content,
            today: localDay(),
          }),
          signal: controller.signal,
        });
        await readCoachResponse(
          res,
          (ev) => {
            switch (ev.type) {
              case "chat":
                chatIdRef.current = ev.chatId;
                setChatId(ev.chatId);
                if (ev.title) setTitle(ev.title);
                break;
              case "status":
                if (!text) patch(key, { status: ev.text });
                break;
              case "delta":
                text += ev.text;
                if (frame === null) frame = requestAnimationFrame(paint);
                break;
              case "cards":
                patch(key, { cards: ev.cards });
                break;
              case "actions":
                patch(key, { actions: ev.actions });
                break;
              case "followups":
                patch(key, { followups: ev.items });
                break;
              case "done":
                if (ev.messageId) patch(key, { id: ev.messageId });
                break;
              case "error":
                failure = ev.message;
                break;
            }
          },
          controller.signal
        );
      } catch (e) {
        if (!isAbortError(e, controller.signal)) failure = friendly(e, OFFLINE);
      } finally {
        if (frame !== null) cancelAnimationFrame(frame);
        const stopped = controller.signal.aborted;
        if (abortRef.current === controller) abortRef.current = null;
        busyRef.current = false;
        if (mounted.current) {
          setMessages((list) =>
            !text && (failure || stopped)
              ? // Nothing arrived: drop the empty bubble, the question stays.
                list.filter((m) => m.key !== key)
              : list.map((m) =>
                  m.key === key
                    ? { ...m, content: text, status: undefined, streaming: false, stopped: stopped || undefined }
                    : m
                )
          );
          setStreaming(false);
          if (failure) {
            setError({ message: failure, retry: content });
            AccessibilityInfo.announceForAccessibility(failure);
          } else if (!stopped && text) {
            // Read the finished reply once, not word by word as it streamed.
            AccessibilityInfo.announceForAccessibility(`Coach: ${text}`);
          }
        }
      }
    },
    [streamFetch, patch]
  );

  /** Sends a message; false when there is nothing to send or a reply is still coming. */
  const send = useCallback(
    (raw: string): boolean => {
      const content = raw.trim().slice(0, COACH_MAX_MESSAGE);
      if (!content || busyRef.current || loadingRef.current) return false;
      setMessages((list) => [...list, { key: localKey(), role: "user", content }]);
      void run(content);
      return true;
    },
    [run]
  );

  /** Asks the failed question again; it is already on screen. */
  const retry = useCallback(() => {
    if (error?.retry && !busyRef.current) void run(error.retry);
  }, [error, run]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    loadSeq.current += 1;
    chatIdRef.current = null;
    runningActions.current.clear();
    setChatId(null);
    setTitle("");
    setMessages([]);
    setError(null);
    setActionRuns({});
    loadingRef.current = false;
    setLoadingChat(false);
  }, []);

  /** Opens a saved chat in place of the current one. */
  const open = useCallback(
    async (id: string) => {
      abortRef.current?.abort();
      const mine = ++loadSeq.current;
      chatIdRef.current = id;
      runningActions.current.clear();
      setChatId(id);
      setTitle("");
      setMessages([]);
      setError(null);
      setActionRuns({});
      loadingRef.current = true;
      setLoadingChat(true);
      try {
        const res = await authFetch(`${COACH_CHATS_PATH}/${encodeURIComponent(id)}`);
        const data = await res.json().catch(() => ({}));
        if (mine !== loadSeq.current) return;
        if (!res.ok) throw new CoachHttpError(data?.error ?? "Couldn't open that chat.", res.status);
        const chat = data?.chat ?? {};
        setTitle(typeof chat.title === "string" ? chat.title : "");
        const stored: unknown[] = Array.isArray(chat.messages) ? chat.messages : [];
        setMessages(
          stored.flatMap((raw) => {
            const m = fromStoredMessage(raw);
            if (!m) return [];
            return [{ ...m, key: m.id || localKey(), id: m.id || undefined }];
          })
        );
      } catch (e) {
        if (mine !== loadSeq.current) return;
        chatIdRef.current = null;
        setChatId(null);
        setError({ message: friendly(e, "Couldn't open that chat. Check your connection.") });
      } finally {
        if (mine === loadSeq.current) {
          loadingRef.current = false;
          setLoadingChat(false);
        }
      }
    },
    [authFetch]
  );

  const markAction = useCallback(
    (messageKey: string, actionId: string, status: Exclude<CoachActionStatus, "pending">) => {
      setMessages((list) =>
        list.map((m) =>
          m.key === messageKey && m.actions
            ? { ...m, actions: m.actions.map((a) => (a.id === actionId ? { ...a, status } : a)) }
            : m
        )
      );
      // Saved with the chat so reopening it shows the same state; best effort.
      const id = chatIdRef.current;
      if (id) {
        authFetch(`${COACH_CHATS_PATH}/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: JSON_HEADERS,
          body: JSON.stringify({ actionId, status }),
        }).catch(() => undefined);
      }
    },
    [authFetch]
  );

  /** Runs an action card's request. Resolves true once it is saved. */
  const confirmAction = useCallback(
    async (messageKey: string, action: CoachAction): Promise<boolean> => {
      if (runningActions.current.has(action.id)) return false;
      const req = action.request;
      if (!isAllowedActionRequest(req)) {
        haptic.warning();
        setRun(action.id, { phase: "error", message: "The coach can't do this one. Try it from its own screen." });
        return false;
      }
      runningActions.current.add(action.id);
      setRun(action.id, { phase: "running" });
      try {
        const res = await authFetch(req.path, {
          method: req.method,
          headers: JSON_HEADERS,
          body: JSON.stringify(req.body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new CoachHttpError(data?.error ?? "Couldn't save that. Try again.", res.status);
        haptic.success();
        if (!mounted.current) return true;
        setRun(action.id, null);
        markAction(messageKey, action.id, "done");
        AccessibilityInfo.announceForAccessibility(`Done: ${action.title}`);
        onActionDoneRef.current?.(action);
        return true;
      } catch (e) {
        haptic.warning();
        if (mounted.current) {
          const message = friendly(e, "Couldn't reach the server. Try again.");
          setRun(action.id, { phase: "error", message });
          AccessibilityInfo.announceForAccessibility(message);
        }
        return false;
      } finally {
        runningActions.current.delete(action.id);
      }
    },
    [authFetch, markAction, setRun]
  );

  const dismissAction = useCallback(
    (messageKey: string, action: CoachAction) => {
      if (runningActions.current.has(action.id)) return;
      setRun(action.id, null);
      markAction(messageKey, action.id, "dismissed");
    },
    [markAction, setRun]
  );

  return {
    chatId,
    title,
    messages,
    streaming,
    loadingChat,
    error,
    actionRuns,
    send,
    retry,
    stop,
    reset,
    open,
    confirmAction,
    dismissAction,
  };
}
