/**
 * One-time repair: put every group row's amountBase into its GROUP's currency.
 *
 * Why: group rows used to freeze amountBase in each row creator's own base
 * currency, and balances added those figures together. In a group whose
 * members have different base currencies (or where someone switched theirs,
 * which also rewrote their group rows), balances mixed units. Since the
 * group-currency change, new and edited rows are kept in the group's currency;
 * this fixes the rows written before it.
 *
 * What it does, per group:
 *   1. The group's currency: `groups.currency` if set, else its creator's
 *      base currency (the same rule the app uses), which it then stores.
 *   2. Every unsettled-or-settled group row whose stored figure is not in that
 *      currency gets amountBase = amount converted from the row's entry
 *      currency. A row entered in the group's own currency simply gets
 *      amountBase = amount; only rows entered in a third currency use today's
 *      rate (the original day's rate is not recorded).
 *
 * DRY RUN BY DEFAULT — prints what would change and writes nothing.
 *   npx tsx --env-file=.env scripts/repair-group-currency.ts           # preview
 *   npx tsx --env-file=.env scripts/repair-group-currency.ts --apply   # write
 * Idempotent: a second --apply finds nothing to change.
 */
import mongoose, { type Types } from "mongoose";
import { convert } from "@/modules/expense-tracker/rates";

const APPLY = process.argv.includes("--apply");
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error("MONGODB_URI is not set (pass --env-file=.env)");
  process.exit(1);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

async function run() {
  await mongoose.connect(MONGODB_URI!);
  const db = mongoose.connection.db!;
  const prefs = await db
    .collection("userprefs")
    .find({}, { projection: { userId: 1, baseCurrency: 1 } })
    .toArray();
  const baseOf = new Map(prefs.map((p) => [String(p.userId), String(p.baseCurrency ?? "INR")]));

  const groups = await db
    .collection("groups")
    .find({}, { projection: { name: 1, createdBy: 1, currency: 1 } })
    .toArray();

  let groupsSet = 0;
  let rowsFixed = 0;
  for (const g of groups) {
    const cur = (g.currency as string | null) || baseOf.get(String(g.createdBy)) || "INR";
    if (!g.currency) {
      groupsSet++;
      if (APPLY) {
        await db.collection("groups").updateOne(
          { _id: g._id, $or: [{ currency: null }, { currency: { $exists: false } }] },
          { $set: { currency: cur } }
        );
      }
    }

    const rows = await db
      .collection("expenses")
      .find(
        { groupId: g._id, type: "group" },
        { projection: { amount: 1, currency: 1, amountBase: 1, description: 1 } }
      )
      .toArray();

    const changes: { _id: Types.ObjectId; from: number | null; to: number; what: string }[] = [];
    for (const r of rows) {
      const entry = (r.currency as string | null) || cur;
      const want =
        entry === cur
          ? round2(r.amount)
          : round2(await convert(r.amount, entry, cur).catch(() => r.amount));
      const have = typeof r.amountBase === "number" ? r.amountBase : null;
      if (have === null || Math.abs(have - want) > 0.01) {
        changes.push({ _id: r._id as Types.ObjectId, from: have, to: want, what: `${r.description} (${r.amount} ${entry})` });
      }
    }
    if (changes.length === 0) continue;

    rowsFixed += changes.length;
    console.log(`\n${g.name} — kept in ${cur}: ${changes.length} row(s)`);
    for (const c of changes.slice(0, 10)) {
      console.log(`  ${c.what}: amountBase ${c.from ?? "—"} -> ${c.to}`);
    }
    if (changes.length > 10) console.log(`  … and ${changes.length - 10} more`);

    if (APPLY) {
      await db.collection("expenses").bulkWrite(
        changes.map((c) => ({
          updateOne: { filter: { _id: c._id }, update: { $set: { amountBase: c.to } } },
        }))
      );
    }
  }

  console.log(
    `\n${APPLY ? "Applied" : "Dry run"}: ${groupsSet} group(s) ${APPLY ? "given" : "would get"} a currency, ` +
      `${rowsFixed} row(s) ${APPLY ? "repaired" : "would be repaired"}.` +
      (APPLY ? "" : " Re-run with --apply to write.")
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
