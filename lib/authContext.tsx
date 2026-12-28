"use client";

import { invalidatePrefs } from "@/app/projects/expense-tracker/prefs";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";

export type User = {
  userId: string;
  email: string;
  name: string;
  // A "Try the demo" account: sample data, removed when demoExpiresAt passes.
  // Set by the server on login, on starting a demo and on /api/auth/me.
  isDemo?: boolean;
  demoExpiresAt?: string | null;
};

export type LoginErrorCode = "EMAIL_NOT_VERIFIED" | "UNKNOWN";

export class AuthApiError extends Error {
  code: LoginErrorCode;
  email?: string;
  constructor(message: string, code: LoginErrorCode = "UNKNOWN", email?: string) {
    super(message);
    this.code = code;
    this.email = email;
  }
}

export type RegisterResult =
  | { kind: "verified"; user: User }
  | { kind: "needsVerification"; email: string; message: string };

type AuthContextType = {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (
    name: string,
    email: string,
    password: string
  ) => Promise<RegisterResult>;
  logout: () => void;
  authFetch: (url: string, opts?: RequestInit) => Promise<Response>;
  applyExistingToken: (token: string, user: User) => void;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const saved = localStorage.getItem("auth_token");
    if (saved) {
      setToken(saved);
      fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${saved}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.user) setUser(d.user);
          else {
            localStorage.removeItem("auth_token");
            setToken(null);
          }
        })
        .catch(() => {
          localStorage.removeItem("auth_token");
          setToken(null);
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const saveAuth = useCallback((t: string, u: User) => {
    localStorage.setItem("auth_token", t);
    setToken(t);
    setUser(u);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new AuthApiError(
          data.error ?? "Login failed",
          (data.code as LoginErrorCode) ?? "UNKNOWN",
          data.email
        );
      }
      saveAuth(data.token, {
        userId: data.user.id,
        email: data.user.email,
        name: data.user.name,
        isDemo: data.user.isDemo === true,
        demoExpiresAt: data.user.demoExpiresAt ?? null,
      });
    },
    [saveAuth]
  );

  const register = useCallback(
    async (
      name: string,
      email: string,
      password: string
    ): Promise<RegisterResult> => {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Registration failed");

      if (data.needsVerification) {
        return {
          kind: "needsVerification",
          email: data.email,
          message: data.message,
        };
      }

      saveAuth(data.token, {
        userId: data.user.id,
        email: data.user.email,
        name: data.user.name,
      });
      return {
        kind: "verified",
        user: {
          userId: data.user.id,
          email: data.user.email,
          name: data.user.name,
        },
      };
    },
    [saveAuth]
  );

  const logout = useCallback(() => {
    // Browser push belongs to whoever is signed in. Hand the subscription back
    // before the token goes, or the next person at this computer keeps seeing
    // this account's notifications. Best effort, never blocks signing out.
    const leaving = localStorage.getItem("auth_token");
    if (leaving && typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistration("/")
        .then((reg) => reg?.pushManager.getSubscription())
        .then(async (sub) => {
          if (!sub) return;
          await fetch("/api/push/web", {
            method: "DELETE",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${leaving}` },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => undefined);
          await sub.unsubscribe().catch(() => undefined);
        })
        .catch(() => undefined);
    }
    localStorage.removeItem("auth_token");
    // The prefs cache is per session — leaving it would format the next
    // account's money in this one's base currency.
    invalidatePrefs();
    setToken(null);
    setUser(null);
  }, []);

  const authFetch = useCallback(
    async (url: string, opts: RequestInit = {}) => {
      const headers = new Headers(opts.headers);
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const res = await fetch(url, { ...opts, headers });
      // Session expired or revoked — drop the credentials so the auth gate
      // redirects to login. Mobile has always done this; on web a revoked
      // session used to linger, with every screen rendering 401 error bodies
      // as if they were data. A 401 now only ever means "not authenticated":
      // infrastructure failures surface as 500 (see lib/auth.ts).
      if (res.status === 401 && token) {
        localStorage.removeItem("auth_token");
        setToken(null);
        setUser(null);
      }
      return res;
    },
    [token]
  );

  const applyExistingToken = useCallback(
    (t: string, u: User) => {
      saveAuth(t, u);
    },
    [saveAuth]
  );

  const refreshUser = useCallback(async () => {
    const t = token ?? localStorage.getItem("auth_token");
    if (!t) return;
    const res = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.user) setUser(data.user);
  }, [token]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        register,
        logout,
        authFetch,
        applyExistingToken,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
