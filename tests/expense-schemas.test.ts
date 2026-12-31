/**
 * The expense request schemas (modules/expense-tracker/schemas.ts), which both
 * the web app and the Play Store app send. Mainly: an edit (PATCH) must not
 * fill in defaults, or editing an income's description would turn it into an
 * expense and a custom split would reset to equal.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { createExpenseSchema, updateExpenseSchema } from "../modules/expense-tracker/schemas";

const base = {
  type: "personal",
  paidBy: { id: "u1", name: "Me" },
  amount: 120,
  description: "Lunch",
  category: "Food & Groceries",
  date: "2026-12-30",
};

test("an edit carries only the fields it was sent", () => {
  assert.deepEqual(updateExpenseSchema.parse({ description: "Dinner" }), { description: "Dinner" });
  assert.deepEqual(updateExpenseSchema.parse({}), {});
});

test("a new expense still gets its defaults", () => {
  const out = createExpenseSchema.parse(base);
  assert.equal(out.direction, "expense");
  assert.equal(out.splitMode, "equal");
});

test("unknown fields are refused on create and edit", () => {
  assert.equal(createExpenseSchema.safeParse({ ...base, extra: 1 }).success, false);
  assert.equal(updateExpenseSchema.safeParse({ extra: 1 }).success, false);
});

test("split values are checked", () => {
  const group = {
    ...base,
    type: "group",
    groupId: "g1",
    splitAmong: [
      { memberId: "u1", name: "Me" },
      { memberId: "u2", name: "You" },
    ],
  };
  const percent = (a: number, b: number) =>
    createExpenseSchema.safeParse({
      ...group,
      splitMode: "percent",
      splitValues: [
        { memberId: "u1", value: a },
        { memberId: "u2", value: b },
      ],
    });
  assert.equal(percent(50, 50).success, true);
  const bad = percent(50, 40);
  assert.equal(bad.success, false);
  assert.match(bad.error!.issues[0].message, /add up to 100/);

  const missing = createExpenseSchema.safeParse({ ...group, splitMode: "shares" });
  assert.equal(missing.success, false);
  assert.match(missing.error!.issues[0].message, /needs a value for each member/);
});

test("an income needs an income category", () => {
  const r = createExpenseSchema.safeParse({ ...base, direction: "income" });
  assert.equal(r.success, false);
  assert.equal(r.error!.issues[0].message, "Choose an income category");
});

test("malformed input is a validation error, never a crash", () => {
  for (const splitValues of ["abc", 5, [{ memberId: 1, value: "x" }], null, {}]) {
    for (const schema of [createExpenseSchema, updateExpenseSchema]) {
      const r = schema.safeParse({ ...base, splitMode: "exact", splitValues });
      assert.equal(r.success, false, JSON.stringify(splitValues));
    }
  }
});
