/**
 * POST /api/auth/login limits sign-in attempts per address and per email, and
 * answers an unknown email exactly as it answers a wrong password, before and
 * after the limit. The database is replaced by a stand-in; the route, the
 * shared limiter and its MongoDB update are the real ones. The stand-in
 * collection evaluates that update the way MongoDB does (see evaluate below).
 *
 * Run: npm test
 */
import { before, beforeEach, test, mock } from "node:test";
import assert from "node:assert/strict";

type Counter = { _id: string; count?: number; resetAt?: Date };
const counters = new Map<string, Counter>();
let storeDown = false;

// The aggregation expressions hitUpdate uses: field paths, $cond, $gt, $add.
// A missing field sorts below every date, as BSON comparison does.
function evaluate(expr: unknown, doc: Counter): unknown {
  if (typeof expr === "string" && expr.startsWith("$")) {
    return (doc as Record<string, unknown>)[expr.slice(1)];
  }
  if (expr && typeof expr === "object" && !(expr instanceof Date) && !Array.isArray(expr)) {
    const [op, args] = Object.entries(expr as Record<string, unknown[]>)[0];
    const values = args.map((a) => evaluate(a, doc));
    if (op === "$cond") return values[0] ? values[1] : values[2];
    if (op === "$gt") {
      const [a, b] = values as (Date | undefined)[];
      if (a === undefined || a === null) return false;
      return (a as Date).getTime() > (b as Date).getTime();
    }
    if (op === "$add") return (values[0] as number) + (values[1] as number);
    throw new Error(`stand-in does not know ${op}`);
  }
  return expr;
}

const collection = {
  async findOneAndUpdate(
    filter: { _id: string },
    pipeline: { $set: Record<string, unknown> }[],
    options: { upsert?: boolean; returnDocument?: string }
  ) {
    if (storeDown) throw new Error("connection refused");
    assert.equal(options.upsert, true);
    assert.equal(options.returnDocument, "after");
    const doc: Counter = counters.get(filter._id) ?? { _id: filter._id };
    for (const stage of pipeline) {
      const next = { ...doc };
      for (const [field, expr] of Object.entries(stage.$set)) {
        (next as Record<string, unknown>)[field] = evaluate(expr, doc);
      }
      Object.assign(doc, next);
    }
    counters.set(filter._id, doc);
    return { ...doc };
  },
};

type FakeUser = Record<string, unknown>;
let accounts: Record<string, FakeUser> = {};

mock.module("@/lib/db", { namedExports: { connectDB: async () => {} } });
mock.module("@/models/RateLimitHit", { namedExports: { RateLimitHit: { collection } } });
mock.module("@/models/User", {
  namedExports: {
    User: { findOne: async ({ email }: { email: string }) => accounts[email] ?? null },
  },
});

process.env.JWT_SECRET ??= "test-only-secret-not-used-in-production-0123456789";
type Handler = (req: Request) => Promise<Response>;
let POST: Handler;
let sharedRateLimit: typeof import("../lib/sharedRateLimit").sharedRateLimit;
before(async () => {
  ({ POST } = (await import("../app/api/auth/login/route")) as { POST: Handler });
  ({ sharedRateLimit } = await import("../lib/sharedRateLimit"));
  const { hashPassword } = await import("../lib/auth");
  const passwordHash = await hashPassword("right-password");
  accounts = {
    "asha@example.com": {
      _id: { toString: () => "user-1" },
      email: "asha@example.com",
      name: "Asha",
      passwordHash,
      emailVerified: true,
      tokenVersion: 0,
    },
  };
});

beforeEach(() => {
  counters.clear();
  storeDown = false;
});

let nextIp = 0;
const freshIp = () => {
  nextIp += 1;
  return `198.51.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
};

function login(email: string, password: string, ip = freshIp()) {
  return POST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ email, password }),
    }),
  );
}

async function read(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

test("a wrong password and an unknown email get the same answer", async () => {
  const wrong = await read(await login("asha@example.com", "wrong-password"));
  const unknown = await read(await login("nobody@example.com", "wrong-password"));
  assert.equal(wrong.status, 401);
  assert.deepEqual(unknown, wrong);
});

test("the right password still signs in, with the same response shape", async () => {
  const { status, body } = await read(await login("Asha@Example.com", "right-password"));
  assert.equal(status, 200);
  assert.ok(typeof body.token === "string" && body.token.split(".").length === 3);
  assert.deepEqual(body.user, {
    id: "user-1",
    name: "Asha",
    email: "asha@example.com",
    isDemo: false,
    demoExpiresAt: null,
  });
});

test("one address is stopped after 20 attempts, even on different accounts", async () => {
  const ip = "203.0.113.50";
  for (let i = 0; i < 20; i++) {
    const res = await login(`person${i}@example.com`, "guess", ip);
    assert.equal(res.status, 401, `attempt ${i + 1}`);
  }
  const res = await login("someone-else@example.com", "guess", ip);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("retry-after")) > 0);
  assert.match(String((await res.json()).error), /too many sign-in attempts/i);
});

test("one email is stopped after 10 attempts from different addresses, right password included", async () => {
  for (let i = 0; i < 10; i++) {
    assert.equal((await login("asha@example.com", `guess-${i}`)).status, 401);
  }
  const res = await login("asha@example.com", "right-password");
  const body = (await res.json()) as { token?: string };
  assert.equal(res.status, 429);
  assert.equal(body.token, undefined);
});

test("the limit looks the same for an email with no account", async () => {
  for (let i = 0; i < 10; i++) {
    await login("asha@example.com", `guess-${i}`);
    await login("nobody@example.com", `guess-${i}`);
  }
  const known = await read(await login("asha@example.com", "guess"));
  const unknown = await read(await login("nobody@example.com", "guess"));
  assert.equal(known.status, 429);
  assert.deepEqual(unknown, known);
});

test("emails are not stored as they were typed", async () => {
  await login("asha@example.com", "guess");
  const keys = [...counters.keys()];
  assert.ok(keys.some((k) => k.startsWith("login-email:")));
  assert.ok(keys.every((k) => !k.includes("asha")));
});

test("shared limiter: counts to the limit, then refuses until the window ends", async () => {
  const t0 = new Date("2027-01-02T10:00:00Z");
  const at = (ms: number) => new Date(t0.getTime() + ms);
  const results = [];
  for (let i = 0; i < 4; i++) results.push(await sharedRateLimit("k", 3, 60_000, at(i * 1000)));
  assert.deepEqual(results.map((r) => r.allowed), [true, true, true, false]);
  assert.deepEqual(results.map((r) => r.remaining), [2, 1, 0, 0]);
  assert.equal(results[3].resetAt, at(60_000).getTime());
  const later = await sharedRateLimit("k", 3, 60_000, at(60_001));
  assert.equal(later.allowed, true);
  assert.equal(later.remaining, 2);
  assert.equal(later.resetAt, at(60_001 + 60_000).getTime());
});

test("shared limiter: keys are counted apart", async () => {
  const now = new Date();
  assert.equal((await sharedRateLimit("a", 1, 60_000, now)).allowed, true);
  assert.equal((await sharedRateLimit("b", 1, 60_000, now)).allowed, true);
  assert.equal((await sharedRateLimit("a", 1, 60_000, now)).allowed, false);
});

test("shared limiter: falls back to this instance's limiter when the database is down", async () => {
  storeDown = true;
  const warn = mock.method(console, "warn", () => {});
  try {
    const key = `down-${Date.now()}`;
    assert.equal((await sharedRateLimit(key, 2, 60_000)).allowed, true);
    assert.equal((await sharedRateLimit(key, 2, 60_000)).allowed, true);
    assert.equal((await sharedRateLimit(key, 2, 60_000)).allowed, false);
    assert.ok(warn.mock.callCount() >= 1);
  } finally {
    warn.mock.restore();
  }
});
