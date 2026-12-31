import { connectDB } from "@/lib/db";
import { UserPrefs } from "./models";
import { isTimeZone, timeZoneToStore } from "./checkin/core";

/**
 * Keep the time zone the user's app or browser reports (Intl's resolved time
 * zone), so the weekly check-in push comes on their own Monday (see
 * checkin/cron.ts). App versions that do not send one leave it unset, which
 * means India's. Writes only when it changes. Best effort: never throws.
 */
export async function rememberTimeZone(userId: string, device: unknown): Promise<void> {
  try {
    if (!isTimeZone(device)) return;
    await connectDB();
    const prefs = await UserPrefs.findOne({ userId }).select("timeZone").lean();
    const next = timeZoneToStore(prefs?.timeZone, device);
    if (!next) return;
    await UserPrefs.updateOne(
      { userId },
      { $set: { timeZone: next } },
      { upsert: true, setDefaultsOnInsert: true }
    );
  } catch (err) {
    console.error("[timeZone] could not save", err instanceof Error ? err.message : err);
  }
}
