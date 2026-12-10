/**
 * List what the apps reported, newest first, grouped by message.
 *   npx tsx --env-file=.env scripts/client-errors.ts [--days=7] [--platform=android]
 * Read-only.
 */
import mongoose from "mongoose";

const days = Number(process.argv.find((a) => a.startsWith("--days="))?.slice(7) ?? 7);
const platform = process.argv.find((a) => a.startsWith("--platform="))?.slice(11);

async function run() {
  await mongoose.connect(process.env.MONGODB_URI!);
  const since = new Date(Date.now() - days * 86_400_000);
  const match: Record<string, unknown> = { createdAt: { $gte: since } };
  if (platform) match.platform = platform;
  const groups = await mongoose.connection
    .db!.collection("clienterrors")
    .aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: "$message",
          count: { $sum: 1 },
          fatal: { $max: "$fatal" },
          last: { $first: "$createdAt" },
          versions: { $addToSet: "$appVersion" },
          platforms: { $addToSet: "$platform" },
          screens: { $addToSet: "$screen" },
          users: { $addToSet: "$userId" },
          stack: { $first: "$stack" },
        },
      },
      { $sort: { last: -1 } },
      { $limit: 50 },
    ])
    .toArray();
  if (groups.length === 0) console.log(`No errors reported in the last ${days} day(s).`);
  for (const g of groups) {
    console.log(
      `\n${g.fatal ? "FATAL " : ""}×${g.count}  ${String(g._id).slice(0, 160)}\n` +
        `  last ${new Date(g.last).toISOString()} · ${g.platforms.join("/")} · v${g.versions.filter(Boolean).join(", v") || "?"} · ${g.users.filter(Boolean).length} user(s)\n` +
        `  screens: ${g.screens.filter(Boolean).slice(0, 5).join(", ") || "?"}` +
        (g.stack ? `\n  ${String(g.stack).split("\n").slice(0, 3).join("\n  ")}` : "")
    );
  }
  await mongoose.disconnect();
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
