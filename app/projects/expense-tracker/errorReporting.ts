/**
 * Web side of Splitzy's own error log (mirrors mobile/lib/errorReporting.ts):
 * uncaught errors and unhandled promise rejections go to /client-errors with
 * the current tab. Fire-and-forget; never throws.
 */
let currentScreen: string | null = null;
export function setWebScreen(name: string) {
  currentScreen = name;
}

export function reportWebError(error: unknown, fatal = false) {
  try {
    const err = error instanceof Error ? error : new Error(String(error));
    const token = typeof localStorage !== "undefined" ? localStorage.getItem("auth_token") : null;
    void fetch("/api/projects/expense-tracker/client-errors", {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        platform: "web",
        appVersion: null,
        message: (err.message || err.name || "Unknown error").slice(0, 1000),
        stack: err.stack ? err.stack.slice(0, 4000) : null,
        screen: currentScreen,
        fatal,
      }),
    }).catch(() => undefined);
  } catch {
    /* never throw from the reporter */
  }
}

let installed = false;
export function installWebErrorReporting() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => reportWebError(e.error ?? e.message, true));
  window.addEventListener("unhandledrejection", (e) => reportWebError(e.reason));
}
