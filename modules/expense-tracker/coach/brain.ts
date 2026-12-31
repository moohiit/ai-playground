// One coach turn: plan → run the queries on the user's own data → stream an
// answer grounded in the results. Two Gemini calls (planner + answer); the
// route counts the turn as one usage slot.
//
// The free tier allows ~20 requests a day PER MODEL for the whole app, so the
// two calls sit on different model buckets: the planner on 2.5 Flash (thinking
// off) and the answer on 2.5 Flash-Lite, each falling back to the other. If
// the planner is unavailable on both, the turn still answers — from the
// summary alone, like the original coach, with no lookups, cards or actions.
//
// Yields status lines and answer deltas as they happen, then one `final`
// event with the cards, actions and follow-ups (all built server-side).

import { completeJSON, streamText } from "@/lib/llm";
import type { JWTPayload } from "@/lib/auth";
import { buildCoachContext, getPrefs } from "../service";
import {
  coachAnswerPrompt,
  coachPlannerPrompt,
  coachPlannerSystem,
  coachSystem,
  type CoachTurn,
} from "../prompts";
import { buildActions, type BuiltActions } from "./actions";
import { buildCards } from "./cards";
import {
  geminiCoachPlanSchema,
  normalizePlan,
  parseDay,
  resolveToday,
  statusFor,
  type CoachPlan,
  type CoachQuery,
} from "./dsl";
import { loadActionContext, loadCoachGroups, runQuery, type CoachDataContext } from "./execute";
import { SPLITZY_FALLBACK_MODELS, SPLITZY_GEMINI_ONLY, SPLITZY_MODEL } from "../aiModels";
import { scrubForLLM } from "./privacy";
import type { CoachAction, CoachCard, QueryResult } from "./types";

// Both steps start on the model with the large free daily allowance and fall
// back to the 2.5 models (see ../aiModels). The planner prefers 2.5 Flash as
// its first backup and the answer 2.5 Flash-Lite, so when the main model is
// out, one question still takes one call from each of the small buckets.
// lib/llm switches thinking off on the 2.5 models (`disableThinking` for the
// planner; automatically for 2.5 Flash as a fallback).
const PLANNER_MODEL = SPLITZY_MODEL;
const PLANNER_FALLBACKS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
const ANSWER_MODEL = SPLITZY_MODEL;
const ANSWER_FALLBACKS = SPLITZY_FALLBACK_MODELS;
const PLANNER_BUDGET_MS = 15_000;
const ANSWER_BUDGET_MS = 20_000;
const MAX_RESULTS_JSON = 9_000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type CoachTurnEvent =
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | {
      type: "final";
      text: string;
      cards: CoachCard[];
      actions: CoachAction[];
      followups: string[];
    };

/** The data side of a turn. Swappable so the flow can be exercised without a database. */
export type CoachDeps = {
  getPrefs: (auth: JWTPayload) => Promise<{ baseCurrency: string; weekStart: number }>;
  buildSummary: (auth: JWTPayload) => Promise<string>;
  loadGroups: typeof loadCoachGroups;
  runQuery: typeof runQuery;
  loadActionContext: typeof loadActionContext;
};

export const defaultCoachDeps: CoachDeps = {
  getPrefs,
  buildSummary: buildCoachContext,
  loadGroups: loadCoachGroups,
  runQuery,
  loadActionContext,
};

export type CoachTurnInput = {
  auth: JWTPayload;
  message: string;
  history: CoachTurn[];
  /** The client's local date (YYYY-MM-DD); the server's UTC date when absent or implausible. */
  today?: string;
  /** False for the v1.17 app, which cannot show action cards. */
  allowActions: boolean;
  /** Aborted when the user taps Stop: no more Gemini reading, nothing more yielded. */
  signal?: AbortSignal;
};

/** The plan, or null when the planner could not be reached on any model. */
async function plan(
  input: CoachTurnInput,
  ctx: CoachDataContext
): Promise<CoachPlan | null> {
  const system = coachPlannerSystem({
    today: ctx.today,
    weekday: WEEKDAYS[parseDay(ctx.today).getUTCDay()],
    baseCurrency: ctx.base,
    groups: ctx.groups.map((g) => g.name).slice(0, 40),
    allowActions: input.allowActions,
  });
  const prompt = coachPlannerPrompt(input.history.slice(-6), input.message);
  try {
    const raw = await completeJSON<unknown>(scrubForLLM(prompt), geminiCoachPlanSchema, {
      system: scrubForLLM(system),
      model: PLANNER_MODEL,
      disableThinking: true,
      fallbackModels: PLANNER_FALLBACKS,
      geminiOnly: SPLITZY_GEMINI_ONLY,
      temperature: 0,
      maxOutputTokens: 1024,
      retryBudgetMs: PLANNER_BUDGET_MS,
      signal: input.signal,
    });
    const planned = normalizePlan(raw, { today: ctx.today, weekStart: ctx.weekStart });
    if (!input.allowActions) planned.actions = [];
    return planned;
  } catch (err) {
    if (input.signal?.aborted) throw err;
    // Busy, out of quota on every model, or unreadable output: answer from
    // the summary alone rather than failing the question.
    console.warn("[coach] planner unavailable:", err instanceof Error ? err.message : err);
    return null;
  }
}

type Outcome = { query: CoachQuery; result: QueryResult | null };

async function execute(
  queries: CoachQuery[],
  ctx: CoachDataContext,
  deps: CoachDeps
): Promise<Outcome[]> {
  const settled = await Promise.allSettled(queries.map((q) => deps.runQuery(q, ctx)));
  return settled.map((s, i) => {
    if (s.status === "fulfilled") return { query: queries[i], result: s.value };
    console.error("[coach] query failed:", queries[i].op, s.reason);
    return { query: queries[i], result: null };
  });
}

/** The grounding block appended to the answer's system prompt. */
function grounding(
  summary: string,
  outcomes: Outcome[],
  built: BuiltActions,
  plannerDown: boolean
): string {
  const parts = [`=== USER FINANCIAL SUMMARY ===\n${summary}`];
  if (plannerDown) {
    parts.push(
      "=== QUERY RESULTS ===\nDetailed lookups are unavailable right now. Answer from the summary alone; if the question needs details the summary doesn't have, say you can't look them up at the moment and to try again later. Don't offer to set anything up."
    );
  } else if (outcomes.length) {
    const asked = outcomes.map(({ query: q, result }) => ({
      query: {
        op: q.op,
        range: q.rangeLabel,
        ...(q.from ? { from: q.from } : {}),
        ...(q.to ? { to: q.to } : {}),
      },
      result: result ?? { note: "This lookup failed; say the data couldn't be read right now." },
    }));
    let json = JSON.stringify(asked);
    if (json.length > MAX_RESULTS_JSON) json = `${json.slice(0, MAX_RESULTS_JSON)}…(cut)`;
    parts.push(`=== QUERY RESULTS (JSON, base currency unless "currency" says otherwise) ===\n${json}`);
  } else {
    parts.push("=== QUERY RESULTS ===\nNo lookups were run for this message.");
  }
  if (built.actions.length) {
    parts.push(
      `=== PREPARED ACTIONS (waiting for the user to tap Confirm) ===\n${built.actions
        .map((a) => `- ${a.title}: ${a.lines.join("; ")}`)
        .join("\n")}`
    );
  }
  if (built.problems.length) {
    parts.push(`=== ACTIONS THAT COULD NOT BE PREPARED ===\n${built.problems.map((p) => `- ${p}`).join("\n")}`);
  }
  return parts.join("\n\n");
}

export async function* coachTurn(
  input: CoachTurnInput,
  deps: CoachDeps = defaultCoachDeps
): AsyncGenerator<CoachTurnEvent> {
  const { auth } = input;
  const today = resolveToday(input.today);
  const prefs = await deps.getPrefs(auth);
  const base = prefs.baseCurrency;

  // The summary takes a few aggregations; build it while the planner thinks.
  const summaryP = deps.buildSummary(auth).catch((err) => {
    console.error("[coach] summary failed:", err);
    return "Summary unavailable right now.";
  });
  const groups = await deps.loadGroups(auth, base);
  const ctx: CoachDataContext = { auth, base, weekStart: prefs.weekStart, today, groups };

  const planOrNull = await plan(input, ctx);
  input.signal?.throwIfAborted();
  const plannerDown = planOrNull === null;
  const planned: CoachPlan = planOrNull ?? { queries: [], actions: [], followups: [] };
  for (const q of planned.queries) yield { type: "status", text: statusFor(q) };

  const [outcomes, built] = await Promise.all([
    execute(planned.queries, ctx, deps),
    planned.actions.length
      ? deps.loadActionContext(ctx).then((actx) => buildActions(planned.actions, actx, undefined, input.message))
      : Promise.resolve<BuiltActions>({ actions: [], problems: [] }),
  ]);
  input.signal?.throwIfAborted();
  if (built.actions.length) yield { type: "status", text: "Preparing it for you to confirm" };

  const cards = buildCards(
    outcomes.flatMap((o) => (o.result ? [o.result] : [])),
    today
  );

  const summary = await summaryP;
  const system = `${coachSystem(base, today)}\n\n${grounding(summary, outcomes, built, plannerDown)}`;
  const prompt = coachAnswerPrompt(input.history.slice(-10), input.message);

  let text = "";
  // Falls back to another model only before the first chunk (see streamText);
  // out of quota on both, this throws GeminiError with the friendly message.
  for await (const chunk of streamText(scrubForLLM(prompt), {
    system: scrubForLLM(system),
    model: ANSWER_MODEL,
    fallbackModels: ANSWER_FALLBACKS,
    geminiOnly: SPLITZY_GEMINI_ONLY,
    temperature: 0.3,
    maxOutputTokens: 800,
    retryBudgetMs: ANSWER_BUDGET_MS,
    signal: input.signal,
  })) {
    input.signal?.throwIfAborted();
    if (!chunk) continue;
    text += chunk;
    yield { type: "delta", text: chunk };
  }

  if (!text.trim()) {
    if (!cards.length && !built.actions.length) throw new Error("The coach returned an empty answer");
    const fallback = built.actions.length ? "I've prepared it below; tap Confirm to save it." : "Here's what I found.";
    text = fallback;
    yield { type: "delta", text: fallback };
  }

  yield {
    type: "final",
    text: text.trim(),
    cards,
    actions: built.actions,
    followups: planned.followups,
  };
}
