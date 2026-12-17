import Dexie, { type EntityTable } from "dexie";
import { today, nowStamp, monthOf } from "./dates.js";
import { dueTransactions } from "./billing.js";
import { computeBalances } from "./balances.js";
import type { BackupData } from "./backup.js";
import { groupLegacyCategories, type LegacyCategory } from "./categoryTree.js";

export { signedAmount } from "./balances.js";

export type AccountType = "checking" | "savings" | "credit" | "cash";
export type TxType = "expense" | "income";
// How essential a purchase category's spending is.
export type Bucket = "need" | "want" | "investment";
// Transactions can also move money between two accounts. Categories and bills only use TxType.
export type TransactionType = TxType | "transfer";

// All money values are stored as integer cents to avoid floating-point rounding.
export interface Account {
  id: string;
  name: string;
  type: AccountType;
  // The balance as of `balanceAsOf` (the amount typed on the Accounts page). The current balance is this plus
  // the transactions recorded since: see computeBalances. Not renamed to avoid migrating stored data.
  openingBalance: number;
  // Local timestamp (see nowStamp) of the last edit to `openingBalance`. Transactions recorded before
  // it are already part of that amount; unset means every transaction counts.
  balanceAsOf?: string;
  createdAt: string;
}

// A group only organizes categories (Food holds Groceries and Dining Out). Transactions and bills point at
// categories, never at groups, and groups don't nest.
export interface CategoryGroup {
  id: string;
  name: string;
  kind: TxType;
}

export interface Category {
  id: string;
  name: string;
  kind: TxType;
  groupId: string; // always a group of the same kind
  bucket?: Bucket; // optional, purchase (expense) categories only
}

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: TransactionType;
  amount: number; // always positive; `type` decides the sign
  accountId: string; // the account charged, credited, or (for a transfer) money leaves
  toAccountId?: string; // transfers only: the account the money goes to
  categoryId?: string;
  description: string;
  billId?: string; // set when the transaction was posted by a monthly bill
  createdAt?: string; // local timestamp (see nowStamp) of when it was recorded; absent on older data
}

// A monthly bill is a rule; each month it posts an ordinary Transaction.
export interface Bill {
  id: string;
  name: string;
  type: TxType;
  amount: number;
  accountId: string;
  categoryId?: string;
  dayOfMonth: number; // 1–31, clamped to the month's last day
  lastPostedMonth: string; // YYYY-MM, newest month already posted
  active: boolean;
}

export const db = new Dexie("BudgetBrotha") as Dexie & {
  accounts: EntityTable<Account, "id">;
  categories: EntityTable<Category, "id">;
  categoryGroups: EntityTable<CategoryGroup, "id">;
  transactions: EntityTable<Transaction, "id">;
  bills: EntityTable<Bill, "id">;
};

// Only indexed fields are listed here. Keep this list small: when encryption is added,
// indexed fields stay readable and everything else gets encrypted.
db.version(1).stores({
  accounts: "id, name",
  categories: "id, name, kind",
  transactions: "id, date, accountId, categoryId",
});

db.version(2).stores({
  transactions: "id, date, accountId, categoryId, billId",
  bills: "id, accountId, categoryId",
});

// Version 3 replaced parent categories with groups: each old parent that had subcategories becomes a group
// holding them, and every other category goes into a "General" group of its kind. See groupLegacyCategories.
db.version(3)
  .stores({ categoryGroups: "id, name, kind" })
  .upgrade(async (tx) => {
    const [legacy, transactions, bills] = await Promise.all([
      tx.table<LegacyCategory>("categories").toArray(),
      tx.table<Transaction>("transactions").toArray(),
      tx.table<Bill>("bills").toArray(),
    ]);
    const used = new Set<string>();
    for (const r of [...transactions, ...bills]) if (r.categoryId) used.add(r.categoryId);
    const { groups, categories } = groupLegacyCategories(legacy, used, newId);
    await tx.table("categories").clear();
    await tx.table("categories").bulkAdd(categories);
    await tx.table("categoryGroups").bulkAdd(groups);
  });

db.on("populate", (tx) => {
  // Starter groups and their categories. Every category sits in a group of its own kind.
  const starter: [TxType, string, [string, Bucket?][]][] = [
    ["expense", "Food", [["Groceries", "need"], ["Dining Out", "want"]]],
    ["expense", "Housing", [["Rent or Mortgage", "need"], ["Utilities", "need"]]],
    ["expense", "Transportation", [["Fuel", "need"], ["Maintenance", "need"]]],
    ["expense", "Entertainment", [["Streaming", "want"], ["Events", "want"]]],
    ["expense", "Savings & Investing", [["Retirement", "investment"], ["Brokerage", "investment"]]],
    ["income", "Income", [["Paycheck"], ["Other Income"]]],
  ];
  const groups: CategoryGroup[] = [];
  const categories: Category[] = [];
  for (const [kind, groupName, members] of starter) {
    const groupId = newId();
    groups.push({ id: groupId, name: groupName, kind });
    for (const [name, bucket] of members) categories.push({ id: newId(), name, kind, groupId, ...(bucket ? { bucket } : {}) });
  }
  tx.table("categoryGroups").bulkAdd(groups);
  tx.table("categories").bulkAdd(categories);

  // Starter accounts, bills and one transaction, so a fresh install shows how the pieces fit together.
  // Everything here is ordinary data the user can edit or delete.
  const categoryId = (name: string) => categories.find((c) => c.name === name)?.id;
  const date = today();
  const createdAt = nowStamp();
  const checking: Account = { id: newId(), name: "Checking", type: "checking", openingBalance: 50000, createdAt: new Date().toISOString() };
  // The card starts at zero; the ice cream purchase below brings it to -$50.
  const card: Account = { id: newId(), name: "Credit Card", type: "credit", openingBalance: 0, createdAt: new Date().toISOString() };
  tx.table("accounts").bulkAdd([checking, card]);

  // Bills first post next month (lastPostedMonth = this month), so the starting balances stay as shown.
  const bill = (name: string, amount: number): Bill => ({
    id: newId(),
    name,
    type: "expense",
    amount,
    accountId: checking.id,
    categoryId: categoryId("Utilities"),
    dayOfMonth: 1,
    lastPostedMonth: monthOf(date),
    active: true,
  });
  tx.table("bills").bulkAdd([bill("Phone", 7500), bill("Internet", 10000)]);

  const iceCream: Transaction = {
    id: newId(),
    date,
    type: "expense",
    amount: 5000,
    accountId: card.id,
    categoryId: categoryId("Dining Out"),
    description: "A lot of ice cream",
    createdAt,
  };
  tx.table("transactions").add(iceCream);
});

export const newId = () => crypto.randomUUID();

// Records every month a bill has come due since it last posted, catching up missed months.
// Runs in one read-write transaction so two open tabs can't both post the same month, and
// skips any month whose transaction already exists (ids are `${billId}:${YYYY-MM}`).
export async function postDueBills(): Promise<void> {
  const now = today();
  const createdAt = nowStamp();
  await db.transaction("rw", db.bills, db.transactions, async () => {
    for (const bill of await db.bills.toArray()) {
      if (!bill.active) continue;

      const { due, lastPostedMonth } = dueTransactions(bill, now, createdAt);
      if (due.length === 0) continue;

      const existing = await db.transactions.bulkGet(due.map((t) => t.id));
      await db.transactions.bulkAdd(due.filter((_, i) => !existing[i]));
      await db.bills.update(bill.id, { lastPostedMonth });
    }
  });
}

// Post due bills before any page runs its first query.
db.on("ready", postDueBills);

export async function accountBalances(): Promise<Map<string, number>> {
  const [accounts, transactions] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);
  return computeBalances(accounts, transactions);
}

// Every table, read inside one read-only transaction so the backup is a consistent snapshot even if
// another tab writes (or a bill posts) part way through.
export async function exportData(): Promise<BackupData> {
  return db.transaction("r", [db.accounts, db.categoryGroups, db.categories, db.transactions, db.bills], async () => {
    const [accounts, categoryGroups, categories, transactions, bills] = await Promise.all([
      db.accounts.toArray(),
      db.categoryGroups.toArray(),
      db.categories.toArray(),
      db.transactions.toArray(),
      db.bills.toArray(),
    ]);
    return { accounts, categoryGroups, categories, transactions, bills };
  });
}

// Restore: swaps every table for the backup's records in one read-write transaction. If anything fails
// (a quota error, a duplicate key) Dexie aborts the whole transaction, so the existing data is left untouched.
export async function replaceAllData(data: BackupData): Promise<void> {
  await db.transaction("rw", [db.accounts, db.categoryGroups, db.categories, db.transactions, db.bills], async () => {
    await Promise.all([db.accounts.clear(), db.categoryGroups.clear(), db.categories.clear(), db.transactions.clear(), db.bills.clear()]);
    await db.accounts.bulkAdd(data.accounts);
    await db.categoryGroups.bulkAdd(data.categoryGroups);
    await db.categories.bulkAdd(data.categories);
    await db.transactions.bulkAdd(data.transactions);
    await db.bills.bulkAdd(data.bills);
  });
}
