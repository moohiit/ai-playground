import mongoose from "mongoose";
import { ApiError } from "./apiError";
import { connectDB } from "./db";
import { User } from "@/models/User";
import type { ProjectSlug } from "./limits";

/**
 * "Try the demo": a visitor gets a private account with sample data and no
 * email behind it, so they can look around without signing up.
 *
 * Because nobody is accountable for such an account, it is fenced in on the
 * server: it cannot reach a registered user, send mail, receive push, upload
 * to paid storage or publish a link, its AI allowance is small, and it is
 * removed a day after it was made. This file holds the limits and the guard
 * the routes and services call; creating, seeding and removing the accounts
 * lives in lib/demoAccounts.ts.
 */

/** Reserved for names that can never resolve, so nothing sent here arrives. */
export const DEMO_EMAIL_DOMAIN = "demo.invalid";

export const DEMO_NAME = "Demo User";

export const DEMO_TTL_MS = 24 * 60 * 60 * 1000;

/** Demo accounts alive at once. Past this, visitors are asked to come back. */
export const DEMO_MAX_LIVE_ACCOUNTS = 150;

/** New demo accounts one client may start in an hour. */
export const DEMO_ACCOUNTS_PER_CLIENT_PER_HOUR = 5;

/** AI requests per day for every demo account put together. */
export const DEMO_DAILY_AI_REQUESTS = 60;

/** Each demo account's own allowance, stored as its monthlyLimitOverrides. */
export const DEMO_AI_LIMITS: Record<ProjectSlug, number> = {
  "resume-matcher": 3,
  "sql-generator": 6,
  "expense-tracker": 12,
  "content-generator": 2,
  "pdf-chat": 6,
  "youtube-qa": 3,
  "repo-explainer": 2,
  "web-agent": 3,
  "voice-assistant": 10,
  "eval-harness": 1,
};

export const DEMO_NO_REGISTERED_PEOPLE =
  "The demo account can't add registered people. Add them as a guest instead, or create a free account.";

/**
 * Filter for looking up a person by email on someone's behalf: a demo account
 * is nobody's contact, so to everyone else it does not exist.
 */
export const REAL_ACCOUNTS_ONLY = { isDemo: { $ne: true } } as const;

export async function isDemoUser(userId: string | null | undefined): Promise<boolean> {
  if (!userId || !mongoose.isValidObjectId(userId)) return false;
  await connectDB();
  return !!(await User.exists({ _id: userId, isDemo: true }));
}

/** Refuse an action a demo account must not take. 403, with `message` shown as is. */
export async function assertNotDemo(userId: string, message: string): Promise<void> {
  if (await isDemoUser(userId)) throw new ApiError(403, message);
}
