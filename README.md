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
| `src/*.ts` | Page scripts plus `db.ts` (Dexie schema) and `ui.ts` (shared helpers). Compiled to `js/`. |
| `sw.js` | Service worker. Add new files to `APP_SHELL` and bump `CACHE`. |
| `scripts/` | Node helpers for dev, vendoring and icon generation. |

## Monthly bills

A bill is a rule (`bills` table) that posts an ordinary transaction each month. Create one on the Bills tab, or tick "Repeats monthly" when adding a transaction. Whenever the app opens, `postDueBills()` in `src/db.ts` records every month that has come due, catching up missed months. Posted transactions have ids like `<billId>:YYYY-MM`, so a month is never recorded twice. Editing a posted transaction changes only that month; editing the bill changes future months.

Money is stored as integer cents. Only indexed fields are listed in the Dexie schema, so non-indexed fields can be encrypted later without schema changes.
