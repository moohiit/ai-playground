/**
 * lib/llm.ts: which model is asked, in what order, when Gemini is busy or out
 * of its daily quota, and when the second provider (FALLBACK_LLM_*) steps in.
 * fetch is replaced with a script, so nothing leaves the machine.
 *
 * Run: npm test
 */
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Schema } from "@google/generative-ai";

process.env.GEMINI_API_KEY = "test-key-not-real";
process.env.GEMINI_API_BASE = "https://gemini.test/v1beta/models";
delete process.env.FALLBACK_LLM_API_KEY;
delete process.env.FALLBACK_LLM_MODEL;
delete process.env.FALLBACK_LLM_BASE_URL;

type Llm = typeof import("../lib/llm");
let llm: Llm;

type Call = { url: string; body: Record<string, any>; headers: Headers };
type Reply = Response | (() => Response);
let calls: Call[] = [];
let script: (call: Call) => Reply;

const realFetch = globalThis.fetch;
const realWarn = console.warn;
const realError = console.error;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const geminiOk = (text: string) =>
  json(200, { candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] });
const perDay = () =>
  json(429, {
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      details: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }],
    },
  });
// A tiny Retry-After keeps the retries fast in tests.
const busy = () => json(503, { error: { code: 503, status: "UNAVAILABLE" } }, { "retry-after": "0.001" });
const sse = (lines: string[]) =>
  new Response(lines.map((l) => `data: ${l}\n\n`).join(""), {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
const providerOk = (content: string) =>
  json(200, { choices: [{ index: 0, message: { role: "assistant", content } }] });

/** The Gemini model a call went to, or "provider" for the second provider. */
function target(call: Call): string {
  if (call.url.startsWith("https://provider.test/")) return "provider";
  const m = call.url.match(/\/models\/([^:]+):/);
  return m ? m[1] : call.url;
}
const order = () => calls.map(target);

function useProvider() {
  process.env.FALLBACK_LLM_API_KEY = "provider-key-not-real";
  process.env.FALLBACK_LLM_MODEL = "some-open-model";
  process.env.FALLBACK_LLM_BASE_URL = "https://provider.test/v1/";
}

before(async () => {
  llm = await import("../lib/llm");
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : {},
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    const reply = script(call);
    return typeof reply === "function" ? reply() : reply;
  }) as typeof fetch;
  console.warn = () => {};
  console.error = () => {};
});

after(() => {
  globalThis.fetch = realFetch;
  console.warn = realWarn;
  console.error = realError;
});

beforeEach(() => {
  calls = [];
  llm.clearModelSkips();
  delete process.env.FALLBACK_LLM_API_KEY;
  delete process.env.FALLBACK_LLM_MODEL;
  delete process.env.FALLBACK_LLM_BASE_URL;
});

test("the first model answers: no fallback", async () => {
  script = () => geminiOk("hello");
  assert.equal(await llm.complete("hi"), "hello");
  assert.deepEqual(order(), ["gemini-2.5-flash-lite"]);
});

test("a per-day 429 moves straight to the next default model, without retrying", async () => {
  script = (c) => (target(c) === "gemini-2.5-flash-lite" ? perDay() : geminiOk("from 3.5"));
  assert.equal(await llm.complete("hi"), "from 3.5");
  assert.deepEqual(order(), ["gemini-2.5-flash-lite", "gemini-3.5-flash-lite"]);
  // 3.x rejects thinkingBudget, so none is sent to it.
  assert.equal(calls[1].body.generationConfig.thinkingConfig, undefined);
});

test("a 503 is retried twice, then the next model is tried", async () => {
  script = (c) => (target(c) === "gemini-2.5-flash-lite" ? busy() : geminiOk("ok"));
  assert.equal(await llm.complete("hi"), "ok");
  assert.deepEqual(order(), [
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-3.5-flash-lite",
  ]);
});

test("the default order ends on 2.5 Flash, with thinking off", async () => {
  script = (c) => (target(c) === "gemini-2.5-flash" ? geminiOk("last") : perDay());
  assert.equal(await llm.complete("hi"), "last");
  assert.deepEqual(order(), ["gemini-2.5-flash-lite", "gemini-3.5-flash-lite", "gemini-2.5-flash"]);
  assert.deepEqual(calls[2].body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
});

test("a model out of its day is skipped on the next call", async () => {
  script = (c) => (target(c) === "gemini-2.5-flash-lite" ? perDay() : geminiOk("ok"));
  await llm.complete("first");
  calls = [];
  await llm.complete("second");
  assert.deepEqual(order(), ["gemini-3.5-flash-lite"]);
});

test("a caller's own fallback list replaces the default; [] means none", async () => {
  script = () => perDay();
  await assert.rejects(
    llm.complete("hi", { model: "gemini-3.5-flash-lite", fallbackModels: ["gemini-2.5-flash-lite"] }),
    llm.GeminiError
  );
  assert.deepEqual(order(), ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]);

  llm.clearModelSkips();
  calls = [];
  await assert.rejects(llm.complete("hi", { fallbackModels: [] }), llm.GeminiError);
  assert.deepEqual(order(), ["gemini-2.5-flash-lite"]);
});

test("the same model is never asked twice in one chain", async () => {
  script = () => perDay();
  await assert.rejects(llm.complete("hi", { model: "gemini-3.5-flash-lite" }), llm.GeminiError);
  assert.deepEqual(order(), ["gemini-3.5-flash-lite", "gemini-2.5-flash"]);
});

test("a 400 is not a reason to fall back", async () => {
  script = () => json(400, { error: { code: 400, message: "bad request" } });
  await assert.rejects(llm.complete("hi"), (err: Error) => {
    assert.ok(!(err instanceof llm.GeminiError));
    return true;
  });
  assert.deepEqual(order(), ["gemini-2.5-flash-lite"]);
});

test("without FALLBACK_LLM_* set, all Gemini out of quota gives the friendly error", async () => {
  script = () => perDay();
  await assert.rejects(llm.complete("hi"), (err: unknown) => {
    assert.ok(err instanceof llm.GeminiError);
    assert.equal(err.status, 503);
    assert.match(err.message, /daily quota/);
    return true;
  });
  assert.ok(!order().includes("provider"));
});

test("with FALLBACK_LLM_* set, the second provider answers after every Gemini model", async () => {
  useProvider();
  script = (c) => (target(c) === "provider" ? providerOk("from the provider") : perDay());
  assert.equal(
    await llm.complete("hi", { system: "Be brief.", temperature: 0.7, maxOutputTokens: 1024 }),
    "from the provider"
  );
  assert.deepEqual(order(), [
    "gemini-2.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "provider",
  ]);
  const call = calls[3];
  assert.equal(call.url, "https://provider.test/v1/chat/completions");
  assert.equal(call.headers.get("authorization"), "Bearer provider-key-not-real");
  assert.equal(call.body.model, "some-open-model");
  assert.deepEqual(call.body.messages, [
    { role: "system", content: "Be brief." },
    { role: "user", content: "hi" },
  ]);
  assert.equal(call.body.temperature, 0.7);
  assert.equal(call.body.max_tokens, 1024);
  assert.equal(call.body.response_format, undefined);
});

test("once every Gemini model is known to be out, the provider is asked first", async () => {
  useProvider();
  script = (c) => (target(c) === "provider" ? providerOk("ok") : perDay());
  await llm.complete("first");
  calls = [];
  await llm.complete("second");
  assert.deepEqual(order(), ["provider"]);
});

test("completeJSON through the provider asks for JSON and returns the same shape", async () => {
  useProvider();
  const schema: Schema = {
    type: llm.SchemaType.OBJECT,
    properties: { sql: { type: llm.SchemaType.STRING } },
    required: ["sql"],
  };
  script = (c) =>
    target(c) === "provider" ? providerOk('```json\n{"sql":"SELECT 1"}\n```') : perDay();
  const out = await llm.completeJSON<{ sql: string }>("count rows", schema, { system: "SQL only." });
  assert.deepEqual(out, { sql: "SELECT 1" });
  const call = calls.at(-1)!;
  assert.deepEqual(call.body.response_format, { type: "json_object" });
  assert.match(call.body.messages[0].content, /^SQL only\.\n\nReply with one JSON object/);
  assert.match(call.body.messages[0].content, /"sql"/);
});

test("if the provider fails too, the caller still gets the Gemini error", async () => {
  useProvider();
  script = (c) => (target(c) === "provider" ? json(500, { error: "down" }) : perDay());
  await assert.rejects(llm.complete("hi"), (err: unknown) => {
    assert.ok(err instanceof llm.GeminiError);
    assert.match(err.message, /daily quota/);
    return true;
  });
  assert.equal(order().at(-1), "provider");
});

test("with under 3 s of the budget left, the provider is not started", async () => {
  useProvider();
  script = (c) => (target(c) === "provider" ? providerOk("should not happen") : perDay());
  await assert.rejects(llm.complete("hi", { retryBudgetMs: 2000 }), llm.GeminiError);
  assert.ok(!order().includes("provider"));
});

test("a provider that never answers is given up on when the budget runs out", async () => {
  useProvider();
  script = () => perDay();
  const scripted = globalThis.fetch;
  // The provider hangs until its request is aborted.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).startsWith("https://provider.test/")) return scripted(input, init);
    calls.push({ url: String(input), body: {}, headers: new Headers(init?.headers) });
    return new Promise<Response>((_, reject) => {
      init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
    });
  }) as typeof fetch;
  try {
    const started = Date.now();
    await assert.rejects(llm.complete("hi", { retryBudgetMs: 3200 }), (err: unknown) => {
      assert.ok(err instanceof llm.GeminiError);
      return true;
    });
    const took = Date.now() - started;
    assert.ok(took >= 3000 && took < 4500, `took ${took} ms`);
    assert.equal(order().at(-1), "provider");
  } finally {
    globalThis.fetch = scripted;
  }
});

test("geminiOnly keeps the prompt off the provider", async () => {
  useProvider();
  script = (c) => (target(c) === "provider" ? providerOk("should not happen") : perDay());
  await assert.rejects(llm.complete("private", { geminiOnly: true }), llm.GeminiError);
  assert.ok(!order().includes("provider"));
});

test("a non-quota Gemini error never reaches the provider", async () => {
  useProvider();
  script = (c) =>
    target(c) === "provider" ? providerOk("should not happen") : json(400, { error: "bad" });
  await assert.rejects(llm.complete("hi"));
  assert.deepEqual(order(), ["gemini-2.5-flash-lite"]);
});

test("streamText reads Gemini's stream", async () => {
  script = () =>
    sse([
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hel" }] } }] }),
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "lo" }] } }] }),
    ]);
  let text = "";
  for await (const chunk of llm.streamText("hi")) text += chunk;
  assert.equal(text, "Hello");
  assert.match(calls[0].url, /gemini-2\.5-flash-lite:streamGenerateContent\?alt=sse/);
});

test("streamText falls back to the next model, then to the provider's stream", async () => {
  useProvider();
  script = (c) =>
    target(c) === "provider"
      ? sse([
          JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }),
          JSON.stringify({ choices: [{ delta: { content: "Hi " } }] }),
          JSON.stringify({ choices: [{ delta: { content: "there" } }] }),
          "[DONE]",
        ])
      : perDay();
  let text = "";
  for await (const chunk of llm.streamText("hi")) text += chunk;
  assert.equal(text, "Hi there");
  assert.deepEqual(order(), [
    "gemini-2.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "provider",
  ]);
  assert.equal(calls[3].body.stream, true);
});

test("vision falls back between Gemini models but never sends images to the provider", async () => {
  useProvider();
  script = (c) => (target(c) === "provider" ? providerOk("should not happen") : perDay());
  await assert.rejects(
    llm.vision({ prompt: "read this", imageBase64: "AAAA", mimeType: "image/png" }),
    llm.GeminiError
  );
  assert.deepEqual(order(), ["gemini-2.5-flash-lite", "gemini-3.5-flash-lite", "gemini-2.5-flash"]);
});
