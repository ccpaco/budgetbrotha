import Dexie, { type EntityTable } from "dexie";
import { today, addMonths, dueDate } from "./dates.js";

export type AccountType = "checking" | "savings" | "credit" | "cash";
export type TxType = "expense" | "income";
// Transactions can also move money between two accounts. Categories and bills only use TxType.
export type TransactionType = TxType | "transfer";

// All money values are stored as integer cents to avoid floating-point rounding.
export interface Account {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: number; // the amount edited on the Accounts page
  // Transactions dated on or before this day are already part of `openingBalance` (set when it is edited).
  balanceAsOf?: string;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  kind: TxType;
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
  const defaults: [string, TxType][] = [
    ["Groceries", "expense"],
    ["Dining Out", "expense"],
    ["Housing", "expense"],
    ["Utilities", "expense"],
    ["Transportation", "expense"],
    ["Entertainment", "expense"],
    ["Paycheck", "income"],
    ["Other Income", "income"],
  ];
  tx.table("categories").bulkAdd(defaults.map(([name, kind]) => ({ id: newId(), name, kind })));
});

export const newId = () => crypto.randomUUID();

// The effect on `accountId`. A transfer also credits `toAccountId` (see accountBalances).
export function signedAmount(t: Transaction): number {
  return t.type === "income" ? t.amount : -t.amount;
}

// Records every month a bill has come due since it last posted, catching up missed months.
// Runs in one read-write transaction so two open tabs can't both post the same month, and
// skips any month whose transaction already exists (ids are `${billId}:${YYYY-MM}`).
export async function postDueBills(): Promise<void> {
  const now = today();
  await db.transaction("rw", db.bills, db.transactions, async () => {
    for (const bill of await db.bills.toArray()) {
      if (!bill.active) continue;

      const due: Transaction[] = [];
      let month = addMonths(bill.lastPostedMonth, 1);
      while (dueDate(month, bill.dayOfMonth) <= now) {
        due.push({
          id: `${bill.id}:${month}`,
          date: dueDate(month, bill.dayOfMonth),
          type: bill.type,
          amount: bill.amount,
          accountId: bill.accountId,
          categoryId: bill.categoryId,
          description: bill.name,
          billId: bill.id,
        });
        month = addMonths(month, 1);
      }
      if (due.length === 0) continue;

      const existing = await db.transactions.bulkGet(due.map((t) => t.id));
      await db.transactions.bulkAdd(due.filter((_, i) => !existing[i]));
      await db.bills.update(bill.id, { lastPostedMonth: addMonths(month, -1) });
    }
  });
}

// Post due bills before any page runs its first query.
db.on("ready", postDueBills);

// Balance as shown on Home: the account's amount plus the transactions recorded after it was set.
// Editing the amount on the Accounts page re-bases it instead of being offset by old transactions.
export async function accountBalances(): Promise<Map<string, number>> {
  const [accounts, transactions] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);
  const balances = new Map(accounts.map((a) => [a.id, a.openingBalance]));
  const asOf = new Map(accounts.map((a) => [a.id, a.balanceAsOf ?? ""]));
  const apply = (accountId: string, date: string, delta: number) => {
    if (date <= (asOf.get(accountId) ?? "")) return;
    balances.set(accountId, (balances.get(accountId) ?? 0) + delta);
  };
  for (const t of transactions) {
    apply(t.accountId, t.date, signedAmount(t));
    if (t.type === "transfer" && t.toAccountId) apply(t.toAccountId, t.date, t.amount);
  }
  return balances;
}
