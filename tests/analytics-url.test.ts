/**
 * Page views sent to Vercel Web Analytics (lib/analyticsUrl.ts) carry the page
 * path only: no query string, no fragment, no share-link id.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { analyticsUrl } from "../lib/analyticsUrl";

const SITE = "https://aiplayground.mohitpatel.org";

test("plain pages are unchanged", () => {
  assert.equal(analyticsUrl(`${SITE}/`), `${SITE}/`);
  assert.equal(analyticsUrl(`${SITE}/projects/pdf-chat`), `${SITE}/projects/pdf-chat`);
});

test("query strings and fragments are dropped", () => {
  assert.equal(analyticsUrl(`${SITE}/verify-email?token=abc123&email=a%40b.c`), `${SITE}/verify-email`);
  assert.equal(analyticsUrl(`${SITE}/login?next=%2Fprojects%2Fexpense-tracker`), `${SITE}/login`);
  assert.equal(analyticsUrl(`${SITE}/projects/expense-tracker#groups`), `${SITE}/projects/expense-tracker`);
});

test("a share link's id is replaced", () => {
  assert.equal(analyticsUrl(`${SITE}/share/k9Xq2LmZ`), `${SITE}/share/[shareId]`);
  assert.equal(analyticsUrl(`${SITE}/share/k9Xq2LmZ/extra?x=1`), `${SITE}/share/[shareId]/extra`);
  assert.equal(analyticsUrl(`${SITE}/shared-notes`), `${SITE}/shared-notes`);
});

test("something that is not a full URL still loses its query", () => {
  assert.equal(analyticsUrl("/verify-email?token=abc"), "/verify-email");
});
