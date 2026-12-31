/**
 * The weekly check-in push follows each user's own time zone. The cron runs
 * once a day at 01:00 UTC (vercel.json); these tests replay a week of those
 * runs and check who is due on which one (modules/expense-tracker/checkin).
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_TIME_ZONE,
  isTimeZone,
  lastFullWeekStart,
  localDate,
  mondayFor,
  mondaySomewhere,
  timeZoneToStore,
} from "../modules/expense-tracker/checkin/core";

// 2026-12-28 is a Monday.
const run = (day: string) => new Date(`${day}T01:00:00Z`);
const SUN = run("2026-12-27");
const MON = run("2026-12-28");
const TUE = run("2026-12-29");
const WED = run("2026-12-30");
const WEEK = ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"].map(run);

test("the cron finds a Monday only on its Monday and Tuesday runs", () => {
  assert.equal(mondaySomewhere(SUN), null);
  assert.equal(mondaySomewhere(MON), "2026-12-28");
  assert.equal(mondaySomewhere(TUE), "2026-12-28");
  assert.equal(mondaySomewhere(WED), null);
});

test("Monday somewhere, at any hour", () => {
  // Sunday noon UTC is already Monday 02:00 on Kiritimati (UTC+14).
  assert.equal(mondaySomewhere(new Date("2026-12-27T12:00:00Z")), "2026-12-28");
  // Tuesday 11:00 UTC is still Monday 23:00 at UTC-12.
  assert.equal(mondaySomewhere(new Date("2026-12-29T11:00:00Z")), "2026-12-28");
  assert.equal(mondaySomewhere(new Date("2026-12-29T12:00:00Z")), null);
});

test("India, London and Auckland are due on the Monday run", () => {
  for (const tz of ["Asia/Kolkata", "Europe/London", "Pacific/Auckland", "Asia/Singapore"]) {
    assert.equal(mondayFor(MON, tz), "2026-12-28", tz);
    assert.equal(mondayFor(TUE, tz), null, tz);
  }
});

test("the Americas and Hawaii are due on the Tuesday run, their Monday", () => {
  for (const tz of ["America/New_York", "America/Los_Angeles", "America/Sao_Paulo", "Pacific/Honolulu"]) {
    assert.equal(mondayFor(MON, tz), null, `${tz} is still on Sunday`);
    assert.equal(mondayFor(TUE, tz), "2026-12-28", tz);
  }
});

test("every time zone gets exactly one Monday run a week, about the same week", () => {
  const zones = Intl.supportedValuesOf("timeZone");
  assert.ok(zones.length > 300);
  for (const tz of zones) {
    const due = WEEK.map((now) => mondayFor(now, tz)).filter((d) => d !== null);
    assert.equal(due.length, 1, tz);
    assert.equal(lastFullWeekStart(due[0]!), "2026-12-21", tz);
  }
});

test("no stored zone, or a bad one, means India", () => {
  for (const tz of [null, undefined, "", "Mars/Olympus_Mons"]) {
    assert.equal(mondayFor(MON, tz), "2026-12-28");
    assert.equal(mondayFor(TUE, tz), null);
  }
  assert.equal(DEFAULT_TIME_ZONE, "Asia/Kolkata");
});

test("localDate is the wall-clock date in the zone", () => {
  const t = new Date("2026-12-27T19:00:00Z");
  assert.equal(localDate(t, "Asia/Kolkata"), "2026-12-28"); // 00:30
  assert.equal(localDate(t, "Europe/London"), "2026-12-27");
  assert.equal(localDate(t, "America/New_York"), "2026-12-27");
  assert.equal(localDate(t, "Pacific/Kiritimati"), "2026-12-28");
});

test("isTimeZone accepts IANA names only", () => {
  assert.equal(isTimeZone("Asia/Kolkata"), true);
  assert.equal(isTimeZone("America/Argentina/Buenos_Aires"), true);
  assert.equal(isTimeZone("UTC"), true);
  for (const bad of ["", "Not/AZone", 42, null, undefined, {}, "A".repeat(65)]) {
    assert.equal(isTimeZone(bad), false, String(bad));
  }
});

test("the zone the device reports is stored when it is new", () => {
  assert.equal(timeZoneToStore(null, "Europe/London"), "Europe/London");
  assert.equal(timeZoneToStore("Asia/Kolkata", "America/New_York"), "America/New_York");
  // Same as stored: no write.
  assert.equal(timeZoneToStore("Europe/London", "Europe/London"), null);
  // Nothing usable (an older app sends none): keep what is there.
  assert.equal(timeZoneToStore("Asia/Kolkata", undefined), null);
  assert.equal(timeZoneToStore(null, ""), null);
  assert.equal(timeZoneToStore(null, "Not/AZone"), null);
  assert.equal(timeZoneToStore(null, 330), null);
});
