import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { comparePassword, signToken } from "@/lib/auth";
import { User } from "@/models/User";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { getClientKey } from "@/lib/rateLimit";
import { sharedRateLimit } from "@/lib/sharedRateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
}).strict();

// Sign-in attempts allowed per 15 minutes, counted across all server
// instances (lib/sharedRateLimit.ts). Per address, so one client cannot try
// many accounts; per email, so spreading the guesses for one account over
// many addresses does not help either. Every attempt counts, right or wrong,
// and an email with no account is counted the same way as one with an
// account, so the refusal says nothing about which emails are registered.
const WINDOW_MS = 15 * 60 * 1000;
const ATTEMPTS_PER_ADDRESS = 20;
const ATTEMPTS_PER_EMAIL = 10;

// A bcrypt hash (cost 12, like real ones) of a random string nobody knows.
// An email with no account is checked against it, so that answer takes as
// long as a wrong password does instead of coming back at once.
const NO_ACCOUNT_HASH = "$2a$12$6aOrtpR4vh35Dmzgd5cDku/aVHwu/DeS7nkhlcmMuDiyV//U6wpUW";

function emailKey(email: string): string {
  // Stored for the length of the window; a hash keeps the addresses people
  // typed out of the database.
  return createHash("sha256").update(email).digest("hex").slice(0, 32);
}

function tooManyAttempts(resetAt: number): NextResponse {
  const seconds = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  const minutes = Math.ceil(seconds / 60);
  return NextResponse.json(
    {
      error: `Too many sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    },
    { status: 429, headers: { "Retry-After": String(seconds) } }
  );
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }
    const email = parsed.data.email.toLowerCase();

    const byAddress = await sharedRateLimit(
      `login-ip:${getClientKey(req)}`,
      ATTEMPTS_PER_ADDRESS,
      WINDOW_MS
    );
    if (!byAddress.allowed) return tooManyAttempts(byAddress.resetAt);

    const byEmail = await sharedRateLimit(
      `login-email:${emailKey(email)}`,
      ATTEMPTS_PER_EMAIL,
      WINDOW_MS
    );
    if (!byEmail.allowed) return tooManyAttempts(byEmail.resetAt);

    await connectDB();

    const user = await User.findOne({ email });
    const valid = await comparePassword(
      parsed.data.password,
      user?.passwordHash ?? NO_ACCOUNT_HASH
    );
    if (!user || !valid) {
      throw new ApiError(401, "Invalid email or password");
    }

    if (!user.emailVerified) {
      return NextResponse.json(
        {
          error: "Please verify your email before signing in.",
          code: "EMAIL_NOT_VERIFIED",
          email: user.email,
        },
        { status: 403 }
      );
    }

    const token = signToken({
      userId: user._id.toString(),
      email: user.email,
      name: user.name,
      tv: user.tokenVersion ?? 0,
    });

    return NextResponse.json({
      token,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        isDemo: user.isDemo === true,
        demoExpiresAt: user.isDemo ? user.demoExpiresAt ?? null : null,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
