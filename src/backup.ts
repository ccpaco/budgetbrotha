// Backup file format and the validator for restoring one. Pure and Dexie-free (type imports only) so it can be
// unit-tested with `npm test`. A backup file is untrusted input: see features/backup-restore-plan.md.
import type { Account, AccountType, Bill, Bucket, Category, CategoryGroup, Transaction, TransactionType, TxType } from "./db.js";
import { groupLegacyCategories, type LegacyCategory } from "./categoryTree.js";

export const BACKUP_APP = "BudgetBrotha";
// Format 2 added categoryGroups and replaced a category's parentId with groupId.
export const BACKUP_FORMAT = 2;
// Sized for MAX_RECORDS: 200,000 transactions take roughly 45 MB as compact JSON.
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
// ±$10B in cents.
export const MAX_CENTS = 1_000_000_000_000;
// Per-table record limits, so an oversized file can't freeze the app.
export const MAX_RECORDS = { accounts: 1000, categoryGroups: 1000, categories: 1000, transactions: 200_000, bills: 1000 } as const;
// Errors listed before the rest are summarized as "…and N more problems."
export const MAX_ERRORS = 20;

export interface BackupData {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  categories: Category[];
  transactions: Transaction[];
  bills: Bill[];
}

export interface BackupFile {
  app: typeof BACKUP_APP;
  format: number;
  exportedAt: string;
  data: BackupData;
}

export type BackupCounts = Record<keyof BackupData, number>;

export type BackupResult = { ok: true; backup: BackupFile; counts: BackupCounts } | { ok: false; errors: string[] };

const TABLES = ["accounts", "categoryGroups", "categories", "transactions", "bills"] as const;

// Copies an array of records without trusting its shape: export must not fail on odd stored data.
function copyRecords<T>(records: unknown): T[] {
  if (!Array.isArray(records)) return [];
  return records.map((r) => (r !== null && typeof r === "object" ? { ...r } : r) as T);
}

// Wraps the current data in the file format. Never fails: export must work even if stored data is odd.
export function createBackup(data: BackupData, exportedAt: string): BackupFile {
  const d = (data ?? {}) as Partial<BackupData>;
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    exportedAt,
    data: {
      accounts: copyRecords<Account>(d.accounts),
      categoryGroups: copyRecords<CategoryGroup>(d.categoryGroups),
      categories: copyRecords<Category>(d.categories),
      transactions: copyRecords<Transaction>(d.transactions),
      bills: copyRecords<Bill>(d.bills),
    },
  };
}

// The JSON text written to the file. Compact (no indentation): about 30% smaller, which matters for years of transactions.
export function serializeBackup(backup: BackupFile): string {
  return JSON.stringify(backup);
}

// e.g. "budgetbrotha-backup-2026-12-13.json", or with prefix "before-restore": "budgetbrotha-before-restore-2026-12-13.json".
export function backupFileName(exportedAt: string, prefix = "backup"): string {
  if (!/^[a-z-]+$/.test(prefix)) throw new Error("Backup file name prefix may only contain a-z and '-'.");
  const date = String(exportedAt).slice(0, 10);
  if (!isDate(date)) throw new Error("Backup file name needs a YYYY-MM-DD date.");
  return `budgetbrotha-${prefix}-${date}.json`;
}

// ---------------------------------------------------------------------------------------------------------------
// Value checks. Each takes an unknown value and says whether it is allowed.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSTED_ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{4}-\d{2})$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;
// The app's local stamp (nowStamp) or an ISO string in UTC (the legacy export used toISOString()).
const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?Z?$/;
// C0 controls except tab, DEL, and bidi embedding/override/isolate controls. Written as escapes: invisible
// characters in source are themselves a review hazard ("Trojan Source").
const BAD_CHARS = /[\u0000-\u0008\u000A-\u001F\u007F\u202A-\u202E\u2066-\u2069]/;
const MIN_YEAR = 1900;
const MAX_YEAR = 2200;

const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

function isMonth(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = MONTH.exec(v);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && month <= 12;
}

function isDate(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = DATE.exec(v);
  if (!m || !isMonth(`${m[1]}-${m[2]}`)) return false;
  const day = Number(m[3]);
  const daysInMonth = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return day >= 1 && day <= daysInMonth;
}

// Also accepts a bare YYYY-MM-DD: before balance snapshots carried a time, `balanceAsOf` was saved as today(),
// and the app still reads those values (balances.ts compares on the first 10 characters).
function isStamp(v: unknown): v is string {
  if (typeof v !== "string") return false;
  if (isDate(v)) return true;
  const m = STAMP.exec(v);
  return !!m && isDate(m[1]) && Number(m[2]) < 24 && Number(m[3]) < 60 && Number(m[4]) < 60;
}

const isTransactionId = (v: unknown): v is string => {
  if (isUuid(v)) return true;
  if (typeof v !== "string") return false;
  const m = POSTED_ID.exec(v);
  return !!m && isMonth(m[2]);
};

const isName = (v: unknown): v is string =>
  typeof v === "string" && v.length <= NAME_MAX && v.trim().length >= 1 && !BAD_CHARS.test(v);

const isDescription = (v: unknown): v is string =>
  typeof v === "string" && v.length <= DESCRIPTION_MAX && !BAD_CHARS.test(v);

const isAmount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= MAX_CENTS;

const isBalance = (v: unknown): v is number => Number.isSafeInteger(v) && Math.abs(v as number) <= MAX_CENTS;

const isDayOfMonth = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 31;

const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

const oneOf =
  <T extends string>(...values: T[]) =>
  (v: unknown): v is T =>
    typeof v === "string" && (values as string[]).includes(v);

const isAccountType = oneOf<AccountType>("checking", "savings", "credit", "cash");
const isTxType = oneOf<TxType>("expense", "income");
const isTransactionType = oneOf<TransactionType>("expense", "income", "transfer");
const isBucket = oneOf<Bucket>("need", "want", "investment");

// Fixed reasons. Error messages never include values from the file, only a location and one of these.
const R = {
  missing: "is missing",
  uuid: "must be an id in UUID format",
  txId: "must be an id in UUID format, or UUID:YYYY-MM for a bill payment",
  name: `must be text of 1 to ${NAME_MAX} characters without control or text-direction characters`,
  description: `must be text of up to ${DESCRIPTION_MAX} characters without control or text-direction characters`,
  amount: `must be a whole number of cents between 1 and ${MAX_CENTS}`,
  balance: `must be a whole number of cents between -${MAX_CENTS} and ${MAX_CENTS}`,
  date: `must be a real date written YYYY-MM-DD, in the years ${MIN_YEAR} to ${MAX_YEAR}`,
  month: `must be a month written YYYY-MM, in the years ${MIN_YEAR} to ${MAX_YEAR}`,
  stamp: "must be a date written YYYY-MM-DD, or a date and time written YYYY-MM-DDTHH:mm:ss",
  accountType: "must be one of checking, savings, credit, cash",
  txType: "must be expense or income",
  transactionType: "must be expense, income or transfer",
  bucket: "must be need, want or investment",
  dayOfMonth: "must be a whole number from 1 to 31",
  boolean: "must be true or false",
  duplicate: "duplicates the id of an earlier record",
  notObject: "must be an object",
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Problem collection.

class Problems {
  readonly list: string[] = [];
  total = 0;
  add(path: string, reason: string): void {
    this.total++;
    if (this.list.length < MAX_ERRORS) this.list.push(path ? `${path}: ${reason}` : reason);
  }
  result(): string[] {
    const extra = this.total - this.list.length;
    return extra > 0 ? [...this.list, `…and ${extra} more problem${extra === 1 ? "" : "s"}.`] : [...this.list];
  }
}

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

// Reads one field of an untrusted record. Only own properties count, so nothing is read through the prototype.
// Absent optional fields return undefined without a problem; anything present (including null) must pass `check`.
function field<T>(rec: Obj, key: string, path: string, p: Problems, check: (v: unknown) => v is T, reason: string, optional = false): T | undefined {
  if (!Object.hasOwn(rec, key)) {
    if (!optional) p.add(`${path}.${key}`, R.missing);
    return undefined;
  }
  const value = rec[key];
  if (!check(value)) {
    p.add(`${path}.${key}`, reason);
    return undefined;
  }
  return value;
}

// ---------------------------------------------------------------------------------------------------------------
// Record validators. Each builds a brand-new object literal from checked values; unknown fields are dropped and
// optional fields that are absent stay absent.

function trackId(ids: Set<string>, id: string | undefined, path: string, p: Problems): void {
  if (id === undefined) return;
  // Compare case-insensitively: UUIDs that differ only in case are the same id.
  const key = id.toLowerCase();
  if (ids.has(key)) p.add(`${path}.id`, R.duplicate);
  else ids.add(key);
}

function readAccount(rec: Obj, path: string, p: Problems, ids: Set<string>): Account {
  const id = field(rec, "id", path, p, isUuid, R.uuid);
  trackId(ids, id, path, p);
  const out = {
    id,
    name: field(rec, "name", path, p, isName, R.name),
    type: field(rec, "type", path, p, isAccountType, R.accountType),
    openingBalance: field(rec, "openingBalance", path, p, isBalance, R.balance),
    createdAt: field(rec, "createdAt", path, p, isStamp, R.stamp),
  } as Account;
  const balanceAsOf = field(rec, "balanceAsOf", path, p, isStamp, R.stamp, true);
  if (balanceAsOf !== undefined) out.balanceAsOf = balanceAsOf;
  return out;
}

function readCategoryGroup(rec: Obj, path: string, p: Problems, ids: Set<string>): CategoryGroup {
  const id = field(rec, "id", path, p, isUuid, R.uuid);
  trackId(ids, id, path, p);
  return {
    id,
    name: field(rec, "name", path, p, isName, R.name),
    kind: field(rec, "kind", path, p, isTxType, R.txType),
  } as CategoryGroup;
}

function readCategory(rec: Obj, path: string, p: Problems, ids: Set<string>): Category {
  const id = field(rec, "id", path, p, isUuid, R.uuid);
  trackId(ids, id, path, p);
  const out = {
    id,
    name: field(rec, "name", path, p, isName, R.name),
    kind: field(rec, "kind", path, p, isTxType, R.txType),
    groupId: field(rec, "groupId", path, p, isUuid, R.uuid),
  } as Category;
  const bucket = field(rec, "bucket", path, p, isBucket, R.bucket, true);
  if (bucket !== undefined) out.bucket = bucket;
  return out;
}

// A category from a format 0 or 1 file, which nested categories with parentId instead of using groups.
function readLegacyCategory(rec: Obj, path: string, p: Problems, ids: Set<string>): LegacyCategory {
  const id = field(rec, "id", path, p, isUuid, R.uuid);
  trackId(ids, id, path, p);
  const out = {
    id,
    name: field(rec, "name", path, p, isName, R.name),
    kind: field(rec, "kind", path, p, isTxType, R.txType),
  } as LegacyCategory;
  const parentId = field(rec, "parentId", path, p, isUuid, R.uuid, true);
  if (parentId !== undefined) out.parentId = parentId;
  const bucket = field(rec, "bucket", path, p, isBucket, R.bucket, true);
  if (bucket !== undefined) out.bucket = bucket;
  return out;
}

function readTransaction(rec: Obj, path: string, p: Problems, ids: Set<string>): Transaction {
  const id = field(rec, "id", path, p, isTransactionId, R.txId);
  trackId(ids, id, path, p);
  const out = {
    id,
    date: field(rec, "date", path, p, isDate, R.date),
    type: field(rec, "type", path, p, isTransactionType, R.transactionType),
    amount: field(rec, "amount", path, p, isAmount, R.amount),
    accountId: field(rec, "accountId", path, p, isUuid, R.uuid),
  } as Transaction;
  const toAccountId = field(rec, "toAccountId", path, p, isUuid, R.uuid, true);
  if (toAccountId !== undefined) out.toAccountId = toAccountId;
  else if (out.type === "transfer" && !Object.hasOwn(rec, "toAccountId")) p.add(`${path}.toAccountId`, "is required on a transfer");
  const categoryId = field(rec, "categoryId", path, p, isUuid, R.uuid, true);
  if (categoryId !== undefined) out.categoryId = categoryId;
  out.description = field(rec, "description", path, p, isDescription, R.description) as string;
  const billId = field(rec, "billId", path, p, isUuid, R.uuid, true);
  if (billId !== undefined) out.billId = billId;
  const createdAt = field(rec, "createdAt", path, p, isStamp, R.stamp, true);
  if (createdAt !== undefined) out.createdAt = createdAt;
  return out;
}

function readBill(rec: Obj, path: string, p: Problems, ids: Set<string>): Bill {
  const id = field(rec, "id", path, p, isUuid, R.uuid);
  trackId(ids, id, path, p);
  const out = {
    id,
    name: field(rec, "name", path, p, isName, R.name),
    type: field(rec, "type", path, p, isTxType, R.txType),
    amount: field(rec, "amount", path, p, isAmount, R.amount),
    accountId: field(rec, "accountId", path, p, isUuid, R.uuid),
  } as Bill;
  const categoryId = field(rec, "categoryId", path, p, isUuid, R.uuid, true);
  if (categoryId !== undefined) out.categoryId = categoryId;
  out.dayOfMonth = field(rec, "dayOfMonth", path, p, isDayOfMonth, R.dayOfMonth) as number;
  out.lastPostedMonth = field(rec, "lastPostedMonth", path, p, isMonth, R.month) as string;
  out.active = field(rec, "active", path, p, isBoolean, R.boolean) as boolean;
  return out;
}

function readTable<T>(name: string, rows: unknown[], p: Problems, read: (rec: Obj, path: string, p: Problems, ids: Set<string>) => T): T[] {
  const ids = new Set<string>();
  const out: T[] = [];
  rows.forEach((row, i) => {
    const path = `${name}[${i}]`;
    if (!isObject(row)) p.add(path, R.notObject);
    else out.push(read(row, path, p, ids));
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Integrity across records. Runs on the rebuilt records; fields that failed their own check are undefined and skipped.

// References match ids exactly, as IndexedDB does; duplicate ids were already rejected case-insensitively.
// The parent/subcategory rules of format 0 and 1 files, checked before the categories are converted into groups.
function checkLegacyCategories(legacy: LegacyCategory[], p: Problems): void {
  const categories = new Map<string, LegacyCategory>();
  for (const c of legacy) if (c.id !== undefined && !categories.has(c.id)) categories.set(c.id, c);

  legacy.forEach((c, i) => {
    const path = `categories[${i}]`;
    if (c.parentId === undefined) {
      if (c.bucket !== undefined) p.add(`${path}.bucket`, "is only allowed on a subcategory");
      return;
    }
    if (c.bucket === undefined) p.add(`${path}.bucket`, "is required on a subcategory");
    if (c.id !== undefined && c.parentId.toLowerCase() === c.id.toLowerCase()) {
      p.add(`${path}.parentId`, "can't be the category itself");
      return;
    }
    const parent = categories.get(c.parentId);
    if (!parent) p.add(`${path}.parentId`, "doesn't match any category in the file");
    else if (parent.parentId !== undefined) p.add(`${path}.parentId`, "must be a top-level category (subcategories are one level deep)");
    else if (parent.kind !== undefined && parent.kind !== "expense") p.add(`${path}.parentId`, "must be an expense category");
    if (c.kind !== undefined && c.kind !== "expense") p.add(`${path}.kind`, "must be expense for a subcategory");
  });
}

function checkReferences(data: BackupData, p: Problems): void {
  const accounts = new Set<string>();
  for (const a of data.accounts) if (a.id !== undefined) accounts.add(a.id);
  const groups = new Map<string, CategoryGroup>();
  for (const g of data.categoryGroups) if (g.id !== undefined && !groups.has(g.id)) groups.set(g.id, g);
  const categories = new Map<string, Category>();
  for (const c of data.categories) if (c.id !== undefined && !categories.has(c.id)) categories.set(c.id, c);

  data.categories.forEach((c, i) => {
    const path = `categories[${i}]`;
    if (c.bucket !== undefined && c.kind !== undefined && c.kind !== "expense") p.add(`${path}.bucket`, "is only allowed on an expense category");
    if (c.groupId === undefined) return;
    const group = groups.get(c.groupId);
    if (!group) p.add(`${path}.groupId`, "doesn't match any category group in the file");
    else if (c.kind !== undefined && group.kind !== undefined && group.kind !== c.kind) p.add(`${path}.groupId`, "must be a group of the same kind as the category");
  });

  const checkCategory = (path: string, categoryId: string | undefined, type: string | undefined) => {
    if (categoryId === undefined) return;
    const category = categories.get(categoryId);
    if (!category) p.add(`${path}.categoryId`, "doesn't match any category in the file");
    else if (type !== undefined && category.kind !== undefined && category.kind !== type) p.add(`${path}.categoryId`, "must be a category of the same kind as the type");
  };
  const checkAccount = (path: string, accountId: string | undefined) => {
    if (accountId !== undefined && !accounts.has(accountId)) p.add(path, "doesn't match any account in the file");
  };

  data.transactions.forEach((t, i) => {
    const path = `transactions[${i}]`;
    checkAccount(`${path}.accountId`, t.accountId);
    if (t.type === "transfer") {
      if (t.toAccountId !== undefined) {
        checkAccount(`${path}.toAccountId`, t.toAccountId);
        if (t.accountId !== undefined && t.toAccountId.toLowerCase() === t.accountId.toLowerCase()) p.add(`${path}.toAccountId`, "must be a different account from accountId");
      }
      if (t.categoryId !== undefined) p.add(`${path}.categoryId`, "isn't allowed on a transfer");
    } else {
      if (t.toAccountId !== undefined) p.add(`${path}.toAccountId`, "is only allowed on a transfer");
      checkCategory(path, t.categoryId, t.type);
    }
  });

  data.bills.forEach((b, i) => {
    const path = `bills[${i}]`;
    checkAccount(`${path}.accountId`, b.accountId);
    checkCategory(path, b.categoryId, b.type);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Parsing and format upgrades.

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

class ForbiddenKey extends Error {}

// Each step turns a file of format N into format N + 1. Steps only move values around; validation runs afterwards.
const upgrades: Record<number, (file: Obj) => Obj> = {
  // Format 0: the original Home export, with the tables at the top level and no `format`.
  0: (file) => ({
    app: file.app,
    format: 1,
    exportedAt: Object.hasOwn(file, "exportedAt") ? file.exportedAt : undefined,
    data: {
      accounts: Object.hasOwn(file, "accounts") ? file.accounts : undefined,
      categories: Object.hasOwn(file, "categories") ? file.categories : undefined,
      transactions: Object.hasOwn(file, "transactions") ? file.transactions : undefined,
      bills: Object.hasOwn(file, "bills") ? file.bills : undefined,
    },
  }),
  // Format 1 had no category groups. Its categories are converted after they pass the format 1 checks.
  1: (file) => {
    const data = isObject(file.data) ? file.data : undefined;
    return {
      app: file.app,
      format: 2,
      exportedAt: file.exportedAt,
      data: data && {
        accounts: Object.hasOwn(data, "accounts") ? data.accounts : undefined,
        categoryGroups: [],
        categories: Object.hasOwn(data, "categories") ? data.categories : undefined,
        transactions: Object.hasOwn(data, "transactions") ? data.transactions : undefined,
        bills: Object.hasOwn(data, "bills") ? data.bills : undefined,
      },
    };
  },
};

const fail = (...errors: string[]): BackupResult => ({ ok: false, errors });

// Parses and validates the text of a backup file. Returns freshly built, allowlisted records or a list of errors.
export function parseBackup(text: string): BackupResult {
  if (typeof text !== "string" || text.trim() === "") return fail("The file is empty.");
  if (text.length > MAX_BACKUP_BYTES) return fail("The file is too large to be a BudgetBrotha backup.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(text, (k, v) => {
      if (FORBIDDEN_KEYS.has(k)) throw new ForbiddenKey();
      return v;
    });
  } catch (e) {
    if (e instanceof ForbiddenKey) return fail("This file contains a field name that isn't allowed (__proto__, constructor or prototype).");
    return fail("This file isn't valid JSON.");
  }

  if (!isObject(parsed) || !Object.hasOwn(parsed, "app") || parsed.app !== BACKUP_APP) return fail("This isn't a BudgetBrotha backup file.");

  let format = 0;
  if (Object.hasOwn(parsed, "format")) {
    const f = parsed.format;
    if (!Number.isSafeInteger(f) || (f as number) < 0) return fail("format: must be a whole number of 0 or more");
    format = f as number;
  }
  if (format > BACKUP_FORMAT) return fail("This backup was made by a newer version of BudgetBrotha. Update the app, then try again.");

  const legacy = format < 2;
  let file: Obj = parsed;
  for (let f = format; f < BACKUP_FORMAT; f++) file = upgrades[f](file);

  const p = new Problems();
  if (!isStamp(file.exportedAt)) p.add("exportedAt", R.stamp);
  const data = file.data;
  if (!isObject(data)) {
    p.add("data", R.notObject);
    return fail(...p.result());
  }
  const rows = {} as Record<keyof BackupData, unknown[]>;
  for (const table of TABLES) {
    const value = Object.hasOwn(data, table) ? data[table] : undefined;
    if (!Array.isArray(value)) p.add(table, value === undefined ? R.missing : "must be a list");
    else if (value.length > MAX_RECORDS[table]) p.add(table, `has more than ${MAX_RECORDS[table]} records`);
    else rows[table] = value;
  }
  if (p.total > 0) return fail(...p.result());

  const accounts = readTable("accounts", rows.accounts, p, readAccount);
  let categoryGroups = readTable("categoryGroups", rows.categoryGroups, p, readCategoryGroup);
  let categories: Category[];
  const transactions = readTable("transactions", rows.transactions, p, readTransaction);
  const bills = readTable("bills", rows.bills, p, readBill);
  if (legacy) {
    const legacyCategories = readTable("categories", rows.categories, p, readLegacyCategory);
    checkLegacyCategories(legacyCategories, p);
    if (p.total > 0) return fail(...p.result());
    const used = new Set<string>();
    for (const r of [...transactions, ...bills]) if (r.categoryId !== undefined) used.add(r.categoryId);
    ({ groups: categoryGroups, categories } = groupLegacyCategories(legacyCategories, used, () => crypto.randomUUID()));
  } else {
    categories = readTable("categories", rows.categories, p, readCategory);
  }
  const clean: BackupData = { accounts, categoryGroups, categories, transactions, bills };
  checkReferences(clean, p);
  if (p.total > 0) return fail(...p.result());

  return {
    ok: true,
    backup: { app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: file.exportedAt as string, data: clean },
    counts: {
      accounts: clean.accounts.length,
      categoryGroups: clean.categoryGroups.length,
      categories: clean.categories.length,
      transactions: clean.transactions.length,
      bills: clean.bills.length,
    },
  };
}
