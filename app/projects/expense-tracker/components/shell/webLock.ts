// App lock for the web app (Dec 2026): Face ID, Touch ID or the device's
// screen lock, through the browser's passkey support (WebAuthn).
//
// Turning it on saves a passkey on this device and remembers its id in this
// browser. Unlocking asks the browser to use that passkey with "user
// verification required", which is what brings up Face ID. Nothing is sent to
// the server and no biometric data reaches the page: the browser only says
// whether the person was verified.
//
// Like the phone app's lock, this is a privacy screen for someone holding an
// unlocked device, not encryption. The way out when the passkey is gone is to
// sign out and sign back in with the password.

/** Lock again after this long in the background. Matches the phone app. */
export const RELOCK_AFTER_MS = 30_000;

const key = (userId: string) => `splitzy-lock:${userId}`;

type Stored = { id: string; at: string };

function toBase64Url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): ArrayBuffer {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const buffer = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return buffer;
}

function randomBytes(n: number): ArrayBuffer {
  const buffer = new ArrayBuffer(n);
  crypto.getRandomValues(new Uint8Array(buffer));
  return buffer;
}

function read(userId: string): Stored | null {
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Stored>;
    return typeof parsed.id === "string" && parsed.id ? { id: parsed.id, at: parsed.at ?? "" } : null;
  } catch {
    return null;
  }
}

export type LockSupport = "ok" | "insecure" | "unsupported";

/**
 * Whether this browser can do it. Passkeys need a secure page (https, or
 * localhost) and a device with Face ID, Touch ID, Windows Hello or a screen
 * lock that it lets websites use.
 */
export async function lockSupport(): Promise<LockSupport> {
  if (typeof window === "undefined") return "unsupported";
  if (!window.isSecureContext) return "insecure";
  if (!("PublicKeyCredential" in window) || !navigator.credentials) return "unsupported";
  try {
    const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return ok ? "ok" : "unsupported";
  } catch {
    return "unsupported";
  }
}

export function isLockEnabled(userId: string): boolean {
  return read(userId) !== null;
}

/**
 * Turn the lock on: the browser asks for Face ID (or the device's own check)
 * and saves a passkey. Returns false if the person cancelled or it failed.
 */
export async function enableLock(userId: string): Promise<boolean> {
  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: "Splitzy", id: window.location.hostname },
        // A random handle, not the account id, so the passkey says nothing
        // about who it belongs to.
        user: { id: randomBytes(16), name: "Splitzy app lock", displayName: "Splitzy app lock" },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "discouraged",
        },
        attestation: "none",
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
    if (!credential) return false;
    const stored: Stored = { id: toBase64Url(credential.rawId), at: new Date().toISOString() };
    localStorage.setItem(key(userId), JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

/** Ask the browser to verify the person with the saved passkey. */
export async function verifyLock(userId: string): Promise<boolean> {
  const stored = read(userId);
  if (!stored) return true;
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        rpId: window.location.hostname,
        allowCredentials: [{ type: "public-key", id: fromBase64Url(stored.id), transports: ["internal"] }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return assertion !== null;
  } catch {
    // Cancelled, timed out, or the passkey no longer exists on this device.
    return false;
  }
}

/** Forget the lock in this browser. The passkey itself stays on the device. */
export function disableLock(userId: string): void {
  try {
    localStorage.removeItem(key(userId));
  } catch {
    /* nothing to forget */
  }
}
