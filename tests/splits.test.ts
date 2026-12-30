/**
 * How an expense is divided. The server (modules/expense-tracker/balance.ts)
 * and the Expo app (mobile/lib/splits.ts) each have a copy of the split
 * rules; these tests hold both to the same answers.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import * as web from "../modules/expense-tracker/balance";
import * as app from "../mobile/lib/splits";

type Mode = "equal" | "shares" | "exact" | "percent" | "items";

const people = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ memberId: `m${i}`, name: `Person ${i}` }));
const values = (ws: number[]) => ws.map((value, i) => ({ memberId: `m${i}`, value }));
const amounts = (parts: { amount: number }[]) => parts.map((p) => p.amount);
const cents = (n: number) => Math.round(n * 100);
const sumCents = (xs: number[]) => xs.reduce((s, x) => s + cents(x), 0);

// Both copies, so every rule below is checked on each.
const copies = [
  ["server", web.calculateSplits],
  ["app", app.calculateSplits],
] as const;

for (const [name, split] of copies) {
  test(`${name}: 0.02 among four leaves nobody negative`, () => {
    const parts = amounts(split(0.02, people(4), "equal"));
    assert.deepEqual(parts, [0, 0, 0.01, 0.01]);
  });

  test(`${name}: a 0% person pays nothing`, () => {
    for (const amount of [10.01, 0.01, 99.99, 1234.57]) {
      const parts = amounts(split(amount, people(3), "percent", values([50, 50, 0])));
      assert.equal(parts[2], 0, `0% share of ${amount}`);
      assert.equal(sumCents(parts), cents(amount));
    }
  });

  test(`${name}: an even three-way split is unchanged`, () => {
    assert.deepEqual(amounts(split(100, people(3), "equal")), [33.33, 33.33, 33.34]);
    assert.deepEqual(amounts(split(10, people(3), "equal")), [3.33, 3.33, 3.34]);
    assert.deepEqual(amounts(split(90, people(3), "equal")), [30, 30, 30]);
  });

  test(`${name}: shares and percent follow the weights`, () => {
    assert.deepEqual(amounts(split(400, people(3), "shares", values([2, 1, 1]))), [200, 100, 100]);
    assert.deepEqual(amounts(split(250, people(2), "percent", values([60, 40]))), [150, 100]);
  });

  test(`${name}: all weights zero falls back to equal`, () => {
    assert.deepEqual(amounts(split(9, people(3), "shares", values([0, 0, 0]))), [3, 3, 3]);
  });

  test(`${name}: exact and item values are used as given`, () => {
    for (const mode of ["exact", "items"] as Mode[]) {
      const parts = amounts(split(10, people(3), mode, values([5, 3.5, 1.5])));
      assert.deepEqual(parts, [5, 3.5, 1.5], mode);
    }
  });

  test(`${name}: nobody in the split gives an empty list`, () => {
    assert.deepEqual(split(10, [], "equal"), []);
  });

  test(`${name}: 5,000 random splits add up, stay within a cent, never go negative`, () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let run = 0; run < 5000; run++) {
      const n = 1 + Math.floor(rand() * 8);
      const amount = Math.floor(rand() * 2_000_000) / 100 + 0.01;
      const mode: Mode = (["equal", "shares", "percent"] as const)[run % 3];
      const ws = Array.from({ length: n }, () =>
        rand() < 0.25 ? 0 : mode === "shares" ? 1 + Math.floor(rand() * 4) : Math.floor(rand() * 100)
      );
      const parts = amounts(split(amount, people(n), mode, values(ws)));
      const total = ws.reduce((s, w) => s + w, 0);
      const weights = mode === "equal" || total === 0 ? ws.map(() => 1) : ws;
      const weightTotal = weights.reduce((s, w) => s + w, 0);
      const label = `${mode} ${amount} ${JSON.stringify(ws)} → ${JSON.stringify(parts)}`;

      assert.equal(sumCents(parts), cents(amount), `sum: ${label}`);
      parts.forEach((p, i) => {
        assert.ok(p >= 0, `negative: ${label}`);
        if (weights[i] === 0) assert.equal(p, 0, `zero weight paid: ${label}`);
        const exact = (weights[i] / weightTotal) * cents(amount);
        assert.ok(Math.abs(cents(p) - exact) < 1 + 1e-6, `off by a cent or more: ${label}`);
        assert.equal(cents(p) / 100, p, `not whole cents: ${label}`);
      });
    }
  });
}

test("server and app copies agree", () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let run = 0; run < 2000; run++) {
    const n = 1 + Math.floor(rand() * 6);
    const amount = Math.floor(rand() * 500_000) / 100 + 0.01;
    const ws = Array.from({ length: n }, () => Math.floor(rand() * 5));
    for (const mode of ["equal", "shares", "percent"] as Mode[]) {
      assert.deepEqual(
        app.calculateSplits(amount, people(n), mode, values(ws)),
        web.calculateSplits(amount, people(n), mode, values(ws)),
        `${mode} ${amount} ${JSON.stringify(ws)}`
      );
    }

    // A receipt: a few lines, each given to some of the people or nobody.
    const items = Array.from({ length: 1 + Math.floor(rand() * 5) }, () => ({
      price: Math.floor(rand() * 50_000) / 100,
      quantity: 1 + Math.floor(rand() * 3),
      assignedTo: people(n)
        .filter(() => rand() < 0.4)
        .map((p) => p.memberId),
    }));
    const charges = rand() < 0.5 ? [{ label: "Tax", amount: Math.floor(rand() * 5000) / 100 }] : [];
    const billAmount = web.itemsTotal(items) + web.chargesTotal(charges);
    assert.deepEqual(
      app.splitValuesFromItems(billAmount, items, people(n)),
      web.splitValuesFromItems(billAmount, items, people(n))
    );
    assert.deepEqual(
      app.itemSplitBreakdown(billAmount, items, people(n)),
      web.itemSplitBreakdown(billAmount, items, people(n))
    );
    assert.equal(
      app.itemChargesProblem(amount, items, charges),
      web.itemChargesProblem(amount, items, charges)
    );
  }
});
