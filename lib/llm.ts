import {
  SchemaType,
  TaskType,
  type Schema,
} from "@google/generative-ai";
import {
  fallbackComplete,
  fallbackConfig,
  fallbackStream,
  fallbackStreamText,
  type FallbackConfig,
} from "./fallbackProvider";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
  throw new Error("GEMINI_API_KEY is not set in environment variables");
}

const DEFAULT_TEXT_MODEL = "gemini-2.5-flash-lite";
const DEFAULT_VISION_MODEL = "gemini-2.5-flash-lite";
/**
 * Tried in order when a call names no fallbacks of its own. The free tier
 * counts requests per model per day (AI Studio, 2026-12-25: 2.5 Flash-Lite
 * 20, 3.5 Flash Lite 500, 2.5 Flash 20), so each one adds a fresh allowance.
 * 2.5 Flash runs with thinking off as a fallback (see below). Pass
 * `fallbackModels: []` to use the first model only.
 */
const DEFAULT_FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash"];
const DEFAULT_EMBED_MODEL = "gemini-embedding-001";
const DEFAULT_EMBED_DIMS = 768;

const API_BASE =
  process.env.GEMINI_API_BASE ??
  "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * Thrown when Gemini is overloaded (503) or out of quota (429) even after
 * retries and fallbacks. Carries an HTTP status so handleRouteError returns
 * the message verbatim instead of a generic 500.
 */
export class GeminiError extends Error {
  constructor(
    public status: number,
    message: string,
    public upstreamStatus: number
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

const RETRYABLE_STATUSES = new Set([429, 503]);
const RETRY_DELAYS_MS = [1000, 2000];
const MAX_RETRY_AFTER_MS = 4000;
/** Stop scheduling retries and fallbacks once this much time has passed. */
const DEFAULT_RETRY_BUDGET_MS = 20_000;
/** Thinking is switched off for these when they run as a fallback (it eats the output budget). */
const NO_THINKING_FALLBACK_MODELS = new Set(["gemini-2.5-flash"]);
/**
 * Whether to send `thinkingBudget: 0` to this model. Only the 2.5 family
 * takes it: Gemini 3.x rejects the field with a 400 (checked on
 * gemini-3.5-flash-lite, 2026-12-25), and its lite models do not think
 * unless asked, so there is nothing to switch off.
 */
function thinkingOff(model: string, wanted: boolean): boolean {
  return wanted && model.startsWith("gemini-2.5-");
}

const BUSY_MESSAGE =
  "The AI model is busy right now. Please try again in a moment.";
const RATE_LIMITED_MESSAGE =
  "The AI service is rate-limited right now. Please try again in a minute.";
const DAILY_QUOTA_MESSAGE =
  "The AI model's free daily quota is used up. Please try again tomorrow.";

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Delay before the next attempt: Retry-After / RetryInfo when present (capped), else backoff. */
function retryDelay(res: Response, detail: string, attempt: number): number {
  const header = Number(res.headers.get("retry-after"));
  const info = Number(detail.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/)?.[1]);
  const hinted = [header, info].find((n) => Number.isFinite(n) && n > 0);
  if (hinted !== undefined) return Math.min(hinted * 1000, MAX_RETRY_AFTER_MS);
  return RETRY_DELAYS_MS[attempt] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
}

/**
 * fetch() that only returns OK responses. 503s and per-minute 429s are
 * retried with a short backoff: the free tier sheds load on larger prompts
 * and an identical request usually succeeds a second or two later. A per-day
 * quota 429 is never retried, it will not clear until the daily reset.
 */
async function geminiFetch(
  url: string,
  init: RequestInit,
  label: string,
  retryBudgetMs = DEFAULT_RETRY_BUDGET_MS
): Promise<Response> {
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return res;

    const detail = await res.text().catch(() => "");
    if (!RETRYABLE_STATUSES.has(res.status)) {
      throw new Error(`Gemini ${label} error (${res.status}): ${detail}`);
    }

    const dailyQuota = res.status === 429 && /PerDay/.test(detail);
    const canRetry =
      !dailyQuota &&
      attempt < RETRY_DELAYS_MS.length &&
      Date.now() - started < retryBudgetMs;
    if (!canRetry) {
      console.error(
        `[gemini] ${label} ${res.status} after ${attempt + 1} attempt(s): ${detail.slice(0, 300)}`
      );
      const message = dailyQuota
        ? DAILY_QUOTA_MESSAGE
        : res.status === 429
          ? RATE_LIMITED_MESSAGE
          : BUSY_MESSAGE;
      throw new GeminiError(503, message, res.status);
    }

    const delay = retryDelay(res, detail, attempt);
    console.warn(
      `[gemini] ${label} returned ${res.status}; retry ${attempt + 1}/${RETRY_DELAYS_MS.length} in ${delay}ms`
    );
    await sleep(delay);
  }
}

/**
 * Models that answered with a per-day quota 429, and until when to skip them.
 * A per-day 429 will not clear until the daily reset, so calling that model
 * again (in the same request or the next one) only adds latency. The skip is
 * short so a quota bump or the reset is picked up without a restart; a probe
 * that is refused costs no quota.
 */
const dailyQuotaSkipUntil = new Map<string, number>();
const DAILY_QUOTA_SKIP_MS = 30 * 60 * 1000;

function skipForDailyQuota(model: string): boolean {
  const until = dailyQuotaSkipUntil.get(model);
  if (until === undefined) return false;
  if (Date.now() < until) return true;
  dailyQuotaSkipUntil.delete(model);
  return false;
}

/**
 * Try each model in order, moving on only when the previous one was busy or
 * out of quota (GeminiError). Every model has its own free-tier daily quota,
 * so a fallback both dodges overload and adds capacity. Models recently out
 * of their daily quota are skipped; if that is all of them, fail at once.
 */
async function withModelFallback<T>(
  allModels: string[],
  run: (model: string, isFallback: boolean) => Promise<T>,
  retryBudgetMs = DEFAULT_RETRY_BUDGET_MS
): Promise<T> {
  const started = Date.now();
  const models = allModels.filter((m) => !skipForDailyQuota(m));
  if (allModels.length > 0 && models.length === 0) {
    throw new GeminiError(503, DAILY_QUOTA_MESSAGE, 429);
  }
  for (const [i, model] of models.entries()) {
    try {
      // "Fallback" means not the caller's first choice, even when that was skipped.
      return await run(model, allModels.indexOf(model) > 0);
    } catch (err) {
      if (err instanceof GeminiError && err.message === DAILY_QUOTA_MESSAGE) {
        dailyQuotaSkipUntil.set(model, Date.now() + DAILY_QUOTA_SKIP_MS);
      }
      const next = models[i + 1];
      const outOfTime = Date.now() - started >= retryBudgetMs;
      if (!(err instanceof GeminiError) || !next || outOfTime) throw err;
      console.warn(
        `[gemini] ${model} unavailable (${err.upstreamStatus}); falling back to ${next}`
      );
    }
  }
  throw new Error("No Gemini model configured");
}

/** The first model, then its fallbacks (the default list if none are given), each once. */
function modelChain(first: string, fallbacks: string[] | undefined): string[] {
  return Array.from(new Set([first, ...(fallbacks ?? DEFAULT_FALLBACK_MODELS)]));
}

/**
 * The second provider for this call, or null: not configured, or the caller
 * keeps its data on Gemini (`geminiOnly`).
 */
function secondProvider(opts: { geminiOnly?: boolean }): FallbackConfig | null {
  return opts.geminiOnly ? null : fallbackConfig();
}

/** Not worth starting the second provider with less of the retry budget left than this. */
const PROVIDER_MIN_MS = 3000;

/**
 * withModelFallback, then the second provider (when there is one) if every
 * Gemini model was busy or out of quota and there is time left; it gets the
 * rest of the retry budget to start answering. If the provider fails too,
 * the Gemini error is what the caller sees, so the message stays the
 * friendly "busy" or "try again tomorrow".
 */
async function withFallback<T>(
  models: string[],
  run: (model: string, isFallback: boolean) => Promise<T>,
  retryBudgetMs: number = DEFAULT_RETRY_BUDGET_MS,
  provider: FallbackConfig | null,
  runProvider: (cfg: FallbackConfig, msLeft: number) => Promise<T>
): Promise<T> {
  const started = Date.now();
  try {
    return await withModelFallback(models, run, retryBudgetMs);
  } catch (err) {
    if (!provider || !(err instanceof GeminiError)) throw err;
    const msLeft = retryBudgetMs - (Date.now() - started);
    if (msLeft < PROVIDER_MIN_MS) throw err;
    console.warn(
      `[llm] every Gemini model unavailable (${err.upstreamStatus}); trying ${provider.model} on the fallback provider`
    );
    try {
      return await runProvider(provider, msLeft);
    } catch (providerErr) {
      console.error(
        "[llm] fallback provider failed:",
        providerErr instanceof Error ? providerErr.message : providerErr
      );
      throw err;
    }
  }
}

/** For tests: forget which models ran out of daily quota. */
export function clearModelSkips(): void {
  dailyQuotaSkipUntil.clear();
}

type CompleteOptions = {
  system?: string;
  maxOutputTokens?: number;
  temperature?: number;
  responseSchema?: Schema;
  model?: string;
  /**
   * Models to try, in order, when `model` is busy or out of quota (default:
   * DEFAULT_FALLBACK_MODELS; [] for none).
   */
  fallbackModels?: string[];
  /**
   * Switch thinking off (thinkingBudget 0) on every model tried, not only on
   * fallbacks. For 2.5 Flash used as a primary: its thinking tokens otherwise
   * eat the output budget. Not valid for Pro models, which always think.
   */
  disableThinking?: boolean;
  /** Stop scheduling retries and fallbacks after this many ms (default 20s). */
  retryBudgetMs?: number;
  /** Abort the request (and, for streamText, stop reading the stream). */
  signal?: AbortSignal;
  /**
   * Never send this prompt to the second provider (FALLBACK_LLM_*). For
   * Splitzy: its privacy policy names Gemini as the only AI service.
   */
  geminiOnly?: boolean;
};

async function callGeminiRaw(
  model: string,
  body: Record<string, unknown>,
  retryBudgetMs?: number,
  signal?: AbortSignal
): Promise<string> {
  const url = `${API_BASE}/${model}:generateContent?key=${GEMINI_API_KEY}`;
  const res = await geminiFetch(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    },
    "API",
    retryBudgetMs
  );

  const data = await res.json();
  const candidate = data?.candidates?.[0];
  if (!candidate?.content?.parts) {
    const reason = candidate?.finishReason ?? "unknown";
    throw new Error(`Gemini returned no content (finishReason: ${reason})`);
  }

  if (data.usageMetadata && process.env.NODE_ENV === "development") {
    console.log(
      `[gemini] prompt: ${data.usageMetadata.promptTokenCount}, ` +
        `thinking: ${data.usageMetadata.thoughtsTokenCount ?? 0}, ` +
        `output: ${data.usageMetadata.candidatesTokenCount}, ` +
        `finish: ${candidate.finishReason}`
    );
  }

  const textPart = candidate.content.parts.find(
    (p: { text?: string }) => p.text !== undefined
  );
  if (!textPart) {
    throw new Error("No text in Gemini response");
  }
  return textPart.text;
}

function buildTextBody(
  prompt: string,
  opts: CompleteOptions,
  disableThinking: boolean
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      maxOutputTokens: opts.maxOutputTokens ?? 65536,
      temperature: opts.temperature ?? 0.3,
      ...(opts.responseSchema
        ? {
            responseMimeType: "application/json",
            responseSchema: opts.responseSchema,
          }
        : {}),
      ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };

  if (opts.system) {
    body.systemInstruction = { parts: [{ text: opts.system }] };
  }
  return body;
}

export async function complete(
  prompt: string,
  opts: CompleteOptions = {}
): Promise<string> {
  const models = modelChain(opts.model ?? DEFAULT_TEXT_MODEL, opts.fallbackModels);
  return withFallback(
    models,
    (model, isFallback) =>
      callGeminiRaw(
        model,
        buildTextBody(
          prompt,
          opts,
          thinkingOff(
            model,
            opts.disableThinking === true ||
              (isFallback && NO_THINKING_FALLBACK_MODELS.has(model))
          )
        ),
        opts.retryBudgetMs,
        opts.signal
      ),
    opts.retryBudgetMs,
    secondProvider(opts),
    (cfg, msLeft) =>
      fallbackComplete(cfg, {
        prompt,
        system: opts.system,
        temperature: opts.temperature,
        maxOutputTokens: opts.maxOutputTokens,
        responseSchema: opts.responseSchema,
        signal: opts.signal,
        timeoutMs: msLeft,
      })
  );
}

function extractJSON(raw: string): string {
  let text = raw.trim();

  const fenced = text.match(/```(?:json)?\s*\n?([\s\S]*?)```/);
  if (fenced) text = fenced[1].trim();

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end > start) {
    text = text.slice(start, end + 1);
  }

  return text;
}

export async function* streamText(
  prompt: string,
  opts: Omit<CompleteOptions, "responseSchema"> = {}
): AsyncGenerator<string> {
  // Fallbacks (other models, then the second provider) are only tried while
  // opening the stream: once text has started flowing, switching would repeat
  // or garble it.
  const models = modelChain(opts.model ?? DEFAULT_TEXT_MODEL, opts.fallbackModels);
  const { res, fromProvider } = await withFallback(
    models,
    async (modelName, isFallback) => ({
      fromProvider: false,
      res: await geminiFetch(
        `${API_BASE}/${modelName}:streamGenerateContent?alt=sse&key=${GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            buildTextBody(
              prompt,
              opts,
              thinkingOff(
                modelName,
                opts.disableThinking === true ||
                  (isFallback && NO_THINKING_FALLBACK_MODELS.has(modelName))
              )
            )
          ),
          ...(opts.signal ? { signal: opts.signal } : {}),
        },
        "stream",
        opts.retryBudgetMs
      ),
    }),
    opts.retryBudgetMs,
    secondProvider(opts),
    async (cfg, msLeft) => ({
      fromProvider: true,
      res: await fallbackStream(cfg, {
        prompt,
        system: opts.system,
        temperature: opts.temperature,
        maxOutputTokens: opts.maxOutputTokens,
        signal: opts.signal,
        timeoutMs: msLeft,
      }),
    })
  );

  if (!res.body) throw new Error("Gemini stream error: empty response body");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          if (fromProvider) {
            const text = fallbackStreamText(parsed);
            if (text) yield text;
            continue;
          }
          const parts: Array<{ text?: string }> =
            parsed?.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (part.text) yield part.text;
          }
        } catch {
          // partial JSON — skip, next chunk will complete it
        }
      }
    }
  } finally {
    // The caller stopped early (or the request was aborted): stop downloading.
    if (!finished) reader.cancel().catch(() => {});
  }
}

export async function completeJSON<T>(
  prompt: string,
  schema: Schema,
  opts: Omit<CompleteOptions, "responseSchema"> = {}
): Promise<T> {
  const raw = await complete(prompt, {
    ...opts,
    maxOutputTokens: opts.maxOutputTokens ?? 65536,
    responseSchema: schema,
  });

  const cleaned = extractJSON(raw);
  return JSON.parse(cleaned) as T;
}

type VisionInput = {
  prompt: string;
  imageBase64: string;
  mimeType: string;
  system?: string;
  responseSchema?: Schema;
  maxOutputTokens?: number;
  /** The model to try first (default: the shared vision model). */
  model?: string;
  /** Models to try, in order, when the vision model is busy or out of quota (default as for text). */
  fallbackModels?: string[];
};

export async function vision(input: VisionInput): Promise<string> {
  const buildBody = (disableThinking: boolean): Record<string, unknown> => ({
    ...(input.system
      ? { systemInstruction: { parts: [{ text: input.system }] } }
      : {}),
    contents: [
      {
        role: "user",
        parts: [
          { text: input.prompt },
          {
            inlineData: {
              data: input.imageBase64,
              mimeType: input.mimeType,
            },
          },
        ],
      },
    ],
    generationConfig: {
      maxOutputTokens: input.maxOutputTokens ?? 65536,
      temperature: 0.2,
      ...(input.responseSchema
        ? {
            responseMimeType: "application/json",
            responseSchema: input.responseSchema,
          }
        : {}),
      ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  });

  // Same per-model daily buckets as text: a fallback keeps receipt scans
  // working when the first model's free allowance for the day is gone.
  // Images never go to the second provider.
  return withModelFallback(
    modelChain(input.model ?? DEFAULT_VISION_MODEL, input.fallbackModels),
    (model, isFallback) =>
      callGeminiRaw(
        model,
        buildBody(
          thinkingOff(model, isFallback && NO_THINKING_FALLBACK_MODELS.has(model))
        )
      )
  );
}

async function embedRest(
  texts: string[],
  taskType: TaskType,
  outputDimensionality: number
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const url = `${API_BASE}/${DEFAULT_EMBED_MODEL}:batchEmbedContents?key=${GEMINI_API_KEY}`;
  const body = {
    requests: texts.map((text) => ({
      model: `models/${DEFAULT_EMBED_MODEL}`,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality,
    })),
  };
  const res = await geminiFetch(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    "embed"
  );
  const data = (await res.json()) as {
    embeddings: { values: number[] }[];
  };
  // gemini-embedding-001 returns unnormalized vectors whenever
  // outputDimensionality is lower than the model's native 3072.
  // Atlas cosine similarity expects unit vectors, so normalize here.
  return data.embeddings.map((e) => l2Normalize(e.values));
}

function l2Normalize(v: number[]): number[] {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const norm = Math.sqrt(sum);
  if (norm === 0) return v;
  const out = new Array<number>(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / norm;
  return out;
}

export async function embed(
  text: string,
  opts: { taskType?: TaskType; outputDimensionality?: number } = {}
): Promise<number[]> {
  const [values] = await embedRest(
    [text],
    opts.taskType ?? TaskType.RETRIEVAL_DOCUMENT,
    opts.outputDimensionality ?? DEFAULT_EMBED_DIMS
  );
  return values;
}

export async function embedBatch(
  texts: string[],
  taskType: TaskType = TaskType.RETRIEVAL_DOCUMENT,
  outputDimensionality: number = DEFAULT_EMBED_DIMS
): Promise<number[][]> {
  return embedRest(texts, taskType, outputDimensionality);
}

export { SchemaType, TaskType };
