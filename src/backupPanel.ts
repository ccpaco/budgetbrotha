// The "Backup & restore" card on Home. A restore file is untrusted input (see features/backup-restore-plan.md):
// it is size-checked before reading, validated by parseBackup, previewed, and only written after the user confirms.
import { db, exportData, replaceAllData, postDueBills } from "./db.js";
import { createBackup, serializeBackup, backupFileName, parseBackup, MAX_BACKUP_BYTES, type BackupCounts, type BackupFile } from "./backup.js";
import { nowStamp, today } from "./dates.js";
import { $, el, formatDate, scrollToForm } from "./ui.js";

const LAST_BACKUP_KEY = "bb-last-backup";
// One-shot flag so the page reloaded after a restore can say what was restored.
const RESTORED_KEY = "bb-restored";
const REMIND_AFTER_DAYS = 30;

// The validated backup waiting for the user to confirm. Only parseBackup's freshly built records are kept, never the raw file.
let pending: { backup: BackupFile; counts: BackupCounts } | null = null;
let busy = false;

const card = () => $("#backup-card");
const fileInput = () => $<HTMLInputElement>("#backup-file");
const preview = () => $("#restore-preview");

// Status messages go to a polite live region, errors to an alert region, so screen readers announce both.
function showStatus(text: string): void {
  $("#backup-error").replaceChildren();
  $("#backup-message").textContent = text;
}

// Imported text only ever reaches the page through textContent (el), so a hostile file can't inject markup.
function showError(text: string, details: string[] = []): void {
  $("#backup-message").textContent = "";
  // parseBackup already caps its list and summarises the rest, so it is shown as returned.
  const list = el("ul", { className: "backup-errors" }, ...details.map((msg) => el("li", {}, msg)));
  $("#backup-error").replaceChildren(el("p", {}, text), ...(details.length ? [list] : []));
}

function setBusy(next: boolean): void {
  busy = next;
  for (const id of ["#backup-download", "#backup-restore", "#restore-safety-download", "#restore-confirm", "#restore-cancel"]) {
    $<HTMLButtonElement>(id).disabled = next;
  }
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function describeCounts(counts: BackupCounts): string {
  return [
    plural(counts.accounts, "account", "accounts"),
    plural(counts.categories, "category", "categories"),
    plural(counts.transactions, "transaction", "transactions"),
    plural(counts.bills, "bill", "bills"),
  ].join(", ");
}

// --- Last-backup status and reminder ---

function readLastBackup(): string | null {
  try {
    const stamp = localStorage.getItem(LAST_BACKUP_KEY);
    // Anything that isn't a date stamp (hand-edited storage) is treated as "never".
    return stamp && /^\d{4}-\d{2}-\d{2}T/.test(stamp) ? stamp : null;
  } catch {
    return null;
  }
}

function rememberBackup(stamp: string): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, stamp);
  } catch {
    // Storage unavailable: the backup still downloaded, the reminder just won't know about it.
  }
}

// Whole days between two YYYY-MM-DD dates, counted in UTC so daylight-saving changes don't shift the result.
function daysBetween(from: string, to: string): number {
  const utc = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

async function renderStatus(): Promise<void> {
  const last = readLastBackup();
  $("#backup-status").textContent = last ? `Last backup: ${formatDate(last.slice(0, 10))}` : "No backup yet.";

  // Only nag people who have something to lose: a fresh install holds just the default categories.
  const [accounts, transactions] = await Promise.all([db.accounts.count(), db.transactions.count()]);
  const stale = !last || daysBetween(last.slice(0, 10), today()) > REMIND_AFTER_DAYS;
  $("#backup-reminder").hidden = !(accounts + transactions > 0 && stale);
}

// --- Download ---

// Some browsers only start the download for an anchor that is in the document, and they start it
// asynchronously, so the blob URL has to outlive the click.
function downloadText(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = el("a", { href: url, download: fileName, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Exports everything and downloads it. Each export is run back through the validator, so a backup that
// would not restore is still saved (it is better than nothing) but the user is told. Returns the first problem, if any.
async function downloadBackup(prefix?: string): Promise<{ stamp: string; fileName: string; problem?: string }> {
  const stamp = nowStamp();
  const text = serializeBackup(createBackup(await exportData(), stamp));
  const check = parseBackup(text);
  const fileName = backupFileName(stamp, prefix);
  downloadText(text, fileName);
  return { stamp, fileName, problem: check.ok ? undefined : check.errors[0] };
}

async function onDownload(): Promise<void> {
  if (busy) return;
  setBusy(true);
  try {
    const { stamp, fileName, problem } = await downloadBackup();
    rememberBackup(stamp);
    if (problem) showError(`Backup downloaded, but it may not restore correctly: ${problem}`);
    else showStatus(`Backup downloaded as ${fileName}. It isn't encrypted, so keep it somewhere private.`);
    await renderStatus();
  } catch (err) {
    showError(`Couldn't create the backup: ${errorText(err)}`);
  } finally {
    setBusy(false);
  }
}

// --- Restore: pick, validate, preview, confirm ---

function hidePreview(): void {
  pending = null;
  preview().hidden = true;
}

// Whether there is anything to lose. A fresh install still holds the default categories; those are cheap to
// lose, but anything at all is offered a safety copy before it is replaced.
async function hasData(): Promise<boolean> {
  const counted = await Promise.all([db.accounts.count(), db.categories.count(), db.transactions.count(), db.bills.count()]);
  return counted.some((n) => n > 0);
}

async function showPreview(backup: BackupFile, counts: BackupCounts): Promise<void> {
  pending = { backup, counts };
  $("#restore-summary").textContent = `Backup from ${formatDate(backup.exportedAt.slice(0, 10))}: ${describeCounts(counts)}.`;
  // The safety copy is a separate tap rather than part of the restore: a download started from a click
  // finishes on its own time, and starting one just before the page reloads loses its file name on Android.
  $("#restore-safety-message").textContent = "";
  $("#restore-safety").hidden = !(await hasData());
  preview().hidden = false;
  // Focus moves to the preview (tabindex="-1" in the markup) so screen readers read what is about to happen.
  preview().focus();
}

async function onFilePicked(): Promise<void> {
  const file = fileInput().files?.[0];
  // Clear the input so picking the same file again still fires "change". The File object stays usable.
  fileInput().value = "";
  if (!file || busy) return;
  hidePreview();

  // Checked before reading anything. The name, extension and MIME type are only hints and aren't trusted.
  if (file.size === 0) return showError("This file is empty, so it can't be restored.");
  if (file.size > MAX_BACKUP_BYTES) {
    return showError(`This file is larger than ${MAX_BACKUP_BYTES / (1024 * 1024)} MB, too big to be a BudgetBrotha backup.`);
  }

  let text: string;
  try {
    text = await file.text();
  } catch {
    return showError("This file couldn't be read.");
  }

  const result = parseBackup(text);
  if (!result.ok) return showError("This file can't be restored.", result.errors);
  showStatus("");
  await showPreview(result.backup, result.counts);
}

async function onSafetyDownload(): Promise<void> {
  if (busy || !pending) return;
  setBusy(true);
  const message = $("#restore-safety-message");
  try {
    const { stamp, fileName, problem } = await downloadBackup("before-restore");
    rememberBackup(stamp);
    message.textContent = problem
      ? `Downloaded as ${fileName}, but it may not restore correctly: ${problem}`
      : `Downloaded as ${fileName}. Once it has saved, you can replace your data.`;
  } catch (err) {
    message.textContent = `Couldn't download your current data: ${errorText(err)}`;
  } finally {
    setBusy(false);
  }
}

async function onConfirmRestore(): Promise<void> {
  if (busy || !pending) return;
  const { backup, counts } = pending;
  setBusy(true);
  try {
    // One all-or-nothing transaction: if it throws, the current data is untouched.
    await replaceAllData(backup.data);
    // Bills in the backup may have months due since it was made.
    await postDueBills();

    try {
      sessionStorage.setItem(RESTORED_KEY, `Restored ${describeCounts(counts)} from the backup of ${formatDate(backup.exportedAt.slice(0, 10))}.`);
    } catch {
      // The reloaded page just won't show the confirmation.
    }
    showStatus("Restored. Reloading…");
    location.reload();
  } catch (err) {
    showError(`The restore failed and your data was not changed: ${errorText(err)}`);
    setBusy(false);
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// After the reload that follows a restore, say what happened and bring the card into view.
function showRestoredMessage(): void {
  let message: string | null = null;
  try {
    message = sessionStorage.getItem(RESTORED_KEY);
    sessionStorage.removeItem(RESTORED_KEY);
  } catch {
    return;
  }
  if (!message) return;
  showStatus(message);
  // The card may be folded up; open it so the message can be seen.
  if (card().classList.contains("collapsed")) card().querySelector<HTMLButtonElement>(".collapse-toggle")?.click();
  scrollToForm(card());
}

export function initBackupPanel(): void {
  $("#backup-download").addEventListener("click", onDownload);
  $("#backup-restore").addEventListener("click", () => {
    if (!busy) fileInput().click();
  });
  fileInput().addEventListener("change", onFilePicked);
  $("#restore-safety-download").addEventListener("click", onSafetyDownload);
  $("#restore-confirm").addEventListener("click", onConfirmRestore);
  $("#restore-cancel").addEventListener("click", () => {
    if (busy) return;
    hidePreview();
    showStatus("Restore cancelled. Nothing was changed.");
    $("#backup-restore").focus();
  });
  showRestoredMessage();
  renderStatus();
}
