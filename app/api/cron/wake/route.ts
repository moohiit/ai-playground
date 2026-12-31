import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Morning alarm clock for the sites that run on Render's free tier.
//
// A free Render service sleeps after 15 minutes without traffic and takes
// 30 seconds or more to answer the next visitor. Each of those sites keeps
// itself (and its sibling) awake during the day by pinging the others every
// 10 minutes, but nothing inside a sleeping server can wake it. This route
// is that first knock: Vercel Cron calls it once a day (see vercel.json) and
// it requests each site's health URL, which starts the daytime loop.
//
// The sites keep each other awake only from 10:00 to 19:00 IST (04:30-13:30
// UTC; backend/utils/keepAlive.js in each), so that two of them fit in
// Render's 750 free hours a month. A Hobby cron fires somewhere within its
// hour, so "0 5 * * *" lands between 10:30 and 11:30 IST: always inside that
// window. A knock before 10:00 IST would only wake a site for 15 minutes.
//
// It lives here because this app is always on and already has a daily cron.
// The old alarm was a scheduled GitHub workflow, which GitHub switched off
// after 60 days without a commit and which fired hours late when it ran.
//
// WAKE_URLS (comma-separated) replaces the default list.
const DEFAULT_WAKE_URLS = [
  "https://sastagram.mohitpatel.org/healthz",
  "https://shopease.mohitpatel.org/healthz",
];

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function wakeUrls(): string[] {
  const fromEnv = (process.env.WAKE_URLS ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => u.startsWith("https://"));
  return fromEnv.length > 0 ? fromEnv : DEFAULT_WAKE_URLS;
}

async function knock(url: string) {
  const started = Date.now();
  try {
    // A cold start can take most of a minute, so wait nearly that long.
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(50_000),
    });
    return { url, ok: res.ok, status: res.status, ms: Date.now() - started };
  } catch (err) {
    return {
      url,
      ok: false,
      status: 0,
      ms: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// Fails closed like the other cron route: without CRON_SECRET nobody can
// trigger it. Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("[cron/wake] CRON_SECRET is not set — refusing to run");
    return NextResponse.json({ error: "Cron not configured" }, { status: 503 });
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = await Promise.all(wakeUrls().map(knock));
  for (const r of results) {
    if (!r.ok) console.error("[cron/wake] did not wake", r);
  }
  return NextResponse.json({ results });
}
