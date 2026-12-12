# MyDuit

[Bahasa Indonesia](README.md) · [Application](https://myduit001.web.app) ·
[Privacy policy](https://myduit001.web.app/privacy.html) ·
[Terms of service](https://myduit001.web.app/terms.html)

MyDuit is a progressive web application (PWA) for personal finance records.
It can be used without an internet connection and synchronises data when a
connection becomes available again.

## Status

The production version uses Supabase Auth and PostgreSQL with Row Level
Security (RLS). Firebase Hosting only serves the application files. The
Firestore version remains available as a testing variant and a private
download release.

The application is not yet open to the general public. The Google consent
screen is still in testing mode, so only registered test users can sign in.
Real two-device conflict testing and RLS testing with two real user JWTs are
also incomplete.

## Features

- Income, expense, and inter-account transfer records.
- One-line Quick Add on the Transactions tab: type `coffee 15k gopay` and
  the local parser fills a preview to review before saving — never
  auto-saves. Frequently used text can be saved as a favorite (max 12)
  shown as a one-tap chip that only fills the box and preview for
  review. Favorites are stored locally per device and per user
  (localStorage), never enter sync/server storage, do not move between
  devices, and are cleared on sign-out.
- An explicit trust note on the sign-in screen and in the Data Backup
  menu: free with no limit on the number of accounts, no bank login
  (manual recording), data can be exported/backed up as JSON, data is
  not sold, and data/account deletion is available — matching the
  actual features and privacy policy. In the edit-account dialog,
  entering the real balance shows the reconciliation difference against
  the recorded balance without changing any data; the adjustment
  applies only via Save (the existing balance-adjustment path).
- Accounts, categories, monthly budgets, debts, instalments, and receivables,
  with an option to hide paid-off items from the main list.
- Debt payments and receivable receipts, including partial payments, full
  settlement, and instalment discounts. A new receivable requires a funding
  source: that account's balance is deducted exactly once via an expense
  transaction in the Piutang category (only accounts with sufficient balance
  can be chosen), and editing an existing receivable never deducts again.
  Due dates for non-instalment debts/receivables are optional (empty by
  default, shown as "No due date" and never marked overdue).
- A Safe to Spend panel on the Accounts screen: one safe-to-spend figure
  for this month (total balance minus debt/instalment obligations due by
  the end of this month and this month's unspent budget including
  rollover from last month; receivables are not counted as money), a
  safe daily allowance (divided by the days left
  this month including today, rounded down), expandable components for
  auditing the figure, an estimate of next month's obligations from the
  existing schedule, and an upcoming bills strip (receivables shown
  separately). Debt/instalment category budgets are never subtracted twice.
- Zero-based budgeting + rollover on the Budget sub-tab, derived from
  existing data with no new format or migration: "Unallocated this month"
  = recorded income this month minus this month's total budget limits
  (rollover is excluded because that money was already allocated last
  month; with no income recorded yet it can be negative and is never
  derived from account balances). Each category's available balance at
  the end of last month (limit + rollover − spent) carries into this
  month, chaining while the budget exists every month (max 12 months);
  last month's overspending reduces this month's allowance, and a
  one-month gap with no budget starts clean. Category cards show a
  signed negative available amount when over, and Safe to Spend reserves
  the same available amount including rollover, so nothing double-counts.
- A visible sync status indicator (desktop sidebar and above the mobile
  content): synced, syncing, N changes waiting, offline, failed with a
  retry button, or conflicts to review — tap it for pending/conflict counts
  and the last synced time. The state is derived from the real outbox
  queue, so it never claims "synced" while changes are still held back.
- Statistics, PDF reports, and JSON backup export and import.
- Generic bank-statement CSV import in the Data Backup menu (PDF
  statements are not supported): the file is read locally on the device
  and never uploaded. Separator (`;`/`,`/tab), bank header/footer lines,
  and the date, description, and debit/credit or signed/DB-CR amount
  column mapping are reviewed in a preview before importing; Indonesian
  and international amount formats and Indonesian and ISO dates are
  recognized. Unreadable rows and duplicates (against existing
  transactions and within the file) are flagged and excluded by default;
  own-account transfer rows can be marked to skip. Categories are chosen
  manually in the preview or from keyword rules stored locally on the
  device. Before/after balances are shown, an import that would end
  negative is blocked (correct the opening balance first), and
  transactions go through the same save/outbox/sync path as manual entry.
  Limit 2 MB and 500 rows per import.
- Data checks for duplicates, uncategorised transactions, and synchronisation
  conflicts that require a user decision.
- A dedicated sync-conflict page: a concise explanation per conflict
  (including the server's exact reason) and a choice to use my version or
  the server version; nothing is auto-deleted. "Use my version" resends
  on top of the latest server version and reports if the change clashes
  again instead of staying silent.
- Offline-to-online sync sends the operation queue in batches
  (up to 100 operations per request) when the server supports it.
- The first sync is delayed randomly (0–5 seconds with pending
  operations, 5–30 seconds without) so many users opening the app at
  the same time do not hit the server all at once; failed syncs back
  off and fresh syncs are skipped.
- Account card order can be rearranged by the user (drag cards on web, drag
  the handle on mobile), saved on the device and applied to account pickers.
- Receipt scanning with on-device Tesseract.js or Gemini API using the user's
  own API key. The local OCR engine is prepared when the form opens while
  online ("Siap offline" indicator), so later scans run offline; progress is
  honest per stage and a stuck read is stopped with a clear message.
  Scanned merchant/description text passes an anti-garble gate
  (dictionary, word structure, candidate voting): text that is not read
  with confidence is left empty with a warning instead of filling the
  form with garble.
- Local app lock with a choice of 6-digit PIN or smooth 3×3 pattern (minimum 4 dots, line follows finger),
  stored as a salted PBKDF2 hash with a cooldown after 5 failed attempts.
- Indonesian and English interfaces.
- A fixed recording currency, with converted views based on each
  transaction's historical exchange rate. Current intraday rates come from
  Coinbase (no API key, 5-minute cache), with daily open.er-api/currency-api/
  Frankfurter and offline fallbacks; the label shows the source and fetch or
  publication time.
- A locally hosted Material Symbols subset font loaded through the precache,
  so icons remain available without a CDN.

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

## Local development

Prerequisites: Node.js 20 or later and npm.

```bash
git clone https://github.com/DavidTimoteus/MyDuit.git
cd MyDuit
npm install
cp .env.example .env.local
npm run dev
```

Configure `.env.local` for the selected backend. For Supabase, set
`VITE_BACKEND=supabase`, `VITE_SUPABASE_URL`, and
`VITE_SUPABASE_ANON_KEY`. For Firestore, provide the Firebase configuration
and set `VITE_FIREBASE_DATABASE_ID` if the database is not `(default)`.

Main commands:

```bash
npm run check          # Tests, lint, and build
npm run build          # Build into dist/
npm run test:platform  # Read-only production Supabase checks
npm run deploy:cutover # Checks and Supabase production deployment
```

`npm run deploy:hosting` builds the Firestore variant and is not the Supabase
production deployment command.

## Documentation

- [Supabase migration design and status](docs/MIGRASI-SUPABASE.md)
- [Contribution guide](CONTRIBUTING.md)
- [Local icon font](public/fonts/README.md)

## Licence

This project is licensed under the [MIT Licence](LICENSE).
