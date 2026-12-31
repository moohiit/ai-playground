# Expense Tracker — Architecture & Roadmap (living doc)

> **Purpose.** Single source of truth for the expense-tracker evolution: the phased plan,
> design decisions, schema migrations, and a running changelog. Update this file in the
> **same PR/commit** as the code it describes. If the code and this doc disagree, the doc is a bug.
>
> **How to use this file**
> - Pick the next unchecked item in the lowest-numbered unfinished phase.
> - Before coding, skim **§2 Conventions** and the **Decision Log** so you don't re-litigate settled choices.
> - When you ship something, tick its checkbox, add a dated line to **§7 Changelog**, and record any
>   non-obvious choice in **§6 Decision Log**.
> - Status legend: `[ ]` not started · `[~]` in progress · `[x]` done · `[!]` blocked (see note).

---

## 1. Current state (baseline — what exists today)

Web (`app/projects/expense-tracker/`) + mobile (`mobile/app/`) on a shared service layer
(`modules/expense-tracker/`), MongoDB via Mongoose, JWT auth, Gemini Vision for receipt OCR.

**Shipped features**
- Personal + group expenses (CRUD), category tagging, date.
- Group member management (by registered email), equal/share/custom splits, running balances,
  minimal-transaction settlement (`balance.ts`), settlement history.
- Receipt scanning → Gemini structured output → prefilled expense.
- Reports: by category / month / day-of-week / group; hero stats; Recharts (web); PDF export.
- Pagination, category + date + type + settled filters.

**Core models today** (`models.ts`)
- `Group { name, description, createdBy, members[{userId,name,email,isActive}] }`
- `Expense { type:"personal"|"group", groupId?, createdBy, paidBy{id,name}, amount, description,
  category, date, splitAmong[], splits[], items[], receiptUrl, rawExtraction, settledAt, settlementId }`

**Known gaps the roadmap closes** (from README "Known limitations" + product review)
- Expense-only (no income / net worth / savings rate).
- Single implied currency (`amount` is a bare number).
- No "source of money" (cash/bank/card accounts).
- No budgets, no recurring/subscriptions, no free-text search.
- No AI beyond receipt OCR.

---

## 2. Conventions (read before adding code)

- **Service-first.** All business logic lives in `modules/expense-tracker/*.ts`. API routes
  (`app/api/projects/expense-tracker/**`) only: auth → validate (Zod) → call service → `handleRouteError`.
- **Validation.** Every input gets a Zod schema in `schemas.ts`. Reuse `CATEGORIES`, `isoDate` helpers.
- **Pure math stays pure.** Balance/budget/forecast math goes in dedicated pure modules
  (like `balance.ts`) — no DB calls, fully unit-testable.
- **Mongoose model pattern.** `(mongoose.models.X as Model<XDoc>) || mongoose.model(...)` to survive HMR.
- **Money is integer-safe at the edges.** Store amounts as `Number` (existing), but all rounding/splits
  go through the existing distribute-remainder logic — never `toFixed` in two places.
- **Web + mobile parity.** Each user-facing feature ships a web tab/modal **and** a mobile screen.
  Shared types live in `schemas.ts`; mobile re-declares only what it can't import.
- **Auth on every route.** `requireAuth`; group routes verify membership before read/mutate.
- **Migrations are additive + lazy.** New fields are optional with defaults; backfill via a script in
  `scripts/` and/or read-time defaulting. Never a destructive in-place rewrite without a backup step.

---

## 3. Phased roadmap

Dependency order matters: **money primitives** (Phase 1) unlock everything else; **planning/automation**
(Phase 2) depend on them; **AI** (Phase 3) reads all of the above; **engagement** (Phase 4) is polish.

### Phase 0 — Quick wins (no schema migration, ship first)
- [x] **Free-text search** — `q` param on `expenseFilterSchema` + `reportFilterSchema`; case-insensitive
      **regex** (not a `$text` index) over `description`/`items.name`/`category` so partial words match;
      debounced search box wired into web Dashboard + mobile Expenses, summary total stays consistent.
- [x] **CSV export** — exports the **filtered expense rows** (not just summary): shared `buildExpenseQuery`
      drives both list & export; `exportExpensesCsv` (pure `expensesToCsv`, formula-injection-safe, 5000-row cap);
      `GET /expenses/export` streams `text/csv` w/ BOM. Web = blob download; mobile = `expo-file-system` write +
      `expo-sharing` (added `expo-file-system` native dep → **needs a production rebuild**).
- [x] **Settings scaffold** — `UserPrefs` model (`userId` unique, `baseCurrency`/`locale`/`weekStart`),
      `getPrefs`/`updatePrefs` service, `GET|PATCH /api/projects/expense-tracker/prefs`. `baseCurrency`
      defaults to `INR` for continuity; Phase 1B swaps the implicit default for explicit onboarding (D-3).
      *No UI yet — container only, as planned.*

### Phase 1 — Money primitives (foundational; do before 2–4)
> **Scope (D-6): personal-only for v1.** Income, currency, accounts apply to personal transactions; group
> flows keep their existing split/settle model untouched.

**1A. Income tracking** — ✅ shipped 2026-06-05
- [x] Added `direction: "expense" | "income"` to `Expense` (default `"expense"`, indexed). Pre-1A rows lack
      the field and are treated as expense at read time + via query `$or` — **no migration run** (D-2 kept the
      collection name). Income is personal-only (D-6); `INCOME_CATEGORIES` is a separate set so spending
      breakdowns don't fragment.
- [x] `getSummary` excludes income from spending totals/breakdowns and returns `incomeAmount`, `incomeCount`,
      `netAmount` (income − spend). List + CSV export gained a `direction` filter (expense/income/all);
      CSV has a `Direction` column.
- [x] UI: income/expense toggle on web `AddExpenseModal` + mobile `add-expense` (income hides group/split/scan,
      switches to income categories). Dashboard + mobile Expenses got a **Flow** filter, an adaptive headline,
      a **Net flow** card, and emerald income-row styling.
- [x] Verified: 31/31 smoke checks (direction filters, summary math 1850 spend / 50000 income / 48150 net,
      income-category + personal-only validation, CSV direction column). Web + mobile typecheck clean.

**1B. Multi-currency** — ✅ shipped 2026-06-06
- [x] Added `currency` + `amountBase` to `Expense` (amountBase frozen at write). `rates.ts` wraps Frankfurter
      (keyless daily ECB rates) with a 12h in-process cache; `currencies.ts` holds the client-safe code/symbol
      list. Same-currency entries skip the FX call entirely.
- [x] `getSummary` aggregates spending/income/net/breakdowns on `amountBase` (pre-1B rows fall back to
      `amount`); group split shares are scaled by the base/entry ratio. Changing base currency re-converts
      every owned row server-side (`recomputeAmountBase`) so history isn't shown with a mismatched symbol.
- [x] UI: currency picker on web `AddExpenseModal` + mobile `add-expense`; **Base** currency switcher on web
      Dashboard + mobile Expenses; rows show the original `currency` amount when it differs from base; web
      Dashboard + Reports formatted via `formatMoney(base)`. CSV gained `Currency` + `Amount (base)` columns.
- [x] Verified: 38/38 smoke checks incl. live USD→INR conversion, base==amount short-circuit, unsupported
      currency → 400, summary on base amounts. Web + mobile typecheck clean.
- [ ] **Deferred (1B.2):** group expenses still settle in a single (entry) currency — cross-currency group
      splitting + group default currency, and PDF/mobile-dashboard symbol theming, are a follow-up.

**1C. Accounts / Wallets** — ✅ shipped 2026-06-06
- [x] `Account` model `{ userId, name, kind, currency, openingBalance, archived }` + `Transfer` model (own
      collection, never in expense/income reports). Optional `accountId` on personal expenses (D-6).
- [x] Balances computed in **base currency**: `openingBalance + Σincome − Σexpense + transfers-in − transfers-out`
      (via `amountBase`, aggregation). Deleting an account unlinks its txns (keeps them) + removes its transfers.
- [x] **Transfers** between accounts (separate model; affects balances, not spending). Same-account rejected.
- [x] API: `GET|POST /accounts`, `PATCH|DELETE /accounts/:id`, `GET|POST /transfers`. Account-selector on add
      forms (web + mobile, personal only). New **Accounts** tab (web) + tab (mobile): net worth, balances,
      add account, transfer.
- [x] Verified: 55/55 smoke checks (opening balance, expense −, income +, transfer both sides, same-account
      400, delete-unlinks). Web + mobile typecheck clean.
- [ ] **Deferred (1C.2):** per-account foreign currency (accounts assume base currency); reconcile view; edit/archive UI.

### Phase 2 — Planning & automation (depends on Phase 1)
> **Scope (D-6): personal-only for v1** — budgets & recurring rules are per-user, not per-group.

**2A. Budgets** — ✅ shipped 2026-06-06
- [x] `Budget` model `{ userId, scope:"overall"|"category", category?, amount, period:"monthly", rollover }`,
      unique per `(user, scope, category)`. Amounts in base currency. Personal-only (D-6).
- [x] Pure `budget.ts` (`evaluateBudget` → spent/remaining/pct/status; warn@80%, over@100%). `getBudgets(month)`
      aggregates personal expense spending by category for the month (base via `amountBase`) → progress per budget.
- [x] Alerts surfaced as status colors (ok/warn/over) on progress bars. (Push notifications → Phase 4.)
- [x] UI: **Budgets tab** (web) + **Budgets** screen/tab (mobile): month switcher, overall + per-category
      progress bars, add/delete. API: `GET|POST /budgets`, `PATCH|DELETE /budgets/:id`.
- [x] Verified: 66/66 smoke checks (spent/remaining, warn@850/1000, over@1150, dup→400, missing-category→400,
      month scoping, raise-to-ok, overall). Web + mobile typecheck clean.
- [ ] **Deferred (2A.2):** rollover logic (field stored, not applied), projected/forecast spend, budget vs group
      share. **Note:** mobile bottom-tab bar now has 7 tabs — needs a "More"/overflow consolidation (tracked below).

**2B. Recurring expenses & subscriptions** — ✅ shipped 2026-06-06
- [x] `RecurringRule` model `{ userId, template:{amount,currency,category,description,direction,accountId},
      cadence:"weekly"|"monthly"|"yearly", nextRunAt, lastRunAt, autoPost, active, endDate }`. `recurringId`
      added to `Expense`. Personal-only (D-6).
- [x] Pure `recurring.ts` (`advance`, `dueOccurrences`, `isDue`). `runDueRecurring(now, {userId?})` materializes
      due **autoPost** occurrences (catch-up for missed periods, capped); reused two ways (D-4): a **daily
      Vercel Cron** (`/api/cron/recurring`, `vercel.json`, CRON_SECRET-guarded) for all users, AND
      **lazy-on-open** (GET `/recurring` runs it for the current user). Non-auto rules wait for `postRecurring`.
- [x] Alerts: a rule is flagged `due`; the UI shows "Post now" for due non-auto rules.
- [x] UI: **Recurring tab** (web) + **Recurring** screen (mobile, under More): list with due/auto/paused badges,
      add rule, Post now, pause/resume, delete. API: `GET|POST /recurring`, `PATCH|DELETE /recurring/:id`,
      `POST /recurring/:id/post`.
- [x] Verified: 76/76 smoke checks (manual post creates+advances, autoPost catch-up ≥2, due flags, pause,
      category-vs-direction validation, delete). Web + mobile typecheck clean.
- [ ] **Action needed for prod:** set `CRON_SECRET` in Vercel env so the cron route is authenticated (Vercel
      Cron auto-sends it). Without it the route still runs but is unauthenticated. **Deferred (2B.2):** skip-one,
      upcoming-bills calendar, edit full template.

### Phase 3 — Intelligence (AI differentiators; reuses existing Gemini wiring)
> **v1 order (D-5):** ship NL entry + forecast first; Spending Coach chat is deferred to a later iteration.
- [x] **NL expense entry** *(v1, shipped 2026-06-06)* — free text → structured personal draft via Gemini
      structured output (`completeJSON` + `geminiNlSchema`, lite model). `parseNaturalExpense` normalizes
      against our enums; `POST /parse` returns a draft (not saved). UI: "✨ AI quick add" bar on web Dashboard
      + mobile Dashboard → opens the add form **prefilled** (new `prefill` prop / `prefill` route param).
      Personal-only; split phrases ignored in v1.
- [x] **Month-end forecast** *(v1, shipped 2026-06-06)* — pure `forecast.ts` (`projectMonthEnd`, run-rate);
      `getForecast` adds upcoming recurring + overall-budget comparison. `GET /forecast`. UI: forecast card on
      both dashboards (projected total, "X over budget").
- [x] Verified: 83/83 smoke checks incl. **live Gemini** NL parse ("250 coffee"→₹250 expense; "salary 50000"
      →income) + forecast projection. Web + mobile typecheck clean.
- [x] **Spending Coach chat** *(shipped 2026-06-08)* — `POST /coach`: `buildCoachContext` assembles a compact
      financial summary (reusing getSummary/budgets/forecast/insights/accounts — never raw rows); `coachReply`
      answers via Gemini `complete` grounded in it. UI: **Coach** tab (web) + screen (mobile, under More) — chat
      bubbles, suggested starters. Verified: 90/90 smoke (live reply, empty-messages→400) + manual probe
      confirmed grounded numbers (no hallucination). **Phase 3 complete.**
- [x] **Subscription detective** *(shipped 2026-06-08)* — pure `insights.ts:detectSubscriptions` finds periodic
      same-description charges (≥3, regular gaps) NOT already tracked, with a price-change flag; one-tap
      "Track as recurring" creates a `RecurringRule`.
- [x] **Anomaly alerts** *(shipped 2026-06-08)* — `detectAnomalies` flags per-category outliers (≥3× the
      category median, recent 90d). Both surfaced in a **💡 Insights** section on web + mobile dashboards via
      `getInsights` + `GET /insights`. Verified: 87/87 smoke (monthly-sub detection, anomaly ratio). Typecheck clean.
      *Deferred (3B.2): "unused subscription" + duplicate-service detection.*

### Phase 4 — Engagement & advanced
- [x] **Savings Goals** *(shipped 2026-06-08)* — `Goal { name, target, savedAmount, deadline?, linkedAccountId? }`,
      pure `goal.ts:goalProgress` (pct / remaining / monthly-needed by deadline). Manual goals top up via
      `POST /goals/:id/contribute` (negative withdraws); account-linked goals track the account's live balance.
      API `GET|POST /goals`, `PATCH|DELETE /goals/:id`. UI: **Goals** tab (web) + screen (mobile, under More) —
      progress bars, add, contribute, delete. Web nav made horizontally scrollable (9 tabs). Verified: 100/100
      smoke (progress math, monthly-needed, contribute/withdraw, account-linked, linked-guard, update, delete).
      *Deferred (4A.2): "what-if" trim plan suggestions.*
- [x] **Shareable bill-split** *(shipped 2026-06-08)* — `Group.shareId` (random token); owner toggles via
      `POST|DELETE /groups/:id/share`; **public** `GET /share/:shareId` (no auth) returns a read-only "who owes
      whom" (names + balances + settlement plan; no emails/ids). Public page at
      `/projects/expense-tracker/share/:shareId`. Web: Share button + copy-link panel in group detail; mobile:
      Share button → native share sheet. Verified: 8/8 share smoke (enable, public no-auth view, settlement,
      no-email-leak, bogus→404, disable revokes→404). *Deferred (4B.2): QR image, public "mark settled".*
- [x] **Receipt → warranty/return tracker** — `Warranty` model (`label`, `purchaseDate`, `returnByDate?`, `warrantyExpiresAt?`, `notes`, `expenseId?`). `warranty.ts` computes countdown + status (missed-return / return-soon / warranty-soon / warranty-expired) server-side. `POST /warranty/from-expense` bulk-imports all `items[]` from a scanned expense in one click. Web: "Warranties" tab (list with color-coded badges, add form, receipt import panel). Mobile: `/warranty` screen under More (same list, add modal, import modal). TypeScript clean.
- [x] **Push notifications** — budget breaches (warn@80% + over@100%), bills due (non-autoPost recurring rules), and anomaly detection (3× category median). Server: `UserPrefs.expoPushToken` field, `modules/expense-tracker/push.ts` (pure Expo Push API sender), `POST|DELETE /api/push/register`. Hooks: expense POST triggers budget + anomaly checks; daily cron sends bill-due pushes for due manual rules. Mobile: `lib/push.ts` (permission request, `getExpoPushTokenAsync`, Android channel), `_layout.tsx` `PushSetup` component registers on first authenticated render.
- [x] **SVG charts on mobile** — replaced View-based bars with real SVG charts via `react-native-svg` (already bundled). `SvgCharts.tsx` adds `BarChart` (gradient fill, value labels, baseline) and `LineChart` (area + line + dots). Day-of-week now renders as a proper vertical bar chart; monthly trend shows a line chart trend curve above the detail rows. `ReportBody` gained a `baseCurrency` prop (uses `formatMoney`); Reports tab fetches prefs to pass the user's base currency. Web parity achieved with no new dependencies.

---

## 4. Target data model (end-state sketch)

> Additive to today's schema. `?` = optional/defaulted for backward compatibility.

```
UserPrefs   { userId, baseCurrency (required), locale, weekStart, ... }   # Phase 0/1  (D-3: no default)
Account     { userId, name, kind, currency, openingBalance, archived }    # Phase 1C
Expense  →  Transaction (same collection)                                 # Phase 1A
  { ...existing,
    direction?: "expense"|"income",        # 1A  (default "expense")
    currency?: string, amountBase?: number, # 1B
    accountId?: ObjectId,                    # 1C
    recurringId?: ObjectId,                  # 2B
    transferId?: ObjectId }                  # 1C transfers
Budget        { userId, scope, category?, period, amount, currency, rollover?, startDate }  # 2A
RecurringRule { userId, template, cadence, nextRunAt, lastRunAt, autoPost, recurringId }    # 2B
Goal          { userId, name, target, deadline?, linkedAccountId? }                          # 4
```

**Indexing notes:** text index on `description`+`items.name` (Phase 0); `{userId, accountId}` and
`{userId, direction, date}` for account/net aggregations; `{userId, nextRunAt}` on RecurringRule.

---

## 5. Per-feature delivery checklist (apply to every roadmap item)

A feature is **done** only when all of these are true:
- [ ] Mongoose model/field added (additive, defaulted) + index if queried.
- [ ] Zod schema in `schemas.ts`.
- [ ] Service function(s) in `modules/expense-tracker/` (pure math split out where applicable).
- [ ] API route(s) under `app/api/projects/expense-tracker/**`, auth-gated, `handleRouteError`.
- [ ] Web UI (tab/modal/section).
- [ ] Mobile UI (screen).
- [ ] Backfill/migration script in `scripts/` if existing data needs it.
- [ ] README "What it does" / "Endpoints" / "Data model" updated.
- [ ] Changelog line added in §7 + Decision Log entry if a non-obvious choice was made.

---

## 6. Decision Log (memory — append-only; don't rewrite history)

| ID | Date | Decision | Rationale | Status |
|----|------|----------|-----------|--------|
| D-1 | 2026-06-05 | Build features in dependency order: money primitives → planning → AI → engagement. | Budgets/recurring/AI all read currency, accounts, and income; building them first avoids rework. | Active |
| D-2 | 2026-06-05 | Keep the `Expense` **collection** name; add `direction` instead of a new `Income` collection. | Avoids a data migration + duplicate query paths; "Transaction" is a UI/doc rename only. | Realized (1A) |
| D-3 | 2026-06-05 | FX rates: **Frankfurter** (keyless, daily ECB rates) as provider; **multi-region day one** — `UserPrefs.baseCurrency` is required (no INR default), convert between any pair. Cache rates once daily; store `amount`+`currency`+`amountBase`. | Free + no API key to leak; multi-region keeps the app usable for any audience; storing all three keeps history auditable when rates move. | Active |
| D-4 | 2026-06-05 | Recurring generation: **Vercel Cron (daily)** via a thin route that calls a **pure `now`-parameterized generator** in the service layer. | Cron is free on Vercel Hobby (100 jobs, once/day, ±59min) — adequate for bills. Pure generator stays unit-testable and lets lazy-on-open reuse the same logic as a fallback. | Active |
| D-5 | 2026-06-05 | **AI v1 = NL entry + month-end forecast first; Spending Coach chat deferred** to a later iteration. | Cheaper + lower-risk: NL entry mirrors the existing receipt-scan structured-output pattern, forecast is pure math. Chat needs careful context-building & cost control — ship the wins first. | Active |
| D-6 | 2026-06-05 | **Budgets, accounts/wallets, and income are personal-only for v1** (not applied to groups). | Keeps Phase 1–2 scope tight; group flows already have their own split/settle model. Group budgets/accounts can be a later phase if demanded. | Active |
| D-7 | 2026-12-09 | **Expense pushes go only to the people an expense concerns** — its payer and every member with a share (before and after, for edits); a payment only to its two parties. Settle-up, reopen, member changes, the digest and nudges stay group-wide. | A member outside a split has no money on it; pushing them anyway trains people to mute the group, which then silences the pushes that do matter. Mute stays the volume control for everything else. | Active |
| D-8 | 2026-12-09 | **Each group has one currency** (`Group.currency`, fixed at creation from the creator's base; older groups get it on first use). Group rows freeze amountBase in it; a user's base-currency switch rewrites personal rows only; anything wider than one group converts group figures to the viewer's base. | Group rows were frozen in each creator's own base and then added together, so mixed-base groups had nonsense balances and one member's settings change rewrote shared history. One unit per group makes balances, plans and payments mean something. | Active |
| D-9 | 2026-12-09 | **Recurring rules extend to groups** (amends D-6 for recurring only): a group rule stores the group, payer, split members, mode and values, posts into the group and notifies the people involved. Created from "Repeat" on the add form; the rule belongs to its creator. It pauses itself when the group is gone, its owner has left, or nobody in the split remains; exact values that no longer add up fall back to equal. | Rent, wifi and subscriptions shared by flatmates are the most common recurring cost, and re-entering them monthly is what the app is supposed to save people from. | Active |
| D-10 | 2026-12-25 | **The coach reads real data through a fixed query language, and never writes.** A planner call picks lookups (`coach/dsl.ts`); the server runs them scoped to the caller (`coach/execute.ts`) and builds the cards from the results. Anything the coach "does" is a proposed request the client sends only after the user taps Confirm. | The model never sees raw rows it wasn't asked about, can't invent figures on a card, and can't change data by itself. | Active |
| D-11 | 2026-12-25 | **Design for Gemini's free tier, which counts requests per model per day** (AI Studio, 2026-12-25: 500 on Gemini 3.5 Flash Lite, 20 each on 2.5 Flash-Lite and 2.5 Flash). Splitzy's AI calls use 3.5 Flash Lite first and fall back to the 2.5 models (`aiModels.ts`); 3.x models get no `thinkingBudget` (they reject it). The weekly check-in writes at most 60 with the model per cron run and the rest from computed text; system-written entries (`SYSTEM_AI_ACTIONS`) never count against a user's monthly allowance. Test against a mock (`GEMINI_API_BASE`), not the live API. The free tier lets Google use submitted content to improve its products, which the privacy policy states; a paid key would change that. | One user action must not use up the day's allowance, and a morning cron must not leave the interactive features dead until the reset. | Active |

| D-12 | 2026-12-31 | **Splitzy's AI stays on Gemini only, and the weekly check-in follows the user's own time zone.** lib/llm can fall back to a second, OpenAI-compatible provider for the other playground tools, but Splitzy's calls pass `geminiOnly` (`SPLITZY_GEMINI_ONLY` in `aiModels.ts`). The check-in push goes out on the cron run that falls on each user's Monday, in the IANA zone their app or browser reports (`UserPrefs.timeZone`), else Asia/Kolkata; nothing is guessed from the IP address. | The privacy policy and the Play data safety form name Gemini as the only AI service and say no location is collected. A push about "last week" must not arrive before that week has ended where the user lives. | Active |

> All Phase-1 / Phase-2 / AI-scope decisions resolved. **Cron caveat:** Hobby cron is once-daily, ±59min —
> fine for batch bill posting, not time-critical work. Default new RecurringRules to `autoPost:false` until trusted.

---

## 7. Changelog (append newest at top)

- 2026-12-31 — **Open in the app, and a one-time app suggestion on Android.** *(web only; no app
  build needed)* App links open Splitzy only from a link tapped somewhere else: a page already
  open in the browser, a typed address or a bookmark stays in the browser. So on Android the
  Splitzy page's Play button is now "Open in the Splitzy app", an `intent:` link naming the app:
  it opens the app when installed and the Play Store listing when not (`androidApp.ts`; in-app
  web views such as Instagram's get the Play listing, as they ignore `intent:` links). Android
  visitors also get a one-time card, "Splitzy is on Android", with the same link: on the sign-in
  page when it leads to Splitzy (every /projects page is signed-in only, so a first visit lands
  there), and otherwise above the tab bar, held back while a sheet or the intro is open. Once
  per browser (`splitzy-android-app-tip-seen`); tapping the header button counts too. iPhone
  keeps its Add to Home Screen tip; computers get neither.

- 2026-12-31 — **Dependencies up to date** *(live on the web 2026-12-31)*: Next.js 16 with
  React 19, mongoose 9, zod 4, jsPDF 4 with jspdf-autotable 5, unpdf 3; `npm audit` clean. Every
  API route keeps its path, method, auth and response shape (each route's status and JSON
  shape compared before and after). Code changes it needed: route handlers await `params`;
  the base-currency switch marks its two update pipelines (`updatePipeline: true`); the PATCH
  expense schema no longer fills in `direction`/`splitMode` defaults (zod 4's `.partial()`
  keeps them, which would have turned an edited income into an expense); the PDF export calls
  `applyPlugin` for autoTable. Zod's built-in error wording changed ("Required" now reads
  "Invalid input: expected string, received undefined"); every custom message is the same.

- 2026-12-31 — **Check-in on your own Monday, a demo in the app, an installable web app.**
  *(web live 2026-12-31; the app part needs a build)* The weekly check-in push follows each user's time zone
  (D-12): both clients send it (`tz` on `GET /checkin`, `timeZone` on push sign-up) and the
  cron picks the users for whom it is Monday on each run, so the Americas get it on the Tuesday
  (UTC) run. The app's sign-in screen has "Try the demo", the same `POST /api/auth/demo` flow
  as the web; it needs an app build. The Splitzy page has its own web app manifest
  (`public/splitzy.webmanifest`), so installing it from the browser opens Splitzy.

- 2026-12-25 — **AI round: a coach that knows your data, and smarter entry.** *(branch
  `feat/ai-coach-and-smart-entry`; not yet released)*
  Coach (D-10): answers from lookups over the caller's own entries and groups (totals and
  breakdowns by category, month, week, day, merchant, group or payer; top N; balances; budgets;
  goals; recurring). Replies stream as NDJSON (`POST /coach` with `{chatId?, message, today?}`;
  the v1.17 `{messages}` body still returns `{reply}`), with stat/bar/list cards, follow-up
  questions and action cards (budget, goal, recurring bill, expense) that save only on Confirm.
  Chats are stored (`CoachChat`; newest 30 per user, 60 messages each; `/coach/chats`).
  Weekly check-in: `GET /checkin` writes one note per user per week (`WeeklyCheckin`) comparing
  the last full week with the one before; a Home card on both clients, a Monday push from the
  daily cron, and a `weeklyCheckinPush` preference.
  Quick add: `POST /parse` now returns `{drafts, warnings, draft}`. It understands groups, payers
  and splits ("dinner 1200 with Rahul and Priya, I paid"), several entries at once (a review list
  with "Save all"), and pasted bank SMS / UPI messages (account, card and reference numbers are
  stripped before the model sees the text; OTP and promo messages are refused without a model call).
  Split by item: receipts also return `charges` (tax, service, tip, discounts), stored on the
  expense and shared by what each person had; a full item-split editor on the app, and the mode is
  new on the web. `updateExpense` now saves the items it is sent.
  Limits (D-11): Gemini 3.5 Flash Lite first, with the 2.5 models as fallbacks, on parse, scan,
  check-in and both coach calls; check-ins are not counted against the monthly allowance.
  Also in this round (app version 1.18.0):
  - Duplicate warning: `POST /expenses/similar` (`duplicates.ts`) is checked on Save and in the
    multi-entry review list; it fails open.
  - Payment screenshots: `/scan` also reads UPI and bank payment screens and returns `kind`,
    `direction` and `note`; ids and account numbers are stripped in code.
  - Smart search: `smartSearch.ts` (plain code, mirrored in `mobile/lib`) turns "swiggy last
    month over 500" into date, amount, category, type and direction filters shown as chips; the
    list and summary gained optional `amountMin` / `amountMax`.
  - Voice entry (expo-speech-recognition on the app, the Web Speech API on the web) and Share to
    Splitzy on Android (expo-share-intent: text is parsed, images are scanned). Both are hidden
    in Expo Go.
  - App-icon shortcuts (expo-quick-actions), a once-per-release "What's new" sheet, and "Ask
    coach" links on budgets and groups.
  - Notes & To-dos: open notes by direction, settled and done collapsed into compact rows,
    to-dos grouped Overdue / Today / Upcoming / No date / Done, quick due-date chips.
  - App lock on the web: Face ID, Touch ID or the device's screen lock through a passkey
    (`components/shell/webLock.ts`); per browser, https only. The phone lock names the method
    the way the phone does.
  - Account deletion also removes web push subscriptions, error reports and the profile photo,
    and takes the account id off the AI usage log. The privacy policy and the delete-account
    page were rewritten to match what the app stores and sends.
  - Lists on ten app screens now clear the floating tab bar.

- 2026-12-09 — **v1.16.0 — UPI, guests become members, activity, recurring groups.**
  UPI: an optional UPI ID in Settings (`UserPrefs.upiId`); a debtor's own Settle Up row in a rupee
  group offers "Pay via UPI" (upi://pay with payee, amount and note), and on returning to the app
  offers to record the payment. The ID is only sent to people who owe that user. Guests: "Invite to
  Splitzy" on a guest row (`POST /groups/:id/guests/:guestId/claim`); accepting moves the guest's
  place and every reference in that group — payer, splits, item assignees, recorded payments — to
  the account. Activity: a per-group timeline (`GroupActivity`, `GET /groups/:id/activity`) of adds,
  edits with what changed, deletes and moves, payments, settle/reopen and member changes, as an
  Activity tab on web and mobile. Recurring groups (D-9): "Repeat weekly/monthly/yearly" on new
  expenses (personal or group); group occurrences keep the payer and split and notify the people in
  them; the Recurring screen names the group.

- 2026-12-09 — **v1.15.0 — review fixes, group currency, leaving groups.** (Includes 1.14.0, which was never built on its own.)
  Small: item splits spread tax/tip/discount in proportion to each person's lines (no negative
  shares; leftover cent on the biggest share), mobile's preview copy matches the server and passes
  `items` through; item lines bounded in the schema; the public share page labels figures in the
  currency they are in; a group can be created with no invitees (guests added later); the mobile
  group screen loads older expenses 100 at a time. Medium: linking a money note to someone is a
  request (`linkPending`, `POST /notes/:id/accept`) — it counts in their balances and can be
  reminded about only once accepted; deleting an account hands each created group to its
  longest-standing active member instead of deleting it for everyone. Big: one currency per group
  (D-8) with `scripts/repair-group-currency.ts` (dry run by default) for older rows; group screens
  and reports label with it; add-expense defaults to the group's currency. Also: members can leave
  a group (`POST /groups/:id/leave`, refused while they owe or are owed; a creator's group passes
  on); web share links always use aiplayground.mohitpatel.org; budget alerts judge the expense's
  own month and re-check edits by the change; new to-dos take a due date. Still open: the white
  band under the status bar on the mobile group screen (needs a device to diagnose).

- 2026-12-09 — **v1.14.0 — part-payments, fairer settling, personal digests.**
  Settle-up rows take an amount: record "paid 500 of 1,200" and the row stays, smaller (web and
  mobile; the API already accepted any amount). "Mark as Settled" with debts still open is limited
  to the creator or someone who is owed (server-enforced in `settleGroup`, button hidden for
  everyone else) and its confirmation lists the debts it closes without a payment. The Monday
  digest now goes only to members who were in last week's expenses and gives their count and
  share — no group total; the 30-day settle-up suggestion tells each member their own figure and
  skips anyone already square. Fixes: "This month" / 7d / 30d sent local midnight as a UTC instant
  and pulled in the previous day east of UTC — they now send `YYYY-MM-DD`; resuming a paused
  recurring rule starts from its next occurrence (`resumeFrom`) instead of back-posting every
  paused period; editing an exact split is checked against the amount even when the request
  carries no `amount`; web hides Share / Turn off from non-creators (as mobile does); mobile shows
  "Group not found" for a deleted group or one you were removed from.

- 2026-12-09 — **Group pushes only reach the people an expense concerns.** Added, edited, moved
  and deleted expenses notify the payer and the members carrying a share (`involvedIn` /
  `notifiableInvolved` in service.ts); an edit counts both versions, so someone dropped from a split
  hears their share went to zero. "X paid Y" reaches only X and Y. Group-wide events are unchanged.
  Backend only, so it applies to every installed app version on deploy; the mute caption in both
  clients now says "expenses you're part of".

- 2026-09-18 — **v1.13.0 — settings for groups, notes that reach the other person, Expo SDK 57.**
  Tapping a notification opens what it is about: a group push opens that group on the right tab
  (settled -> Settled, digest -> Report), including a tap that cold-starts the app
  (`lib/notificationRoute.ts`). Group screen: a settings sheet (rename, members, mute, share,
  danger zone), a floating add-expense button, a collapsible Settle Up. Only the creator can delete
  a group; members ask via `POST /groups/:id/delete-request`. Money notes can be linked to a
  registered user (`linkedEmail`): they see it mirrored and read-only, can hide it, and can be
  reminded once a day (`/notes/:id/remind`, `/hide`); open notes count in `getMyBalances`.
  To-dos are editable. Web only: browser push through a service worker (`public/sw.js`,
  `/api/push/web`, VAPID), fanned out by one `deliver()` beside Expo push, with a one-time banner.
  Fixes: budget alert only when a threshold is crossed; unusual-spend baseline is personal only;
  deleting a group tells its members. Platform: Expo SDK 54 -> 57 (React Native 0.86). R8 stays off.

- 2026-09-11 — **v1.12.0 — links open the app.** Android app links for aiplayground.mohitpatel.org:
  share links (/share/<id>) and the web app (/projects/expense-tracker) open in Splitzy when it
  is installed, the browser otherwise. Domain proof at public/.well-known/assetlinks.json (Play
  app-signing certificate, verified by Google), android.intentFilters with autoVerify,
  +native-intent.ts mapping URLs to app routes, and a read-only share/[shareId] screen.

- 2026-09-11 — **v1.11.1 — hotfix: login works again.** Build 15 shipped with R8 optimization
  and every SecureStore call failed converting its options record (NullPointerException in the
  Kotlin record converter), so tokens could neither be read nor written and everyone landed on
  the login screen. R8 is off again, as in 1.9.0; it returns only after a fresh-install login is
  verified on a preview build with the right keep rules.

- 2026-09-09 — **v1.11.0 — the app updates itself.**
  Google Play in-app updates (expo-in-app-updates): on launch and on foreground the app asks
  Play for a newer build and starts the flexible flow; below the backend minimum from
  GET /app-version (MIN_SUPPORTED_MOBILE_VERSION in appVersion.ts) the update is immediate.
  R8 now optimizes as well as shrinks (withR8Optimize plugin swaps in
  proguard-android-optimize.txt). EAS submits to internal testing; promotion stays manual.

- 2026-09-08 — **v1.10.0 — the group hears everything, and asks nicely.**
  Group pushes carry the reader's own share next to the total. An edit says what changed,
  from what and by whom (`describeExpenseChanges`), leading with the reader's share; a
  deletion, or a move out of the group, says what share the member no longer carries.
  `POST /groups/:id/remind` lets a creditor nudge one debtor, once a day, for a debt in the
  current plan; `remindedAt` on `GET /reports/balances/:groupId` rows greys the button.
  `PUT /groups/:id/mute` silences a group per member (`members[].muted`, honoured by every
  group push through `notifiableMembers`; only the viewer's own flag leaves the server).
  Member events push: joined, accepted your invite, removed you, removed X, added a guest.
  An add at three times the group's 90-day median is flagged as well above the usual.
  `runDailyGroupJobs` on the daily cron: Monday digest with share and standing, a 7-day
  debt nudge (one push per debtor per group, weekly at most), a 30-day settle-up
  suggestion (monthly at most), with a `dryRun` mode that reports without sending.

  Clients: Remind button and mute bell on both group screens; every system alert replaced
  by in-app dialogs (mobile `showAlert` + `AppDialog`, web `showAlert`/`confirmDialog` +
  `DialogHost`). Android: R8 with resource shrinking, orientation unlocked, edge-to-edge
  as SDK 54 enforces.

- 2026-08-21 — **v1.9.0 — unequal splits, cross-group balances, and an audit sweep.**
  Group expenses can be divided by shares, exact amounts, percentages, or per receipt
  line (`splitMode` + `splitValues` on `Expense`; `items[].assignedTo` drives the
  item split, whose values are derived server-side). Every mode's parts sum to exactly
  the amount — each rounded as allocated, the last member taking the residue.
  `GET /reports/my-balances` nets each group's transfer plan by person, answering "do I
  owe anyone right now" across groups; `GET /groups/:id/between` answers it for one pair,
  counting only expenses one of the two paid. `POST /groups/:id/reopen` undoes the latest
  settlement, restoring the settle-up rows that closing the window deleted and marking the
  `GroupSettlement` `reopenedAt`/`reopenedBy` rather than erasing it. `GET /people`
  suggests members you already split with. Group activity (expense added, payment
  recorded, settled, reopened) now pushes to everyone but the actor, converted per
  recipient's base currency.

  From the 136-finding audit: membership checks honour `isActive`, so removing someone
  actually revokes access; `createGroup` invites rather than adding outright; infrastructure
  failures return 500 instead of a 401 that logged mobile users out; settle-up rows are
  excluded from the expense list, its count, the CSV and both PDFs, matching `getSummary`;
  balances and the settled-history table work on `amountBase`; date ranges snap to whole
  UTC days; and a base-currency switch is now bulk, idempotent and resumable
  (`pendingBaseCurrency` marker, finished by the next `getPrefs`). Editing reached budgets,
  money notes, goals, accounts and recurring rules; transfers gained a history and a delete.
  New: `GET /reports/dashboard` serves the dashboard's five summary variants in one request,
  plus the expense indexes the queries actually run.

- 2026-07-10 — **Individual settle-up shipped.** Each Settle-Up transfer row has a
  "Settle" button (web + mobile) that records an `isSettlement` expense (payer's paid ↑,
  receiver's share ↑ — nets offset, row disappears; original expenses untouched).
  Settlement entries are excluded from all spending summaries, shown with a ↔ badge
  (Undo instead of Edit/Delete), and swept into settled history with the batch by
  "Mark as Settled". `POST /groups/:id/settle-payment`.

- 2026-07-03 — **Group invites shipped.** Adding a registered user to a group now creates
  a pending `GroupInvite` (denormalized groupName/invitedBy) instead of adding directly;
  the invitee gets a push notification and an in-app banner on the Groups screen
  (web + mobile) with Accept/Decline. Accepting joins (or reactivates a "left" member);
  responses are atomically claimed so double-taps can't double-join. Guests stay
  instant-add (no account to consent). Group creation still adds founding members
  directly. Invites are cleaned up with their group and with either user's account.

- 2026-07-03 — **Money notes + to-do list shipped.** `MoneyNote` model (lent/borrowed,
  personName, amount, givenOn, dueBy "promised return", settledAt, overdue flag) +
  `Todo` model. CRUD services + `/notes`, `/notes/:id`, `/todos`, `/todos/:id` routes.
  Web "Notes" tab (outstanding lent/borrowed summary, mark returned/repaid, checklist)
  + mobile "Notes & To-dos" screen via More menu. Both cleaned up on account deletion.

- 2026-07-03 — **Member soft-remove shipped.** Removing a group member who has recorded
  expenses deactivates them (`isActive:false`, "left" badge) instead of hard-deleting,
  so their name/attribution and balances stay intact; re-adding (email or same guest
  name) reactivates. Expense-free members are still fully removed. Creator-only; the
  creator can't be removed. Pickers exclude departed members for new expenses.

- 2026-06-10 — **Warranty / return tracker shipped.** All Phase 4 items complete. Expense tracker roadmap fully shipped.

- 2026-06-10 — **Push notifications shipped.** `UserPrefs.expoPushToken`, `push.ts` (Expo Push API), `/api/push/register` (POST/DELETE), expense POST hooks (budget warn/over + anomaly 3×), cron hook (bill-due for manual recurring rules), mobile `lib/push.ts` + `_layout.tsx` `PushSetup`.

- 2026-06-10 — **SVG charts on mobile shipped.** `components/SvgCharts.tsx` (`BarChart` + `LineChart`) built on `react-native-svg` (no new deps). Day-of-week replaced with gradient bar chart; monthly trend gains a line chart trend view above detail rows. `ReportBody` now accepts `baseCurrency` prop + uses `formatMoney` for correct currency formatting. Reports tab fetches user prefs to pass base currency. TypeScript clean.

- 2026-06-08 — **Phase 4B (shareable bill-split) shipped:** `Group.shareId` + public `GET /share/:shareId`
  (no auth, read-only who-owes-whom), public page, Share UI on web (copy link) + mobile (native share). 8/8
  share smoke. (Full-suite re-runs flaked only on live-Gemini NL/coach calls — Gemini API rate-limit, not code.)

- 2026-06-08 — **Phase 4A (savings goals) shipped:** `Goal` model + pure `goal.ts`, manual + account-linked
  goals, contribute/withdraw, monthly-needed by deadline; `/goals` API; Goals tab (web) + screen (mobile).
  Web nav now horizontally scrollable. 100/100 smoke.

- 2026-06-08 — **Spending Coach chat shipped → Phase 3 COMPLETE.** `POST /coach` answers grounded in a
  server-built summary (reuses all analytics; no raw rows to the model); Coach tab (web) + screen (mobile).
  90/90 smoke + probe confirmed real numbers. The whole AI phase (NL entry, forecast, insights, coach) is done.

- 2026-06-08 — **Phase 3B (smart insights) shipped:** subscription detective + anomaly alerts (pure
  `insights.ts`), `getInsights` + `GET /insights`, 💡 Insights section on both dashboards with one-tap
  "Track as recurring". 87/87 smoke. Only the Spending Coach chat remains deferred in Phase 3 (D-5).

- 2026-06-06 — **Phase 3 (AI v1) shipped:** NL expense entry (Gemini `completeJSON` → draft → prefilled add
  form) + month-end forecast (pure run-rate + recurring + budget). `POST /parse`, `GET /forecast`. "✨ AI quick
  add" bar + forecast card on both dashboards. 83/83 smoke incl. live Gemini. Spending Coach chat still deferred (D-5).

- 2026-06-06 — **Phase 2B (recurring/subscriptions) shipped.** `RecurringRule` model + pure `recurring.ts`,
  `runDueRecurring` (daily Vercel Cron for all users + lazy-on-open per user), manual post for non-auto rules,
  Recurring tab/screen on both platforms. 76/76 smoke. **Phase 2 (planning) complete.** Prod TODO: set
  `CRON_SECRET` in Vercel. Also: mobile tabs consolidated 7→5 with a More menu.

- 2026-06-06 — **Phase 2A (budgets) shipped.** `Budget` model + pure `budget.ts` (warn@80/over@100),
  `getBudgets(month)` with per-category/overall progress, budgets API, Budgets tab/screen (month switcher,
  progress bars) on both platforms. 66/66 smoke. ⚠️ mobile now has 7 bottom tabs — needs overflow/"More"
  consolidation (2A.2). Deferred: rollover, projected spend.

- 2026-06-06 — **Phase 1C (accounts/wallets) shipped.** `Account` + `Transfer` models, `accountId` on personal
  expenses, base-currency balances (opening + income − expense ± transfers), account CRUD + transfers API,
  Accounts tab/screen + account selector on both platforms. 55/55 smoke. Deferred: per-account foreign
  currency, reconcile view (1C.2). **Phase 1 (money primitives) complete.**

- 2026-06-06 — **Settings & account panel.** Added a Settings tab (web) / screen (mobile): base-currency
  switcher (moved out of the Dashboard filter bar) + week-start; **delete account** (web gap filled, moved off
  the mobile dashboard); mobile **Profile** (name edit, change password, profile-photo upload/remove) mirroring
  the web `/profile`; mobile "Open web app" link. New `scripts/smoke-account.ts` (profile/password/delete) —
  10/10; feature smoke still 46/46. Both platforms typecheck clean. Note: `GET/PATCH /api/profile` return
  `{ user }` (not `{ profile }`); changing display name does not rewrite denormalized `paidBy.name`/group members.

- 2026-06-06 — **Phase 1B (multi-currency) shipped.** `currency` + `amountBase` on expenses; `rates.ts`
  (Frankfurter, cached) + `currencies.ts`; reports aggregate on base; base-currency switcher with
  server-side recompute; currency picker + original-currency rows on web & mobile; CSV currency columns.
  38/38 smoke (live FX). Deferred: cross-currency group splitting, PDF/mobile-dashboard symbol theming (1B.2).

- 2026-06-05 — **Phase 1A (income tracking) COMPLETE.** `direction` field (lazy-defaulted, no migration),
  income/net in summary, direction filter on list + CSV export, income/expense toggle + Net cards on web &
  mobile. 31/31 smoke checks; both platforms typecheck clean. D-2 realized (kept `Expense` collection).

- 2026-06-05 — **Phase 0 COMPLETE:** CSV export added (filtered rows, `/expenses/export`, web blob download +
  mobile share via new `expo-file-system` dep). Search + `UserPrefs` scaffold shipped earlier same day. Web &
  mobile typecheck clean. ⚠️ `expo-file-system` is a native module — next mobile production build must rebuild.
- 2026-06-05 — **Phase 0 (partial) shipped:** free-text search (regex `q` on list + summary, web + mobile,
  debounced) and the `UserPrefs` settings scaffold (model + `getPrefs`/`updatePrefs` + `/prefs` GET/PATCH).
  Both web & mobile typecheck clean. Remaining Phase-0 item: CSV export. No data migration required.
- 2026-06-05 — Resolved D-5 (AI v1 = NL entry + forecast, chat deferred) and D-6 (Phase 1–2 personal-only). All open questions closed.
- 2026-06-05 — Resolved D-3 (Frankfurter, multi-region) and D-4 (Vercel Cron, daily) → both Active. Phase 1 unblocked.
- 2026-06-05 — Created this roadmap/architecture doc. Baseline captured; phases 0–4 defined. No code changes yet.

---

## 8. Open questions for the owner

> **All resolved as of 2026-06-05** — see Decision Log D-3…D-6. New questions get appended here as phases progress.

1. ~~Base currency / audience~~ — **Resolved (D-3):** multi-region day one, `UserPrefs.baseCurrency` required.
2. ~~AI scope for v1~~ — **Resolved (D-5):** NL entry + forecast first; chat deferred.
3. ~~Recurring infra~~ — **Resolved (D-4):** Vercel Cron (daily) calling a pure generator.
4. ~~Group vs personal scope~~ — **Resolved (D-6):** personal-only for v1.
