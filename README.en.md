# MyDuit

[Bahasa Indonesia](README.md) · [Application](https://myduit001.web.app) ·
[Privacy policy](https://myduit001.web.app/privacy.html) ·
[Terms of service](https://myduit001.web.app/terms.html)

MyDuit is a progressive web application (PWA) for personal finance records:
income, expenses, account transfers, budgets, debts/instalments/receivables,
and descriptive analysis of the recorded data. It can be used without an
internet connection and synchronises data when a connection becomes
available again.

- **Manual recording** — no bank login, no limit on the number of accounts.
- **Offline first** — data is stored on the device and uploaded through a
  sync queue (outbox) when online.
- **Auditable analysis** — every figure has a formula, components, reference
  source, and data period that can be opened. Education, not personal
  financial advice, with no invented score and no product recommendations.

## Contents

- [Status](#status)
- [How to use](#how-to-use)
- [Features](#features)
- [Financial analysis: definitions and references](#financial-analysis-definitions-and-references)
- [Security and privacy](#security-and-privacy)
- [Technology](#technology)
- [Project structure](#project-structure)
- [Development, testing, and deployment](#development-testing-and-deployment)
- [Rollback](#rollback)
- [Honest limitations](#honest-limitations)
- [Documentation](#documentation)
- [Licence](#licence)

## Status

| Area | State |
| --- | --- |
| Production backend | Supabase Auth and PostgreSQL with Row Level Security (RLS) |
| Hosting | Firebase Hosting only serves the application files |
| Firestore variant | Kept as a testing variant and private download release |
| Availability | Not yet open to the general public |
| Unfinished | Real two-device conflict testing and RLS testing with two real user JWTs |

## How to use

1. Open the [application](https://myduit001.web.app) and sign in with Google.
2. Add accounts and categories, or use the built-in categories.
3. Record transactions manually, with one-line Quick Add, by scanning a
   receipt, or by importing a CSV statement.
4. Set monthly budgets, then watch Safe to Spend on the Accounts screen.
5. Record debts, instalments, and receivables with their payments/receipts.
6. Open the Statistics tab for the four analysis cards; tap **Formula &
   components** on each card to see its definition and components.
7. Back up data as JSON from the Data Backup menu at any time.

## Features

### Recording

- Income, expense, and inter-account transfer records.
- **One-line Quick Add** on the Transactions tab: type `coffee 15k gopay`
  and the local parser (no AI, works offline) fills a preview of type,
  amount, account, category, note, and date to review/correct before saving
  — never auto-saves, and anything ambiguous (two amounts, no account named)
  is left empty with a warning.
  - An explicitly written category beats keyword guessing; if that exact
    category does not exist, an Indonesian+English synonym dictionary finds
    the closest user category, and equally close matches are left empty.
  - Text shared from other apps (share-target) lands in the same box for
    review.
  - After saving, the remaining budget for that category this month is
    replied when a budget exists, and the toast offers Undo.
  - Frequently used text can be saved as a favorite (max 12) shown as a
    one-tap chip that only fills the box and preview for review — never
    saves by itself. Favorites are stored locally per device and per user
    (localStorage), never enter sync/server storage, do not move between
    devices, and are cleared on sign-out.
- **Receipt scanning** with on-device Tesseract.js or Gemini API using the
  user's own API key.
  - The local OCR engine is prepared when the form opens while online
    ("Siap offline" indicator), so later scans run offline; progress is
    honest per stage and a stuck read is stopped with a clear message.
  - Scanned merchant/description text passes an anti-garble gate
    (dictionary, word structure, candidate voting): text that is not read
    with confidence is left empty with a warning instead of filling the
    form with garble.
  - Scan results are validated mathematically: priced items plus
    tax/service minus discounts/vouchers are matched to the printed total
    (Rp100 rounding tolerance). A match stays silent; a difference
    highlights the amount and note with the difference in the message, and
    items that do not add up to the total are flagged as possibly unread —
    the amount is never changed silently and saving is not blocked.
- **Generic bank-statement CSV import** in the Data Backup menu (PDF
  statements are not supported): the file is read locally on the device and
  never uploaded.
  - Separator (`;`/`,`/tab), bank header/footer lines, and the date,
    description, and debit/credit or signed/DB-CR amount column mapping are
    reviewed in a preview before importing; Indonesian and international
    amount formats and Indonesian and ISO dates are recognized.
  - Unreadable rows and duplicates (against existing transactions and within
    the file) are flagged and excluded by default; own-account transfer rows
    can be marked to skip.
  - Categories are chosen manually in the preview or from keyword rules
    stored locally on the device. Before/after balances are shown, an import
    that would end negative is blocked (correct the opening balance first),
    and transactions go through the same save/outbox/sync path as manual
    entry. Limit 2 MB and 500 rows per import.

### Accounts, budgets, and safe to spend

- Accounts, categories, and monthly budgets. Account card order can be
  rearranged by the user (drag cards on web, drag the handle on mobile),
  saved on the device and applied to account pickers.
- In the edit-account dialog, entering the real balance shows the
  reconciliation difference against the recorded balance without changing
  any data; the adjustment applies only via Save (the existing
  balance-adjustment path).
- **Zero-based budgeting + rollover** on the Budget sub-tab, derived from
  existing data with no new format or migration:
  - "Unallocated this month" = recorded income this month minus this month's
    total budget limits (rollover is excluded because that money was already
    allocated last month; with no income recorded yet it can be negative and
    is never derived from account balances).
  - Each category's available balance at the end of last month (limit +
    rollover − spent) carries into this month, chaining while the budget
    exists every month (max 12 months); last month's overspending reduces
    this month's allowance, and a one-month gap with no budget starts clean.
  - Category cards show a signed negative available amount when over.
- **Safe to Spend panel** on the Accounts screen: one safe-to-spend figure
  for this month, an extra daily allowance beyond the budget, expandable
  components for auditing the figure, an estimate of next month's
  obligations from the existing schedule, and an upcoming bills strip
  (receivables shown separately). Its definition is in
  [Financial analysis](#financial-analysis-definitions-and-references).

### Debts, instalments, and receivables

- Debts, instalments, and receivables, with an option to hide paid-off items
  from the main list.
- Debt payments and receivable receipts, including partial payments, full
  settlement, and instalment discounts.
- A new receivable requires a funding source: that account's balance is
  deducted exactly once via an expense transaction in the Piutang category
  (only accounts with sufficient balance can be chosen), and editing an
  existing receivable never deducts again.
- The receivable form provides a date given (today by default, past dates
  allowed, future dates rejected): the "Beri piutang" expense transaction is
  recorded on that date, the receivable list shows the date and its age, and
  correcting the date in edit moves the uniquely matching giving transaction
  without deducting the balance again.
- Due dates for non-instalment debts/receivables are optional (empty by
  default, shown as "No due date" and never marked overdue).

### Sync and data

- **Visible sync status indicator** (desktop sidebar and above the mobile
  content): synced, syncing, N changes waiting, offline, failed with a retry
  button, or conflicts to review — tap it for pending/conflict counts and
  the last synced time. The state is derived from the real outbox queue, so
  it never claims "synced" while changes are still held back.
- Offline-to-online sync sends the operation queue in batches (up to 100
  operations per request) when the server supports it.
- Sync runs when the app opens, regains focus/visibility, periodically while
  visible, when back online, and right after recording (operations go up in
  one batch after a short delay) — changes from other devices do not wait
  for a reload. The wide random delay (0–5 seconds with pending operations,
  5–30 seconds without) applies only to coming back online, the one trigger
  that can fire en masse; opening the app is near-instant. Data pulls are
  cursor-based deltas per table and transient failures back off.
- **Data checks** for duplicates, uncategorised transactions, and sync
  conflicts that require a user decision.
- **Dedicated sync-conflict page**: a concise explanation per conflict
  (including the server's exact reason) and a choice to use my version or
  the server version; nothing is auto-deleted. "Use my version" resends on
  top of the latest server version and reports if the change clashes again
  instead of staying silent.
- PDF reports, and JSON backup export and import.

### Interface and currency

- Indonesian and English interfaces.
- A fixed recording currency, with converted views based on each
  transaction's historical exchange rate. Current intraday rates come from
  Coinbase (no API key, 5-minute cache), with daily open.er-api/currency-api/
  Frankfurter and offline fallbacks; the label shows the source and fetch or
  publication time.
- A locally hosted Material Symbols subset font loaded through the precache,
  so icons remain available without a CDN.
- An explicit trust note on the sign-in screen and in the Data Backup menu:
  free with no limit on the number of accounts, no bank login (manual
  recording), data can be exported/backed up as JSON, data is not sold, and
  data/account deletion is available — matching the actual features and
  privacy policy.

## Financial analysis: definitions and references

The Statistics tab shows four card groups — **Position**, **Cash Flow**,
**Resilience**, **Debt Burden** — plus descriptive insights for the selected
period. Every figure is calculated from the user's own recorded data; the
data coverage (start–end dates and transaction count) is shown on the panel.
This is education, not personal financial advice: no healthy/overspending
verdicts, no official score, and no product or investment recommendations.

### Three flow classes

| Class | Contents | Treatment |
| --- | --- | --- |
| Consumption | Everyday living expenses | Included in the savings rate |
| Balance-sheet | Debt principal, lending/collecting receivables, loan proceeds, own-account transfers | Outside the savings rate; moves balances and debts/receivables in opposite directions |
| Finance costs | Interest/admin/penalties detected from category or note | Included in the savings rate |

Detection limit for finance costs: interest bundled inside an installment
without a separate record cannot be separated from the available data, so a
recorded installment payment counts as balance-sheet as recorded.

### Definition of each figure

| Figure | Exact definition | Reference/source |
| --- | --- | --- |
| Net worth | All active account balances + outstanding receivables − outstanding debts/instalments. Assets outside accounts and unrecorded debts are excluded | — |
| 6-month position trend | Estimate: past months are rolled back from the current position using each month's genuine flow change (genuine income − consumption − finance costs) | — |
| Savings rate | (Genuine recorded income − consumption − finance costs) / genuine recorded income, 3/6/12-month trend. Called "recorded income" because the data does not know gross or net pay | No verdict; figure and trend only |
| Income baseline | 25th percentile of genuine income over the last 6 full months, not the average, so quiet months still fit | Irregular-income practice |
| Certain obligations | Scheduled instalments/debts due this month and next month from the existing schedule; future income is not counted | User's recorded schedule |
| Emergency fund | Recorded account balances only / average essential spending per month (last 3 full months). Essential categories are user-editable; markers are stored locally per device and user, defaulting from built-in category names (food, transport, bills, health, education, etc.) | OJK education ranges: 3–6x monthly spending for singles, 6–12x with dependents |
| Instalment ratio | Total recorded monthly instalments / average genuine recorded income over the last 3 full months. Debts without a monthly instalment are excluded from the ratio and reported separately. Consumer instalments are separated when detected from name/description | OJK education: total instalments at most 30% of monthly income — an upper bound, not a target or safe zone |
| On-time bills | Recorded payments on/before the due day, from payment history over the last 6 months | User's recorded data |
| Days without new debt | Days since the last recorded new debt; not calculated when its date is not recorded | User's recorded data |
| Daily average | Period spending divided by elapsed days (the current month is not divided by a full month), with a coverage marker to date | — |
| Safe to spend | Total balance − obligations due by the end of this month − unspent budget reserve beyond those obligations (including rollover); receivables are not counted as money. Daily allowance = safe to spend / days left including today, rounded down, and is extra beyond the budget under this definition | — |

Safe-to-spend anti-double-counting: a manual budget such as "Bills" may
contain the same instalment as a scheduled obligation, and its contents
cannot be distinguished from the data. The budget reserve subtracted is
therefore the total unspent budget minus the maximum overlap up to this
month's obligations — the same obligation is never subtracted twice. If that
budget is not actually for those obligations, the reserve subtracted can be
smaller than the full unspent budget (by at most the obligation amount); the
overlap component is shown in the panel details for auditing.

## Security and privacy

- **Production backend**: Supabase Auth (Google) and PostgreSQL with
  per-user Row Level Security; Firebase Hosting only serves the application
  files. Details are in the [privacy policy](https://myduit001.web.app/privacy.html)
  and [terms of service](https://myduit001.web.app/terms.html).
- **No bank login**: manual recording; CSV imports are read locally on the
  device and never uploaded.
- **Data can leave with you**: JSON export/backup and data/account deletion
  are available. Data is not sold.
- **Local app lock**: 6-digit PIN or smooth 3×3 pattern (minimum 4 dots,
  line follows finger), stored as a salted PBKDF2 hash with a cooldown after
  5 failed attempts.
- **Per-device local storage** (never synced): Quick Add favorites,
  essential-category markers, account card order, and CSV import keyword
  rules. The Gemini OCR key belongs to the user and is stored on the device.
- **Sync conflicts** are never auto-deleted; the user chooses my version or
  the server version.

## Technology

| Area | Technology |
| --- | --- |
| Interface | React 19, Vite 6, Tailwind CSS v4 |
| PWA | vite-plugin-pwa and Workbox |
| Production backend | Supabase Auth, PostgreSQL, RLS, RPC |
| Local storage | IndexedDB and an outgoing operation queue (outbox) |
| Hosting | Firebase Hosting |
| OCR | Tesseract.js and optional Gemini API |
| Charts and reports | Chart.js, jsPDF, jspdf-autotable |
| Spreadsheets | SheetJS |

## Project structure

```text
desktop/       Electron wrapper for Windows
mobile/twa/    Android Trusted Web Activity wrapper
public/        Icons, local font, privacy page, and terms page
src/           React application code
supabase/      PostgreSQL migrations, RLS, RPC, and schema tests
docs/          Design documents and migration status
scripts/       Helper scripts (merge migrations, design generators)
services/      Companion services (e.g. Python OCR)
.github/       CI workflows
```

## Development, testing, and deployment

Prerequisites: Node.js 20 or later and npm.

```bash
git clone https://github.com/DavidTimoteus/MyDuit.git
cd MyDuit
npm install
cp .env.example .env.local
npm run dev
```

Configure `.env.local` for the selected backend. For Supabase, set
`VITE_BACKEND=supabase`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
For Firestore, provide the Firebase configuration and set
`VITE_FIREBASE_DATABASE_ID` if the database is not `(default)`. Secret values
are never committed to the repo.

Main commands:

```bash
npm run check          # Tests, lint, and build
npm run build          # Build into dist/
npm run test:platform  # Read-only production Supabase checks
npm run deploy:cutover # Checks and Supabase production deployment
```

`npm run deploy:hosting` builds the Firestore variant and is not the Supabase
production deployment command.

Before deploying, compare the live version against the repo build (features
and bundle hash), ensure `.env.local` is complete, and verify the live bundle
after deploying: the live bundle hash must equal the local `dist/` hash. If
the live version has features absent from the repo, stop and report — do not
deploy over it.

## Rollback

The return point is the last verified production commit together with its
live bundle hash. Procedure:

1. Create a clean worktree from the return-point commit (never touch a dirty
   working checkout).
2. Copy the complete `.env.local` into that worktree; delete the copy
   afterwards. Env values are never displayed.
3. Build with `VITE_BACKEND=supabase npx vite build` and confirm the bundle
   name `dist/assets/index-*.js` exactly matches the return point's live
   bundle. A different hash means stop — do not deploy.
4. Redeploy the return point with `npm run deploy:cutover`.
5. Verify: root returns 200, the live bundle is back to the return-point
   hash, demo mode has no page errors, and security headers (CSP/HSTS) are
   present.
6. Delete the rollback worktree including its `.env.local` copy.

The financial analysis package uses no production migration: essential
category markers are local per device, so the old version ignores them and
rollback does not touch user data.

## Honest limitations

- Not yet open to the general public; real two-device conflict testing and
  RLS testing with two real user JWTs are unfinished.
- Analysis is only as good as the recorded data: unrecorded transactions,
  assets outside accounts, and unrecorded debts are invisible to every
  figure in the app.
- The position trend is an estimate from recorded flows; new
  debts/receivables without transactions and manual balance corrections are
  not captured.
- Finance costs bundled inside an instalment without a separate record
  cannot be separated; consumer-debt detection uses recorded
  names/descriptions only.
- The analysis panel reads at most 1,000 transactions from the last 12
  months; the actual coverage is always shown, and older data is excluded.
- Essential-category markers, favorites, and account order are stored per
  device and do not move between devices.
- Analysis figures are education from recorded data, not personal financial
  advice and not an official score from any institution.

## Documentation

- [Supabase migration design and status](docs/MIGRASI-SUPABASE.md)
- [Contribution guide](CONTRIBUTING.md)
- [Local icon font](public/fonts/README.md)

## Licence

This project is licensed under the [MIT Licence](LICENSE).
