// Which Gemini models Splitzy's AI features use, in the order they are tried.
//
// The free tier counts requests per model per day (checked in AI Studio on
// 2026-12-25): Gemini 3.5 Flash Lite allows 500, while 2.5 Flash-Lite and
// 2.5 Flash allow 20 each. So 3.5 Flash Lite goes first and the 2.5 models
// stay as backups for when it is busy or its day is used up. The other
// playground modules keep lib/llm's default (2.5 Flash-Lite), which this
// leaves free for them.
export const SPLITZY_MODEL = "gemini-3.5-flash-lite";
export const SPLITZY_FALLBACK_MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash"];
