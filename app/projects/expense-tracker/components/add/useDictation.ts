"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voice typing for the AI box, on the browser's Web Speech API
 * (SpeechRecognition, or webkitSpeechRecognition in Chrome and Safari).
 * Feature-detected: where the browser has neither (Firefox), `supported`
 * stays false and the Speak button is not shown.
 *
 * One take at a time: start, then stop by hand or let a pause end it.
 * Interim words arrive through onTranscript as they are heard. Nothing is
 * sent anywhere; the caller decides what to do with the text. The app does
 * the same with expo-speech-recognition (mobile/lib/speech.ts).
 */

// The API is not in TypeScript's DOM library yet; these are the parts used.
type RecognitionEvent = { results: SpeechRecognitionResultList };
type RecognitionErrorEvent = { error: string };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Indian English: rupee amounts, lakh, and local names come out right. */
const VOICE_LANG = "en-IN";

export type DictationProblem = "blocked" | "no-speech" | "unavailable" | "offline" | "no-mic" | "failed";

const MESSAGES: Record<DictationProblem, string> = {
  blocked: "The microphone is blocked for this site. Allow it in your browser's site settings, then try again.",
  "no-speech": "Didn't catch that. Tap Speak and try again.",
  unavailable: "Voice typing isn't available in this browser. Type it, or use your keyboard's mic.",
  offline: "Voice typing needs the internet. Check your connection and try again.",
  "no-mic": "No microphone found. Check that one is connected and not in use.",
  failed: "Voice typing stopped. Try again, or type it instead.",
};

/** What to tell the person for a recognition error; null when there is nothing to say. */
function problemFor(code: string, heardWords: boolean): DictationProblem | null {
  switch (code) {
    case "aborted":
      return null;
    case "no-speech":
      // Words already in the box are worth more than a complaint about the pause after them.
      return heardWords ? null : "no-speech";
    case "not-allowed":
      return "blocked";
    case "service-not-allowed":
    case "language-not-supported":
      return "unavailable";
    case "network":
      return "offline";
    case "audio-capture":
      return "no-mic";
    default:
      return "failed";
  }
}

type Handlers = {
  /** Everything heard so far in this take; each call replaces the one before. */
  onTranscript: (text: string) => void;
  /** Listening could not start, or ended badly. `message` is ready to show. */
  onProblem: (message: string, problem: DictationProblem) => void;
  /** A take ended without a problem, by a tap or by itself. */
  onEnd?: () => void;
};

export function useDictation(handlers: Handlers) {
  // Decided after mount, so the server render and the first client render agree.
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  // The take in progress, from start() until its "end" event. Events from an
  // earlier, cancelled take are ignored by comparing against it.
  const active = useRef<Recognition | null>(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    setSupported(recognitionCtor() !== null);
    return () => {
      const rec = active.current;
      active.current = null;
      try {
        rec?.abort();
      } catch {
        /* nothing left to stop */
      }
    };
  }, []);

  /** Call from a click: browsers only open the microphone on a user gesture. */
  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || active.current) return;
    let heard = false;
    let problem: DictationProblem | null = null;
    let rec: Recognition;
    try {
      rec = new Ctor();
    } catch {
      latest.current.onProblem(MESSAGES.unavailable, "unavailable");
      return;
    }
    rec.lang = VOICE_LANG;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    // Fires once the browser's permission prompt (first time only) is answered yes.
    rec.onstart = () => {
      if (active.current === rec) setListening(true);
    };
    rec.onresult = (event) => {
      if (active.current !== rec) return;
      let text = "";
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0]?.transcript ?? "";
      }
      text = text.replace(/\s+/g, " ").trim();
      if (!text) return;
      heard = true;
      latest.current.onTranscript(text);
    };
    rec.onerror = (event) => {
      if (active.current !== rec) return;
      problem = problemFor(event.error, heard) ?? problem;
    };
    // Always the last event of a take, after a result and after an error.
    rec.onend = () => {
      if (active.current !== rec) return;
      active.current = null;
      setListening(false);
      if (problem) latest.current.onProblem(MESSAGES[problem], problem);
      else latest.current.onEnd?.();
    };
    active.current = rec;
    try {
      rec.start();
    } catch {
      active.current = null;
      latest.current.onProblem(MESSAGES.failed, "failed");
    }
  }, []);

  /** Stop listening and keep what was heard (the last words may still arrive). */
  const stop = useCallback(() => {
    try {
      active.current?.stop();
    } catch {
      active.current = null;
      setListening(false);
    }
  }, []);

  /** Stop at once and ignore anything still on its way. */
  const cancel = useCallback(() => {
    const rec = active.current;
    if (!rec) return;
    active.current = null;
    setListening(false);
    try {
      rec.abort();
    } catch {
      /* already stopped */
    }
  }, []);

  /** A take was asked for but the microphone is not open yet (the permission prompt is up). */
  const pending = useCallback(() => active.current !== null, []);

  return { supported, listening, start, stop, cancel, pending };
}
