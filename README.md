# BudgetBrotha

A local-only budgeting PWA: plain HTML pages, TypeScript compiled with `tsc`, CSS, and Dexie.js over IndexedDB. No bundler, no backend. All data stays in the browser on your device.

## Run it locally

```
npm install        # also copies dexie.mjs into vendor/
npm run icons      # one-time: generates icons/icon-192.png and icon-512.png
npm run dev        # tsc --watch + static server on http://localhost:3000
```

Reload the browser after saving a file. The service worker is network-first, so a normal reload picks up changes.

## Test on an Android phone (USB)

1. Enable Developer options → USB debugging on the phone and plug it in.
2. `adb reverse tcp:3000 tcp:3000`
3. Open `http://localhost:3000` in Chrome on the phone. `localhost` counts as a secure context, so the service worker and (later) WebAuthn work.
4. Debug from the PC at `chrome://inspect`.

## Layout

| Path | Purpose |
| --- | --- |
| `*.html` | One page per screen. Each declares an import map so `import "dexie"` resolves to `vendor/dexie.mjs`. |
| `src/*.ts` | Page scripts plus `db.ts` (Dexie schema), `ui.ts` (shared helpers) and the Dexie-free `balances.ts`/`billing.ts`/`dates.ts` logic. Compiled to `js/`. |
| `tests/` | `node:test` suites for the pure logic (`npm test` builds, then runs them against `js/`). |
| `sw.js` | Service worker. Add new files to `APP_SHELL` and bump `CACHE`. |
| `scripts/` | Node helpers for dev, vendoring and icon generation. |

## Using the app

- **Start page and navigation.** The app opens on Transactions. The tab bar sits at the bottom of the window, and on a phone you can swipe left or right to move between tabs (`src/swipe.ts`).
- **Hide accounts.** The header button masks account balances on Home and Accounts. Transactions and monthly totals stay visible. The choice is remembered per device.
- **Account balances.** Accounts and Home show the same current balance: the last amount you entered plus only the transactions recorded since (`balanceAsOf` in `src/db.ts`; the math is in `src/balances.ts` and covered by `npm test`), so correcting an amount to match your bank doesn't get skewed by older transactions.
- **Credit cards and payments.** Credit cards get their own list on Accounts, with the total owed. A new card starts at 0 and goes negative as you charge it. Tap Pay next to a card, pick the account to pay from and an amount (it suggests the full balance), and the app records a transfer. Transfers aren't counted as income or spending, and the payment can be undone from the toast.
- **Categories and subcategories.** Purchase categories have two levels: a parent (Food) and subcategories under it (Groceries, Dining Out). Each subcategory has a budget type: Need, Want or Investment. On Transactions you pick the parent first, then optionally a subcategory filtered by it; a transaction stores the most specific one chosen. Home's spending summary rolls subcategories up into their parent. Income categories stay flat. Categories you made before this change appear as top-level categories, so nothing needs migrating (`src/categoryTree.ts`).
- **Collapsible cards.** Tap a card heading to fold it up; the state is remembered per page.

## Backup and restore

Everything lives in this browser's IndexedDB, which is gone if site data is cleared or the app is uninstalled. The **Backup & restore** card on Home handles this:

- **Download backup** saves every account, category, transaction and bill as one JSON file (`budgetbrotha-backup-YYYY-MM-DD.json`). Each export is checked against the restore validator, and you're warned if it wouldn't restore. The card shows when you last backed up and reminds you after 30 days.
- **Restore from backup** reads a file you pick, validates it (`src/backup.ts`, covered by `npm test`), and shows a preview with the export date and record counts. Restoring **replaces all data on this device**; nothing is merged. The preview offers a **Download my current data** button for a safety copy (`budgetbrotha-before-restore-YYYY-MM-DD.json`) before you confirm. It's a separate tap so the download finishes before the page reloads. The write is a single transaction, so a failed restore leaves your data as it was.
- The backup file is **not encrypted**. It holds your personal financial data in plain text, so keep it somewhere private.

Restore treats the file as untrusted input; the security checklist is in `features/backup-restore-plan.md`.

## Monthly bills

A bill is a rule (`bills` table) that posts an ordinary transaction each month. Create one on the Bills tab, or tick "Repeats monthly" when adding a transaction. Whenever the app opens, `postDueBills()` in `src/db.ts` records every month that has come due, catching up missed months. Posted transactions have ids like `<billId>:YYYY-MM`, so a month is never recorded twice. Editing a posted transaction changes only that month; editing the bill changes future months.

Money is stored as integer cents. Only indexed fields are listed in the Dexie schema, so non-indexed fields can be encrypted later without schema changes.
