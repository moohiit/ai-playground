import { useCallback } from "react";
import { fetch as expoFetch } from "expo/fetch";
import { apiUrl } from "./api";
import { useAuth } from "./auth";

export type StreamFetchInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
};

/**
 * authFetch for responses read as a stream (the coach's NDJSON).
 *
 * React Native's own fetch buffers the whole body; expo/fetch hands back a
 * real ReadableStream, so text can appear as it arrives. Like authFetch it
 * sends the saved Bearer token. There is no refresh token in this app: a 401
 * means the session is gone, and authFetch is what clears it. So on a 401
 * this asks authFetch to check the session (a cheap GET /api/auth/me), which
 * signs out if it really has expired, without sending the message twice.
 */
export function useAuthStreamFetch() {
  const { token, authFetch } = useAuth();
  return useCallback(
    async (path: string, init: StreamFetchInit = {}) => {
      const headers: Record<string, string> = { ...init.headers };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await expoFetch(apiUrl(path), {
        method: init.method,
        headers,
        body: init.body,
        signal: init.signal,
      });
      if (res.status === 401 && token) {
        authFetch("/api/auth/me").catch(() => undefined);
      }
      return res;
    },
    [token, authFetch]
  );
}
