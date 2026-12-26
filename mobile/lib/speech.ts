/**
 * Voice typing for the AI box, on top of expo-speech-recognition.
 *
 * The package calls requireNativeModule() as it loads, and that throws where
 * the native half is missing: in Expo Go, and in any build made before the
 * module was added. So no screen imports it. It is required here, once,
 * inside a try/catch, and never in Expo Go. Screens read
 * `voiceInputAvailable` and hide the mic when it is false.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";

type SpeechPackage = typeof import("expo-speech-recognition");
type SpeechModule = SpeechPackage["ExpoSpeechRecognitionModule"];
type SpeechErrorCode = import("expo-speech-recognition").ExpoSpeechRecognitionErrorCode;

function loadSpeech(): SpeechModule | null {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require("expo-speech-recognition") as SpeechPackage;
    return pkg.ExpoSpeechRecognitionModule ?? null;
  } catch {
    return null;
  }
}

const speech = loadSpeech();

/** False in Expo Go and in a build without the native module: hide the mic. */
export const voiceInputAvailable = speech !== null;

/** Indian English first: rupee amounts, lakh, and local names come out right. */
const VOICE_LANG = "en-IN";
const FALLBACK_LANG = "en-US";

export type VoiceProblem =
  /** Said no to the permission prompt; asking again is still possible. */
  | "denied"
  /** Permission is off and only Settings can turn it back on. */
  | "blocked"
  | "no-speech"
  /** No speech service on this device, or it is switched off. */
  | "unavailable"
  | "offline"
  | "mic-busy"
  | "busy"
  | "failed";

const MESSAGES: Record<VoiceProblem, string> = {
  denied: "Splitzy needs the microphone to hear you. Tap Speak again to allow it.",
  blocked:
    Platform.OS === "ios"
      ? "Microphone or Speech Recognition is off for Splitzy. Turn both on in Settings, then try again."
      : "The microphone is off for Splitzy. Allow it in Settings, then try again.",
  "no-speech": "Didn't catch that. Tap Speak and try again.",
  unavailable:
    Platform.OS === "ios"
      ? "Voice typing isn't available on this iPhone right now. Check that Dictation is on in Settings, or type it instead."
      : "Voice typing isn't available on this phone. It needs Google's speech service. You can type it instead.",
  offline: "Voice typing needs the internet. Check your connection and try again.",
  "mic-busy": "The microphone is in use by another app. Close it and try again.",
  busy: "Voice typing is busy. Try again in a moment.",
  failed: "Voice typing stopped. Try again, or type it instead.",
};

/** What to tell the person for a recognizer error; null when there is nothing to say. */
function problemFor(code: SpeechErrorCode, heardWords: boolean): VoiceProblem | null {
  switch (code) {
    case "aborted":
      return null;
    case "no-speech":
    case "speech-timeout":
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
      return "mic-busy";
    case "busy":
    case "too-many-requests":
      return "busy";
    case "client":
      // Android reports this for an ordinary stop as often as for a fault.
      return heardWords ? null : "failed";
    default:
      return "failed";
  }
}

export type VoiceInput = {
  /** Whether this build can listen at all. Never changes while the app runs. */
  available: boolean;
  listening: boolean;
  /** Ask for permission if needed, then listen. Does nothing while already listening. */
  start: () => Promise<void>;
  /** Stop listening and keep what was heard (the last words may still arrive). */
  stop: () => void;
  /** Stop at once and ignore anything still on its way. */
  cancel: () => void;
};

type VoiceHandlers = {
  /** Everything heard so far in this take; each call replaces the one before. */
  onTranscript: (text: string) => void;
  /** Listening could not start, or ended badly. `message` is ready to show. */
  onProblem: (message: string, problem: VoiceProblem) => void;
  /** A take ended without a problem, by a tap or by itself. */
  onEnd?: () => void;
};

/**
 * One take of speech at a time: tap to start, tap to stop, or it stops by
 * itself after a pause. Interim words arrive through onTranscript as they
 * are heard. Nothing is sent anywhere; the caller decides what to do with
 * the text.
 */
export function useVoiceInput(handlers: VoiceHandlers): VoiceInput {
  const [listening, setListening] = useState(false);
  // "asking": the permission prompt may be up. "on": the recognizer was started.
  const phase = useRef<"idle" | "asking" | "on">("idle");
  const heard = useRef(false);
  const problem = useRef<VoiceProblem | null>(null);
  const retryLang = useRef<string | null>(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  const fail = useCallback((p: VoiceProblem) => {
    phase.current = "idle";
    setListening(false);
    latest.current.onProblem(MESSAGES[p], p);
  }, []);

  const begin = useCallback((lang: string) => {
    if (!speech) return;
    phase.current = "on";
    setListening(true);
    speech.start({ lang, interimResults: true, continuous: false, maxAlternatives: 1 });
  }, []);

  useEffect(() => {
    if (!speech) return;
    const subs = [
      speech.addListener("result", (event) => {
        if (phase.current !== "on") return;
        const text = event.results[0]?.transcript?.trim() ?? "";
        if (!text) return;
        heard.current = true;
        latest.current.onTranscript(text);
      }),
      speech.addListener("nomatch", () => {
        if (phase.current === "on" && !heard.current) problem.current = "no-speech";
      }),
      speech.addListener("error", (event) => {
        if (phase.current !== "on") return;
        // A phone without the Indian English model still understands plain
        // English: try that once before giving up.
        if (event.error === "language-not-supported" && retryLang.current === null && !heard.current) {
          retryLang.current = FALLBACK_LANG;
          return;
        }
        problem.current = problemFor(event.error, heard.current) ?? problem.current;
      }),
      // Always the last event of a take, after a result and after an error.
      speech.addListener("end", () => {
        if (phase.current !== "on") return;
        if (retryLang.current === FALLBACK_LANG) {
          retryLang.current = "used";
          try {
            begin(FALLBACK_LANG);
            return;
          } catch {
            problem.current = "unavailable";
          }
        }
        const p = problem.current;
        problem.current = null;
        if (p) return fail(p);
        phase.current = "idle";
        setListening(false);
        latest.current.onEnd?.();
      }),
    ];
    // Leaving the app mid-sentence: keep what was heard, stop the microphone.
    const appState = AppState.addEventListener("change", (state) => {
      if (state !== "background" || phase.current !== "on") return;
      try {
        speech.stop();
      } catch {
        /* the "end" event still arrives */
      }
    });
    return () => {
      for (const sub of subs) sub.remove();
      appState.remove();
      if (phase.current === "on") {
        try {
          speech.abort();
        } catch {
          /* nothing left to stop */
        }
      }
      phase.current = "idle";
    };
  }, [begin, fail]);

  const start = useCallback(async () => {
    if (!speech || phase.current !== "idle") return;
    phase.current = "asking";
    try {
      if (!speech.isRecognitionAvailable()) return fail("unavailable");
      // Shows the system prompt the first time only; afterwards it just reports.
      const permission = await speech.requestPermissionsAsync();
      if (phase.current !== "asking") return; // cancelled while the prompt was up
      if (!permission.granted) return fail(permission.canAskAgain ? "denied" : "blocked");
      heard.current = false;
      problem.current = null;
      retryLang.current = null;
      begin(VOICE_LANG);
    } catch {
      fail("failed");
    }
  }, [begin, fail]);

  const stop = useCallback(() => {
    if (!speech) return;
    if (phase.current === "asking") {
      phase.current = "idle";
      return;
    }
    if (phase.current !== "on") return;
    try {
      speech.stop();
    } catch {
      fail("failed");
    }
  }, [fail]);

  const cancel = useCallback(() => {
    if (!speech || phase.current === "idle") return;
    const wasOn = phase.current === "on";
    phase.current = "idle";
    setListening(false);
    if (!wasOn) return;
    try {
      speech.abort();
    } catch {
      /* already stopped */
    }
  }, []);

  return { available: voiceInputAvailable, listening, start, stop, cancel };
}
