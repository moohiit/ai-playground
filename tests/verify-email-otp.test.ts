/**
 * POST /api/auth/verify-email-otp must never sign anyone in without the right
 * code. It used to return a session for any already-verified email, whatever
 * code was sent. The database is replaced by a stand-in; the route itself is
 * the real one.
 *
 * Run: npm test
 */
import { before, test, mock } from "node:test";
import assert from "node:assert/strict";

type FakeUser = Record<string, unknown> & { save: () => Promise<void> };
let current: FakeUser | null = null;

mock.module("@/lib/db", { namedExports: { connectDB: async () => {} } });
mock.module("@/models/User", {
  namedExports: { User: { findOne: async () => current } },
});

process.env.JWT_SECRET ??= "test-only-secret-not-used-in-production-0123456789";
type Handler = (req: Request) => Promise<Response>;
let POST: Handler;
before(async () => {
  ({ POST } = (await import("../app/api/auth/verify-email-otp/route")) as { POST: Handler });
});

let ip = 0;
function call(body: unknown) {
  return POST(
    new Request("http://localhost/api/auth/verify-email-otp", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${++ip}` },
      body: JSON.stringify(body),
    }),
  );
}

const base = () => ({
  _id: { toString: () => "user-1" },
  email: "asha@example.com",
  name: "Asha",
  tokenVersion: 0,
  save: async () => {},
});

test("a verified account gets no session, whatever code is sent", async () => {
  current = { ...base(), emailVerified: true };
  for (const otp of ["000000", "123456"]) {
    const res = await call({ email: "asha@example.com", otp });
    const body = (await res.json()) as { token?: string; error?: string };
    assert.equal(res.status, 400);
    assert.equal(body.token, undefined);
    assert.match(body.error ?? "", /already verified/i);
  }
});

test("an unverified account with a wrong code gets no session", async () => {
  const { hashPassword } = await import("../lib/auth");
  current = {
    ...base(),
    emailVerified: false,
    emailVerificationOtpHash: await hashPassword("654321"),
    emailVerificationOtpExpiresAt: new Date(Date.now() + 10 * 60_000),
    emailVerificationOtpAttempts: 0,
  };
  const res = await call({ email: "asha@example.com", otp: "000000" });
  const body = (await res.json()) as { token?: string };
  assert.equal(res.status, 400);
  assert.equal(body.token, undefined);
});

test("the right code verifies the account and signs it in", async () => {
  const { hashPassword } = await import("../lib/auth");
  const user: FakeUser = {
    ...base(),
    emailVerified: false,
    emailVerificationOtpHash: await hashPassword("654321"),
    emailVerificationOtpExpiresAt: new Date(Date.now() + 10 * 60_000),
    emailVerificationOtpAttempts: 0,
  };
  current = user;
  const res = await call({ email: "asha@example.com", otp: "654321" });
  const body = (await res.json()) as { token?: string };
  assert.equal(res.status, 200);
  assert.ok(body.token && body.token.split(".").length === 3);
  assert.equal(user.emailVerified, true);
});
