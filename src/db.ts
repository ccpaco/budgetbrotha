import Dexie, { type EntityTable } from "dexie";
import { today, nowStamp } from "./dates.js";
import { dueTransactions } from "./billing.js";
import { computeBalances } from "./balances.js";
import type { BackupData } from "./backup.js";

export { signedAmount } from "./balances.js";

export type AccountType = "checking" | "savings" | "credit" | "cash";
export type TxType = "expense" | "income";
// How essential a subcategory's spending is.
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

export interface Category {
  id: string;
  name: string;
  kind: TxType;
  parentId?: string; // set on a subcategory; expense categories only, and only one level deep
  bucket?: Bucket; // set on every subcategory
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

db.on("populate", (tx) => {
  // Expense parents with their subcategories, then flat income categories.
  const expenses: [string, [string, Bucket][]][] = [
    ["Food", [["Groceries", "need"], ["Dining Out", "want"]]],
    ["Housing", [["Rent or Mortgage", "need"], ["Utilities", "need"]]],
    ["Transportation", [["Fuel", "need"], ["Maintenance", "need"]]],
    ["Entertainment", [["Streaming", "want"], ["Events", "want"]]],
    ["Savings & Investing", [["Retirement", "investment"], ["Brokerage", "investment"]]],
  ];
  const categories: Category[] = [];
  for (const [parent, subs] of expenses) {
    const parentId = newId();
    categories.push({ id: parentId, name: parent, kind: "expense" });
    for (const [name, bucket] of subs) categories.push({ id: newId(), name, kind: "expense", parentId, bucket });
  }
  for (const name of ["Paycheck", "Other Income"]) categories.push({ id: newId(), name, kind: "income" });
  tx.table("categories").bulkAdd(categories);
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
  return db.transaction("r", db.accounts, db.categories, db.transactions, db.bills, async () => {
    const [accounts, categories, transactions, bills] = await Promise.all([
      db.accounts.toArray(),
      db.categories.toArray(),
      db.transactions.toArray(),
      db.bills.toArray(),
    ]);
    return { accounts, categories, transactions, bills };
  });
}

// Restore: swaps every table for the backup's records in one read-write transaction. If anything fails
// (a quota error, a duplicate key) Dexie aborts the whole transaction, so the existing data is left untouched.
export async function replaceAllData(data: BackupData): Promise<void> {
  await db.transaction("rw", db.accounts, db.categories, db.transactions, db.bills, async () => {
    await Promise.all([db.accounts.clear(), db.categories.clear(), db.transactions.clear(), db.bills.clear()]);
    await db.accounts.bulkAdd(data.accounts);
    await db.categories.bulkAdd(data.categories);
    await db.transactions.bulkAdd(data.transactions);
    await db.bills.bulkAdd(data.bills);
  });
}
