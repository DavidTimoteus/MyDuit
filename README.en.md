<div align="center">

# MyDuit

**Record personal finances in seconds — offline first, no bank login,
and every analysis figure can be audited.**

[Open the app](https://myduit001.web.app) ·
[Bahasa Indonesia](README.md) ·
[Privacy](https://myduit001.web.app/privacy.html) ·
[Terms](https://myduit001.web.app/terms.html)

[![CI](https://github.com/DavidTimoteus/MyDuit/actions/workflows/ci-check.yml/badge.svg)](https://github.com/DavidTimoteus/MyDuit/actions/workflows/ci-check.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-green.svg)](LICENSE)

<img src="docs/assets/myduit-statistik.png" alt="MyDuit Statistics tab in demo mode: Position, Cash Flow, Resilience, and Debt Burden cards" width="640">

<sub>Demo mode. Example figures, not user data.</sub>

</div>

| | |
| --- | --- |
| ✍️ **Quick entry** | One line `coffee 15k gopay`, receipt scan, or CSV import |
| 📴 **Offline first** | Data stays on the device, uploads when online |
| 🔍 **Auditable** | Every figure has a formula, components, source, period |
| 🏦 **No bank login** | Manual recording, unlimited accounts |

> [!NOTE]
> MyDuit analysis is education from recorded data — not personal financial
> advice, not an official score, and with no product/investment recommendations.

## Contents

- [How to use](#how-to-use)
- [Features](#features)
- [Financial analysis](#financial-analysis)
- [Security and privacy](#security-and-privacy)
- [Status and limitations](#status-and-limitations)
- [For developers](#for-developers)
- [Licence](#licence)

## How to use

1. Open the [app](https://myduit001.web.app), sign in with Google.
2. Add accounts and categories, or use the built-in categories.
3. Record manually, via Quick Add, receipt scan, or CSV statement import.
4. Set monthly budgets; watch Safe-to-Spend on the Accounts screen.
5. Record debts, instalments, and receivables with their payments.
6. Open Statistics; tap **Formula & components** on any analysis card.
7. Back up data as JSON from the Data Backup menu at any time.

## Features

| Area | Included |
| --- | --- |
| **Recording** | Income, expenses, transfers; one-line Quick Add; OCR receipt scan; CSV statement import |
| **Accounts & budgets** | Zero-based budgets + rollover, Safe-to-Spend + daily allowance, balance reconciliation, reorderable cards |
| **Debts & receivables** | Instalments, partial payments, instalment discounts, receivables with funding source + date given, optional due dates |
| **Sync** | Visible status indicator, outbox queue, manual conflict page, data checks |
| **Reports & data** | PDF reports, JSON backup export/import, delete data/account |
| **Interface** | White-pastel neumorphism theme with flat pastel green accents, no gradients, solid neumorphic shadows (central color tokens, AA text contrast), Indonesian + English, currency conversion, local icons without CDN |

<details>
<summary><strong>Recording details: Quick Add, OCR, CSV import</strong></summary>

### Quick Add

Type one line in the Transactions tab, e.g. `coffee 15k gopay`. A local parser
(no AI, works offline) fills a preview of type, amount, account, category,
description, and date for review before saving.

- No automatic saving. Ambiguous input — two amounts, no account named —
  is left blank with a warning.
- An explicit category beats keyword guessing:
  `bakpao dompet jajan 5000` lands in the Jajan category when it exists.
- When that exact category does not exist, an Indonesian+English synonym
  dictionary finds the closest user category. Ties are left blank.
- Text shared from other apps (share target) lands in the same field for review.
- After saving, the remaining budget for that category this month is shown
  when a budget exists. The toast offers Undo.
- Up to 12 favourite chips; they only fill the preview, never save by
  themselves. Stored locally per device per user, never synced, removed on
  sign-out.

### Receipt scan (OCR)

- Tesseract.js on device, or Gemini API with the user's own key.
- The local engine is prepared while online; later scans work offline.
- Text that is not read confidently is left blank with a warning — no garble.
- Maths validation: items + tax/service − discounts/vouchers are checked
  against the printed total (Rp100 tolerance). Differences are highlighted
  with a message; amounts are never changed silently and saving is not blocked.

### CSV statement import

- Generic CSV in the Data Backup menu; PDF statements are not supported.
- Files are read locally on the device, never uploaded anywhere.
- Separator, bank header/footer, and column mapping are reviewed in preview.
  Indonesian and international amount/date formats are recognised.
- Failed rows and duplicates are flagged and excluded by default. Transfers
  between your own accounts can be marked to skip.
- Manual category or local keyword rules. Before/after balances are shown;
  imports that would end negative are blocked.
- Limits: 2 MB and 500 rows per import.

</details>

<details>
<summary><strong>Budget, debt, and sync details</strong></summary>

### Budgets and safe-to-spend

- **Unallocated** = recorded real income this month (loans/receivable repayments excluded) − total budget limits.
  Rollover is excluded here; the result can be negative and is never
  invented from balances.
- **Rollover**: each category's remaining availability shifts to next month,
  chained up to 12 months while a budget exists every month. Overspending
  reduces next month; a skipped month starts clean.
- **Safe-to-Spend** on the Accounts screen: one figure, a daily allowance
  on top of budgets, component breakdown, next-month obligations estimate,
  and nearest bills strip. Receivables shown separately.
- **Reconciliation**: enter the real balance in the account edit modal to see
  the difference. Data changes only via the Save button.

### Debts, instalments, receivables

- Settled items can be hidden from the main list.
- Partial payments, settlement, and instalment discounts are supported.
- A new receivable requires a funding account with sufficient balance;
  the balance is deducted exactly once. Editing an old receivable never
  deducts again.
- Date given may be in the past, never in the future. The list shows date +
  age; correcting the date moves the uniquely matching disbursement
  transaction without deducting again.
- Non-instalment due dates are optional: blank shows "No due date" and is
  never marked overdue.

### Sync and conflicts

- Visible status indicator: synced, syncing, N waiting, offline, failed,
  or conflict. State derives from the real queue.
- Sync runs on app open, focus/visibility return, periodically while visible,
  back online, and immediately after recording.
- Wide random delay only for coming back online — the one trigger that can
  fire en masse. Cursor-based delta pulls; failures back off.
  Queue sends in batches of at most 100 operations.
- Conflicts are never auto-deleted. A dedicated page explains the server
  reason and offers my version or the server version.
- Data checks: duplicates, uncategorised transactions, sync conflicts.

</details>

## Financial analysis

Statistics tab: **Position · Cash Flow · Resilience · Debt Burden**, plus
descriptive insights. Data coverage is always shown. No healthy/wasteful verdicts.

### Three flow classes

| Class | Contents | Savings rate |
| --- | --- | --- |
| Consumption | Everyday living expenses | Included |
| Balance sheet | Debt principal, receivables, incoming loans, own transfers | Excluded |
| Financial costs | Detected interest/fees/penalties | Included |

<details>
<summary><strong>Exact definition and reference for every figure</strong></summary>

| Figure | Definition | Reference |
| --- | --- | --- |
| Net worth | Active account balances + receivables − debts/instalments | — |
| 6-month position trend | Estimate rolled back from today's position using true flows each month | — |
| Savings rate | (True recorded income − consumption − costs) / true recorded income; 3/6/12 full-month trend, current month separate | No verdict |
| Income baseline | 25th percentile of true income over the last 6 full months | Irregular income practice |
| Certain obligations | Scheduled instalments/debts due this month + next month | Recorded schedule |
| Emergency fund | (Balances − this month's obligations) / (average essential spending over 3 full months + routine instalments/obligations per month); essential markers editable, local per device | OJK education range 3–6x single, 6–12x with dependants |
| Instalment ratio | Monthly instalments / average true income over 3 full months; consumptive split when detected | OJK education ceiling 30% — not a target |
| On-time bills | Payment date vs the due date of the period it pays, own debts only, last 6 months | Recorded data |
| Days without new debt | Days since the last recorded new debt | Recorded data |
| Daily average | True spending (consumption + costs) / days elapsed; debt/receivable flows separate | — |
| Safe-to-spend | Balances − obligations to month end − budget reserve outside those obligations; daily allowance = safe-to-spend / days left, on top of budgets | — |

Definition notes:

- Called "recorded income" because the data does not know gross vs net.
- Interest merged into an instalment without a separate record cannot be
  split; recorded instalment payments enter the balance sheet as-is.
- Assets outside accounts and unrecorded debts enter no figure.
- Anti-double-count safe-to-spend: only obligation-category budgets
  (bills/instalments/debt/rent) count as overlapping this month's
  obligations; other budgets are reserved in full. Components show in the
  panel breakdown.
- Statistics and zero-based use the same true-flow definition: loans and
  receivable repayments are not free income; debt payments are not spending.
- Past-due receivables are shown separately in Position with no invented
  deduction; paying more than the billed debt amount counts as a financial cost.

</details>

## Security and privacy

- **Production backend**: Supabase Auth (Google) + PostgreSQL Row Level
  Security per user. Firebase Hosting only serves the app files.
- **No bank login**. CSV import is read locally, never uploaded.
- **Data can leave with you**: JSON export/backup, delete data/account.
  Data is not sold.
- **Local app lock**: 6-digit PIN or 3×3 pattern, salted PBKDF2 hash,
  lockout after 5 wrong attempts.
- Details: [privacy policy](https://myduit001.web.app/privacy.html) ·
  [terms of service](https://myduit001.web.app/terms.html).

> [!WARNING]
> Per-device local storage does not sync: Quick Add favourites, essential
> category markers, account order, CSV keyword rules, and the user's own
> Gemini OCR key.

## Status and limitations

| Area | State |
| --- | --- |
| Production | Supabase + Firebase Hosting, not yet open to the mass public |
| Firestore variant | Testing and private download releases |
| Unfinished | Real two-device conflict test; two real user JWT RLS test |

- Analysis is only as good as the recorded data.
- Position trend is an estimate; manual balance corrections are not captured.
- The analysis panel reads at most 1,000 transactions from the last 12 months.
- Analysis figures are education, not any institution's official score.

## For developers

<details>
<summary><strong>Technology, structure, and architecture</strong></summary>

| Area | Technology |
| --- | --- |
| Interface | React 19, Vite 6, Tailwind CSS v4 |
| PWA | vite-plugin-pwa, Workbox |
| Backend | Supabase Auth, PostgreSQL, RLS, RPC |
| Local | IndexedDB, outbox queue |
| Hosting | Firebase Hosting |
| OCR | Tesseract.js, optional Gemini API |
| Reports | Chart.js, jsPDF, SheetJS |

```mermaid
flowchart LR
  A[Device<br>IndexedDB + outbox] -->|online: batches of max 100 ops| B[Supabase<br>Auth + PostgreSQL RLS]
  B -->|cursor delta| A
  C[Firebase Hosting] -->|app files| A
```

```text
desktop/       Electron wrapper for Windows
mobile/twa/    Android Trusted Web Activity wrapper
public/        Icons, local fonts, privacy, terms
src/           React application code
supabase/      PostgreSQL migrations, RLS, RPC, schema tests
docs/          Design and migration status
scripts/       Helper scripts
services/      Companion services (e.g. Python OCR)
```

</details>

<details>
<summary><strong>Local run, testing, deployment, rollback</strong></summary>

Prerequisites: Node.js 20+ and npm.

```bash
git clone https://github.com/DavidTimoteus/MyDuit.git
cd MyDuit
npm install
cp .env.example .env.local
npm run dev
```

Fill `.env.local` for your backend: Supabase uses `VITE_BACKEND=supabase`,
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Firestore uses the Firebase
config and `VITE_FIREBASE_DATABASE_ID` when not `(default)`.
Secrets are never committed to the repo.

| Command | Purpose |
| --- | --- |
| `npm run check` | Tests, lint, build |
| `npm run build` | Build to `dist/` |
| `npm run test:platform` | Check production Supabase without writing data |
| `npm run deploy:cutover` | Deploy production Supabase |
| `npm run deploy:hosting` | Firestore variant — not production deployment |

Before deploying: compare the live version with the repo build, ensure
`.env.local` is complete, verify the live bundle hash equals local `dist/`.
If live has features missing from the repo, stop — do not overwrite.

**Rollback**: clean worktree from the return-point commit, copy complete
`.env.local`, build, ensure the bundle name exactly matches the return-point
live bundle (different hash = stop), redeploy `deploy:cutover`, verify
root 200 + bundle + demo without page errors + CSP/HSTS, then remove the
worktree and env copy. The analysis package uses no migration, so rollback
does not touch user data.

</details>

More documentation:
[Supabase migration](docs/MIGRASI-SUPABASE.md) ·
[contributing](CONTRIBUTING.md) ·
[local icon font](public/fonts/README.md)

## Licence

[MIT](LICENSE)
