/**
 * A second AI provider, tried only when every Gemini model in a call's list is
 * busy or out of its free daily quota. Any endpoint that speaks the OpenAI
 * chat completions API works: Groq, OpenRouter, Cloudflare Workers AI and
 * others. It is off unless FALLBACK_LLM_API_KEY and FALLBACK_LLM_MODEL are
 * set (see .env.example).
 *
 * Text only. Images and embeddings stay on Gemini: another embedding model
 * would not match the vectors already stored for PDF Chat and YouTube Q&A.
 */

const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
/** Gemini allows 65k output tokens; most models behind these endpoints allow far fewer. */
const MAX_OUTPUT_TOKENS = 8192;
/** How long to wait for the provider to start answering, when the caller does not say. */
const DEFAULT_TIMEOUT_MS = 15_000;

export type FallbackConfig = { apiKey: string; baseUrl: string; model: string };

/** The provider's settings, or null when it is not configured. */
export function fallbackConfig(
  env: Record<string, string | undefined> = process.env
): FallbackConfig | null {
  const apiKey = env.FALLBACK_LLM_API_KEY?.trim();
  const model = env.FALLBACK_LLM_MODEL?.trim();
  if (!apiKey || !model) return null;
  const baseUrl = (env.FALLBACK_LLM_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return { apiKey, baseUrl, model };
}

export type FallbackRequest = {
  prompt: string;
  system?: string;
  temperature?: number;
  maxOutputTokens?: number;
  /** A Gemini response schema. The reply is asked to be JSON that follows it. */
  responseSchema?: unknown;
  signal?: AbortSignal;
  /** How long to wait for the provider to start answering. */
  timeoutMs?: number;
};

function buildBody(
  cfg: FallbackConfig,
  req: FallbackRequest,
  stream: boolean
): Record<string, unknown> {
  // Gemini's schema types are already JSON Schema's ("object", "string"...),
  // so the schema can be shown to the model as it is.
  const jsonRule = req.responseSchema
    ? "Reply with one JSON object and nothing else. It must follow this JSON schema:\n" +
      JSON.stringify(req.responseSchema)
    : "";
  const system = [req.system, jsonRule].filter(Boolean).join("\n\n");
  return {
    model: cfg.model,
    messages: [
      ...(system ? [{ role: "system", content: system }] : []),
      { role: "user", content: req.prompt },
    ],
    temperature: req.temperature ?? 0.3,
    max_tokens: Math.min(req.maxOutputTokens ?? MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS),
    ...(req.responseSchema ? { response_format: { type: "json_object" } } : {}),
    ...(stream ? { stream: true } : {}),
  };
}

/**
 * POST to /chat/completions and return the response once it is OK. The
 * timeout runs until `done()`: after the body for a single completion, but
 * only until the response starts for a stream, so a long one is not cut off.
 */
async function post(
  cfg: FallbackConfig,
  body: Record<string, unknown>,
  req: FallbackRequest
): Promise<{ res: Response; done: () => void }> {
  const ctrl = new AbortController();
  const timer = setTimeout(
    () => ctrl.abort(new Error("Fallback provider timed out")),
    req.timeoutMs ?? DEFAULT_TIMEOUT_MS
  );
  const done = () => clearTimeout(timer);
  const onAbort = () => ctrl.abort(req.signal?.reason);
  if (req.signal?.aborted) onAbort();
  else req.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Fallback provider error (${res.status}): ${detail.slice(0, 300)}`);
    }
    return { res, done };
  } catch (err) {
    done();
    throw err;
  }
}

/** One completion. Returns the reply's text, as Gemini's path does. */
export async function fallbackComplete(
  cfg: FallbackConfig,
  req: FallbackRequest
): Promise<string> {
  const { res, done } = await post(cfg, buildBody(cfg, req, false), req);
  try {
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("Fallback provider returned no content");
    }
    return text;
  } finally {
    done();
  }
}

/**
 * Open a streamed completion. The body is server-sent events: read each
 * `data:` line with fallbackStreamText, and stop at `data: [DONE]`.
 */
export async function fallbackStream(
  cfg: FallbackConfig,
  req: FallbackRequest
): Promise<Response> {
  const { res, done } = await post(cfg, buildBody(cfg, req, true), req);
  done();
  if (!res.body) throw new Error("Fallback provider stream had no body");
  return res;
}

/** The text in one parsed `data:` payload of a streamed completion. */
export function fallbackStreamText(payload: unknown): string {
  const delta = (payload as { choices?: { delta?: { content?: unknown } }[] })?.choices?.[0]
    ?.delta?.content;
  return typeof delta === "string" ? delta : "";
}
