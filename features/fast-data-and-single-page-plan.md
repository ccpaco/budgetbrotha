# Fast Data Access and Single-Page Navigation — Feature Plan

## Context
Every tab is a separate HTML page, so each tab change makes the browser show its page-load bar and parse Dexie (a 260 KB file) and the shared code again. A bigger problem shows up as data grows: Home, Accounts and Transactions each read the whole `transactions` table on every visit (balances in `accountBalances`, history in `transactions.ts`). Planned features (picking another month or year, a yearly income-vs-expenses summary) need queries that stay fast with years of data. This plan fixes the data access first, then moves the app to single-page navigation, keeping the stack minimal (no framework, no build step beyond `tsc`).

**Measured** (built-in browser on a PC, 50,000 transactions ≈ 10 years of heavy use; expect a mid-range phone to be roughly 3–5× slower):

| Query | Time |
|---|---|
| Read every transaction (what balances and history do today) | 226 ms |
| Every transaction, sorted by date | 200 ms |
| Newest 50 by the `date` index | 0 ms |
| One month by `date` range (~400 rows) | 2 ms |
| One year by `date` range (~5,000 rows) | 21 ms |
| One account since a date, `[accountId+date]` index | 4 ms |

## High-Level Architecture Decisions
- **Two phases that ship separately.** Phase 1 (data access) is useful on its own and is the one that keeps the app fast as data grows. Phase 2 (single page) removes the load bar and the repeated startup cost. Each phase lands in its own change.
- **Keep IndexedDB and Dexie.** The indexes Dexie already exposes are fast enough; no new storage layer.
- **No page reads the whole `transactions` table in normal use.** Every query goes through an index with a range or a limit. Reading everything is reserved for export and schema upgrades.
- **New compound indexes, in Dexie version 4:** `[accountId+date]` and `[toAccountId+date]` on `transactions`, so balances read only one account's rows after its snapshot date (transfers are counted on both accounts). `[date+id]` for paging history by date with a stable tie-break.
- **Balances keep the snapshot model** (`balanceAsOf` + transactions after it). Per account, query from the snapshot's date onward and filter that day by `createdAt` exactly as `computeBalances` does now. An account with no `balanceAsOf` still needs all of its own rows (indexed, but unbounded); see Open Questions.
- **History pages by date using the index ("keyset" paging).** It loads the newest 50, and "Show more" continues below the last row shown (date and id). It doesn't skip rows with an offset, which gets slower the deeper you go.
- **Month and year views query a `date` range and total in JavaScript.** One year is ~5,000 rows and ~21 ms, so the yearly summary needs no stored totals. Totals logic lives in pure modules (like `spending.ts`) so it can be unit-tested.
- **Single page with no framework:**
  - one `index.html` holds the shell (header, tab bar, toast);
  - each tab is a module exporting `mount(container)` and `unmount()`, loaded on demand with `import()` and kept after first load;
  - navigation is hash-based (`index.html#/transactions`) with the History API, so the Android back gesture works and the static server and service worker need no rewrites.
- **Views refresh themselves with Dexie's `liveQuery`**, which is built into Dexie, so it adds no dependency. Saving on one tab, or in another open window, updates Home's totals without a reload. A view only subscribes to the range it shows (this month, the visible history page).
- **Old page URLs keep working.** `transactions.html` and the others become tiny pages that redirect with `<meta http-equiv="refresh">` to the matching hash route, so bookmarks, installed shortcuts and anything cached keep working without inline script.
- **Security model unchanged:** strict CSP, Trusted Types and `el()`-only rendering. Hash routes are read only as fixed route names, never as markup or URLs to load.

## Alternatives Considered
- **Keep separate pages and prerender the tabs (Speculation Rules).** Switching would feel instant in Chrome/Edge, but other browsers would be unchanged, prerendered pages can show stale totals unless they listen for `prerenderingchange`, and it does nothing for full-table reads. Rejected in favor of the single-page shell.
- **Cross-document view transitions.** They smooth the change visually, but the browser still loads a whole page and still shows the load bar. Not enough on their own.
- **A framework (React, Vue, Svelte).** It brings a build pipeline and a larger download for what native modules, `<dialog>`, `el()` and `liveQuery` already cover. If templating by hand becomes painful, **Preact with htm (~5 KB, no build step)** is the fallback to evaluate.
- **Stored monthly totals (a rollup table updated on every write).** Not needed at the measured speeds (a year in ~21 ms), and every write path, bill posting and restore would have to keep it correct. Revisit only if multi-year views get slow on a real phone.
- **Paging history by offset.** Simpler, but it gets slower with depth and can skip or repeat rows when data changes between pages.

## Implementation Steps

### High Impact
- **Phase 1:** add Dexie version 4 with the new compound indexes. An upgrade that only adds indexes needs no data changes, but test it on a copy of the version 3 data (the category groups migration).
- **Phase 1:** rewrite `accountBalances` to query per account with `[accountId+date]` / `[toAccountId+date]` from each snapshot date. Keep `computeBalances` as the pure core and add tests proving the indexed result equals the full-table result, including same-day snapshots, transfers and accounts without `balanceAsOf`.
- **Phase 1:** change Transactions history to keyset paging on `[date+id]`, and the category and account name lookups to the small tables only.
- **Phase 2:** turn each page script into a view module. Move top-level setup (`initPage()`, listeners on fixed ids, top-level `await render()`) into `mount()`, and undo it in `unmount()` (remove listeners, close dialogs, stop `liveQuery` subscriptions).
- **Phase 2:** make element ids unique across views. Today several pages share `#form-message`, `#add-button`, `#submit-button`, `#delete-button` and `#page-message`. Prefix them per view, or scope lookups to the view's container.
- **Phase 2:** the router: parse the hash, mount or unmount views, sync the active tab, push history entries, and close any open `<dialog>` on back before leaving a view.

### Medium Impact
- **Phase 1:** a pure `periodTotals` helper (income, spending and by-category totals for a date range), so month and year views share one tested function.
- **Phase 1:** make the "is this account used" check in `accounts.ts` (a full scan on `toAccountId` today) use the new index.
- **Phase 2:** `liveQuery` subscriptions for Home (month range, balances), Transactions (the visible page) and Bills.
- **Phase 2:** swipe navigation switches views instead of pages; consider a short transform/opacity transition that honors `prefers-reduced-motion`.
- **Phase 2:** the remembered state that lives in `localStorage` now (collapsed cards, spending view, Hide accounts) keeps working per view.
- **Phase 2:** service worker app shell: one page plus the view modules; bump `CACHE`.
- **Phase 2:** update `tests/project.test.mjs`, which checks every page for CSP, viewport, nav and APP_SHELL entries, for the single-page layout.

### Low Impact
- **Phase 2:** turn the five old HTML files into `meta refresh` redirects, and point the manifest's `start_url` and `shortcuts` at hash routes.
- **Phase 2:** the first-visit redirect to Transactions (`bb-started` in `ui.ts`) becomes a route choice instead of `location.replace`.
- Update `architecture.md` and `quickstart.md`.
- Optional: ship `dexie.min.mjs` instead of `dexie.mjs` to cut the parse size on first load.

## Open Questions / Deferred
- **Accounts with no `balanceAsOf`** (older data, or never edited) still read all of their own rows. Option: on upgrade, set a snapshot by folding older transactions into the stored amount. That changes stored data, so decide before Phase 1 ships.
- **Month/year picker and yearly summary UI** — deferred to their own feature plan. This plan only makes sure their queries are cheap.
- **Real-phone measurement:** rerun the benchmark on a mid-range Android phone with 50,000 rows once Phase 1 lands, to confirm the 3–5× estimate and whether stored totals are ever needed.
- **Very large history lists** (scrolling back years in one session) may later need list virtualization; the 50-row pages are enough for now.
