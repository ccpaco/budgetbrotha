# Backup and Restore — Feature Plan

## Context
All data lives in IndexedDB, which is wiped if the user clears site data, uninstalls the PWA, or the browser evicts it. There is no backend, so the only durable copy has to be a file outside the browser's storage that the user keeps. A backup file is also the safety net that makes future Dexie schema migrations less risky. Because a restore reads a file the user picked, which may have been edited or come from someone else, the import is handled as untrusted input and security is the top priority.

## High-Level Architecture Decisions
- **Keep IndexedDB/Dexie as the live database.** Add JSON export and import of every table instead of moving to a different store.
- **One versioned file format.** The file is `{ app: "BudgetBrotha", format, exportedAt, data: { accounts, categories, transactions, bills } }`. `format` lets old backups be upgraded on import. Files from the earlier Home "Export backup" button (tables at the top level, no `format`) are read as format 0 and upgraded.
- **Restore replaces everything rather than merging.** Merging raises conflict questions (which copy of an edited record wins) that a personal backup doesn't need.
- **Validation is a pure, Dexie-free module (`src/backup.ts`).** It is covered by `npm test` with hostile sample files. It returns either brand-new, allowlisted objects or a list of errors.
- **The write is one all-or-nothing Dexie transaction.** It clears the tables then bulk-adds, so a failed restore rolls back and leaves the existing data untouched.
- **Content Security Policy on every page** (a `<meta>` tag, since the app may be hosted where response headers can't be set):
  - `script-src 'self'`, plus a SHA-256 hash for the single inline import map;
  - no `unsafe-inline` or `unsafe-eval`, and `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`;
  - Trusted Types enforcement, so string-to-HTML sinks are blocked by the browser even if a future change adds one.
- **UI lives in a "Backup & restore" card on Home.** It has Download, Restore (pick a file, preview, then confirm) and a last-backup reminder.

## Security Measures (the checklist this feature must meet)
1. **Before reading:** reject files over 64 MB (sized for 200,000 transactions as compact JSON) or empty files using `file.size`. The file name, `accept` and `file.type` are treated as hints only.
2. **Parsing:** only `JSON.parse`, with no `eval`, `Function` or `import()`. Parse errors show a generic message, and errors never echo file contents (they name paths like `transactions[12].amount`).
3. **Prototype pollution:** reject the keys `__proto__`, `constructor` and `prototype` anywhere in the file. Records are rebuilt field by field and the parsed objects are never spread or `Object.assign`ed. Unknown fields are dropped.
4. **Types and ranges:**
   - amounts are safe integers within ±$10B, and positive where required;
   - dates are real `YYYY-MM-DD` calendar dates, and months are `YYYY-MM`;
   - timestamps match the app's formats;
   - enum fields hold allowed values only;
   - ids are UUIDs, plus the `uuid:YYYY-MM` form used for posted bills;
   - `dayOfMonth` is 1–31 and `active` is a boolean.
5. **Strings:** names are 1–100 characters and descriptions up to 500. Control characters and bidi-override characters are rejected. The forms get matching `maxlength` so the app never creates data its own restore would refuse.
6. **Counts:** per-table record limits stop oversized files from freezing the app.
7. **Integrity across records:**
   - every reference (account, to-account, category, parent category) resolves;
   - transfers have two different accounts and no category;
   - category kind matches transaction type;
   - subcategories sit under a top-level expense category and have a budget type;
   - no duplicate ids.
8. **Display:** imported strings only ever reach the page through `textContent` (the existing `el()` helper). A project test fails the build if `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function` appear in `src/`, or if pages carry inline handlers or styles.
9. **Write:** the user sees a preview with record counts and export date. Confirmation is required before anything changes. A safety backup of the current data is downloaded first, then the restore runs as one transaction.
10. **Export self-check:** each export is run back through the validator, so the user is warned if a backup would not restore.

## Alternatives Considered
- **A JSON file shipped with the app as the database.** Rejected: a PWA can't write to its own served files, and they're cleared along with site data.
- **Origin Private File System.** Rejected: it's cleared together with IndexedDB.
- **File System Access API with a persistent handle to a user file.** Deferred: it isn't available on Android Chrome, the main target.
- **Cloud sync.** Rejected: it breaks the local-only, no-backend design.
- **Merge on import.** Rejected for now: conflict resolution isn't worth it for personal backups.
- **A schema library such as zod.** Rejected: there's no bundler and the app avoids runtime dependencies. A hand-written allowlist validator is small and fully tested.
- **Encrypting backups with a password (Web Crypto).** Deferred, see below.

## Implementation Steps

### High Impact
- Write `src/backup.ts`, the format, validator and sanitizer, together with `tests/backup.test.mjs` (round-trip plus hostile files).
- Add the Content Security Policy and Trusted Types to every page, and add the project tests that keep them and the banned-sink rule enforced.
- Add `exportData()` (one read transaction) and `replaceAllData()` (one read-write transaction) to `src/db.ts`.

### Medium Impact
- Build the Backup & restore card on Home: download, file picker with size check, preview and confirm, safety backup, and a reload after restore.
- Add `maxlength` to every text input to match the validator's limits.

### Low Impact
- Add a last-backup reminder (localStorage) in the card.
- Add the new scripts to `sw.js` and bump the cache name, update the README, and browser-verify on the mobile viewport.

## Open Questions / Deferred
- **Optional password-encrypted backups** (PBKDF2 and AES-GCM). If the password is lost, the backup is unrecoverable.
- **Response headers** such as `frame-ancestors`, `X-Content-Type-Options` and `Referrer-Policy`. These need a host that sets headers; a `<meta>` CSP can't do `frame-ancestors`.
- **Merge-style import, and CSV export** (which would need formula-injection escaping).
