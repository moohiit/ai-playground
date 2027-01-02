/**
 * The Repo Explainer, Web Scraping Agent, Voice Assistant and Eval Harness
 * routes spend the same model allowance as every other tool, so they are held
 * to the same rules: a signed-in account (the demo counts) and that account's
 * monthly limit. They used to answer anyone. The database and the services
 * behind the routes are replaced by stand-ins; the routes, the sign-in check
 * and the usage limit are the real ones.
 *
 * Run: npm test
 */
import { before, beforeEach, test, mock } from "node:test";
import assert from "node:assert/strict";

const USER_ID = "64b000000000000000000001";
let account: Record<string, unknown> | null = null;
let usedThisMonth = 0;
const serviceCalls: string[] = [];
const logged: Record<string, unknown>[] = [];

const lean = () => ({
  select() {
    return this;
  },
  lean: async () => account,
});

mock.module("@/lib/db", { namedExports: { connectDB: async () => {} } });
mock.module("@/models/User", {
  namedExports: { User: { findById: lean, exists: async () => null } },
});
mock.module("@/models/Usage", {
  namedExports: {
    Usage: {
      countDocuments: async () => usedThisMonth,
      create: async (doc: Record<string, unknown>) => {
        logged.push(doc);
      },
    },
  },
});
mock.module("@/modules/web-agent/service", {
  namedExports: {
    scrapeUrl: async () => {
      serviceCalls.push("web-agent");
      return { data: [], summary: "", fieldNames: [], itemCount: 0 };
    },
  },
});
mock.module("@/modules/repo-explainer/service", {
  namedExports: {
    analyzeRepo: async () => {
      serviceCalls.push("repo-explainer");
      return { analysis: {}, meta: {} };
    },
  },
});
mock.module("@/modules/voice-assistant/service", {
  namedExports: {
    chat: async () => {
      serviceCalls.push("voice-assistant");
      return "Hello.";
    },
  },
});
mock.module("@/modules/eval-harness/service", {
  namedExports: {
    runSuite: async () => {
      serviceCalls.push("eval-harness");
      return { results: [] };
    },
    getAvailableProjects: () => ["sql-generator"],
  },
});

process.env.JWT_SECRET ??= "test-only-secret-not-used-in-production-0123456789";

type Handler = (req: Request) => Promise<Response>;
type Case = { slug: string; path: string; body: unknown; POST?: Handler };
const cases: Case[] = [
  {
    slug: "repo-explainer",
    path: "../app/api/projects/repo-explainer/analyze/route",
    body: { repoUrl: "https://github.com/vercel/next.js" },
  },
  {
    slug: "web-agent",
    path: "../app/api/projects/web-agent/scrape/route",
    body: { url: "https://example.com/", instruction: "List the headings" },
  },
  {
    slug: "voice-assistant",
    path: "../app/api/projects/voice-assistant/chat/route",
    body: { message: "Hi there", history: [] },
  },
  {
    slug: "eval-harness",
    path: "../app/api/projects/eval-harness/run/route",
    body: { projectSlug: "sql-generator" },
  },
];

let token = "";
before(async () => {
  for (const c of cases) c.POST = ((await import(c.path)) as { POST: Handler }).POST;
  const { signToken } = await import("../lib/auth");
  token = signToken({ userId: USER_ID, email: "asha@example.com", name: "Asha", tv: 0 });
});

beforeEach(() => {
  account = { _id: USER_ID, tokenVersion: 0 };
  usedThisMonth = 0;
  serviceCalls.length = 0;
  logged.length = 0;
});

let ip = 0;
function call(c: Case, auth?: string) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-real-ip": `192.0.2.${++ip}`,
  };
  if (auth) headers.authorization = `Bearer ${auth}`;
  return c.POST!(
    new Request(`http://localhost/api/projects/${c.slug}`, {
      method: "POST",
      headers,
      body: JSON.stringify(c.body),
    }),
  );
}

for (const c of cases) {
  test(`${c.slug}: refuses a visitor who is not signed in, before any model call`, async () => {
    const res = await call(c);
    assert.equal(res.status, 401);
    assert.deepEqual(serviceCalls, []);
  });

  test(`${c.slug}: refuses a token that is not valid`, async () => {
    const res = await call(c, "not-a-real-token");
    assert.equal(res.status, 401);
    assert.deepEqual(serviceCalls, []);
  });

  test(`${c.slug}: answers a signed-in account and counts the request`, async () => {
    const res = await call(c, token);
    assert.equal(res.status, 200);
    assert.deepEqual(serviceCalls, [c.slug]);
    await new Promise((r) => setImmediate(r));
    assert.ok(logged.some((d) => d.projectSlug === c.slug && d.userId === USER_ID && d.success));
  });

  test(`${c.slug}: stops at the account's monthly limit`, async () => {
    const { getMonthlyLimit } = await import("../lib/limits");
    usedThisMonth = getMonthlyLimit(c.slug as never);
    const res = await call(c, token);
    const body = (await res.json()) as { error?: string };
    assert.equal(res.status, 429);
    assert.match(body.error ?? "", /limit/i);
    assert.deepEqual(serviceCalls, []);
  });

  test(`${c.slug}: a demo account gets its own small allowance`, async () => {
    const { DEMO_AI_LIMITS } = await import("../lib/demo");
    const allowance = DEMO_AI_LIMITS[c.slug as keyof typeof DEMO_AI_LIMITS];
    assert.ok(allowance >= 1);
    account = { _id: USER_ID, tokenVersion: 0, isDemo: true, monthlyLimitOverrides: DEMO_AI_LIMITS };
    usedThisMonth = allowance;
    const res = await call(c, token);
    const body = (await res.json()) as { error?: string };
    assert.equal(res.status, 429);
    assert.match(body.error ?? "", /demo account/i);
    assert.deepEqual(serviceCalls, []);
  });
}
