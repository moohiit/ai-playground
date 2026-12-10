/**
 * One-time move off the retired expense category "Other" (Dec 2026).
 *
 * The owner's "Other" spending was household spending, so it becomes
 * "Home & Household"; everyone else's becomes "Miscellaneous", the new
 * catch-all. Covers expense rows, category budgets and expense recurring
 * rules. Income keeps its own "Other" and is never touched.
 *
 * Run only once the new categories are deployed (the live app must know
 * them). DRY RUN BY DEFAULT — prints counts and writes nothing.
 *   npx tsx --env-file=.env scripts/migrate-other-category.ts --owner-email=a@x.com[,b@y.com]
 *   ... --apply   to write. Idempotent: a second run finds nothing.
 */
import mongoose from "mongoose";

const APPLY = process.argv.includes("--apply");
const ownerArg = process.argv.find((a) => a.startsWith("--owner-email="));
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error("MONGODB_URI is not set (pass --env-file=.env)");
  process.exit(1);
}
if (!ownerArg) {
  console.error("Pass --owner-email=<the account whose Other means Home & Household>");
  process.exit(1);
}
const ownerEmails = ownerArg
  .slice("--owner-email=".length)
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const EXPENSE_DIRECTION = {
  $or: [{ direction: "expense" }, { direction: { $exists: false } }, { direction: null }],
};

async function run() {
  await mongoose.connect(MONGODB_URI!);
  const db = mongoose.connection.db!;

  const owners = await db
    .collection("users")
    .find({ email: { $in: ownerEmails } }, { projection: { _id: 1 } })
    .toArray();
  if (owners.length === 0) {
    console.error("No account found for the owner email(s) given; nothing done.");
    process.exit(1);
  }
  const ownerIds = owners.map((u) => u._id.toString());
  console.log(`Owner account(s) found: ${owners.length}`);

  const plan = [
    {
      name: "expenses",
      coll: "expenses",
      ownerField: "createdBy",
      field: "category",
      extra: EXPENSE_DIRECTION,
    },
    { name: "budgets", coll: "budgets", ownerField: "userId", field: "category", extra: {} },
    {
      name: "recurring rules",
      coll: "recurringrules",
      ownerField: "userId",
      field: "template.category",
      extra: { "template.direction": { $ne: "income" } },
    },
  ];

  for (const p of plan) {
    const base = { [p.field]: "Other", ...p.extra };
    const mine = { ...base, [p.ownerField]: { $in: ownerIds } };
    const others = { ...base, [p.ownerField]: { $nin: ownerIds } };
    const [m, o] = await Promise.all([
      db.collection(p.coll).countDocuments(mine),
      db.collection(p.coll).countDocuments(others),
    ]);
    console.log(
      `${p.name}: ${m} of yours → Home & Household, ${o} of other users → Miscellaneous`
    );
    if (APPLY) {
      await db.collection(p.coll).updateMany(mine, { $set: { [p.field]: "Home & Household" } });
      await db.collection(p.coll).updateMany(others, { $set: { [p.field]: "Miscellaneous" } });
    }
  }

  console.log(APPLY ? "\nApplied." : "\nDry run — nothing written. Re-run with --apply.");
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
