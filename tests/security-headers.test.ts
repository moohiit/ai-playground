/**
 * Every response carries the security headers set in next.config.mjs, and
 * those headers keep what the app needs: the microphone on this site, and
 * scripts, styles, images and connections unrestricted by the CSP.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import nextConfig from "../next.config.mjs";

type Rule = { source: string; headers: { key: string; value: string }[] };

async function rules(): Promise<Rule[]> {
  const headers = (nextConfig as { headers?: () => Promise<Rule[]> }).headers;
  assert.equal(typeof headers, "function", "next.config.mjs sets no headers");
  return headers!();
}

async function headersFor(path: string): Promise<Record<string, string>> {
  // The matcher Next itself uses for `source`.
  const { pathToRegexp } = createRequire(import.meta.url)("next/dist/compiled/path-to-regexp") as {
    pathToRegexp: (source: string, keys: unknown[], opts: object) => RegExp;
  };
  const out: Record<string, string> = {};
  for (const rule of await rules()) {
    if (pathToRegexp(rule.source, [], {}).test(path)) {
      for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
    }
  }
  return out;
}

const PATHS = [
  "/",
  "/login",
  "/projects/voice-assistant",
  "/projects/expense-tracker",
  "/share/abc123",
  "/api/auth/login",
  "/api/projects/expense-tracker/expenses",
  "/_next/static/chunks/main.js",
  "/.well-known/assetlinks.json",
  "/sw.js",
];

test("every path gets the security headers", async () => {
  for (const path of PATHS) {
    const h = await headersFor(path);
    assert.equal(h["x-frame-options"], "DENY", path);
    assert.equal(h["x-content-type-options"], "nosniff", path);
    assert.equal(h["referrer-policy"], "strict-origin-when-cross-origin", path);
    assert.ok(h["content-security-policy"], path);
    assert.ok(h["permissions-policy"], path);
  }
});

test("the CSP forbids framing, plugins, <base> and outside form targets", async () => {
  const csp = (await headersFor("/"))["content-security-policy"];
  const directives = new Map(
    csp.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
      const [name, ...values] = d.split(/\s+/);
      return [name, values.join(" ")] as const;
    }),
  );
  assert.equal(directives.get("frame-ancestors"), "'none'");
  assert.equal(directives.get("object-src"), "'none'");
  assert.equal(directives.get("base-uri"), "'self'");
  assert.equal(directives.get("form-action"), "'self'");
});

test("the CSP leaves scripts, styles, images and connections alone", async () => {
  const csp = (await headersFor("/"))["content-security-policy"];
  for (const directive of ["default-src", "script-src", "style-src", "img-src", "connect-src", "frame-src", "media-src", "font-src", "worker-src"]) {
    assert.ok(!new RegExp(`(^|;)\\s*${directive}\\b`).test(csp), `${directive} would restrict the app`);
  }
});

test("the microphone stays allowed for this site; unused features are off", async () => {
  const policy = (await headersFor("/projects/voice-assistant"))["permissions-policy"];
  const features = new Map(
    policy.split(",").map((f) => f.trim()).map((f) => {
      const [name, allow] = f.split("=");
      return [name, allow] as const;
    }),
  );
  assert.equal(features.get("microphone"), "(self)");
  for (const off of ["camera", "geolocation", "payment", "usb"]) assert.equal(features.get(off), "()", off);
  // The YouTube player in YouTube Q&A asks for these; turning them off would
  // break it.
  for (const needed of ["autoplay", "fullscreen", "picture-in-picture", "encrypted-media"]) {
    assert.ok(!features.has(needed), needed);
  }
  // Splitzy's web lock uses passkeys.
  assert.ok(![...features.keys()].some((k) => k.startsWith("publickey-credentials")));
});
