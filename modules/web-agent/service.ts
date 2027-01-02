import { completeJSON } from "@/lib/llm";
import {
  geminiScrapeSchema,
  scrapeResultSchema,
  type ScrapeInput,
  type ScrapeResult,
} from "./schemas";
import { SYSTEM_PROMPT, buildScrapePrompt } from "./prompts";
import { fetchPublicPage } from "./safeFetch";

function stripHtml(html: string): string {
  let cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<header[\s\S]*?<\/header>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/\s(on\w+)="[^"]*"/gi, "")
    .replace(/\s(on\w+)='[^']*'/gi, "");

  if (cleaned.length > 30_000) {
    cleaned = cleaned.slice(0, 30_000) + "\n<!-- truncated -->";
  }

  return cleaned;
}

export async function scrapeUrl(input: ScrapeInput): Promise<ScrapeResult> {
  // Checks every hop against private addresses, follows redirects itself,
  // and stops at 2 MB and 15 seconds (see safeFetch.ts).
  const page = await fetchPublicPage(input.url, {
    maxBytes: 2 * 1024 * 1024,
    timeoutMs: 15_000,
    accept: ["text/html", "text/plain"],
  });
  const html = page.text;
  const stripped = stripHtml(html);

  const raw = await completeJSON<unknown>(
    buildScrapePrompt(input.instruction, stripped),
    geminiScrapeSchema,
    { system: SYSTEM_PROMPT, maxOutputTokens: 8192 }
  );

  const parsed = scrapeResultSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Extraction failed: ${parsed.error.message}`);
  }

  return parsed.data;
}
