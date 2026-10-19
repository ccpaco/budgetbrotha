import Dexie, { type EntityTable } from "dexie";

export type AccountType = "checking" | "savings" | "credit" | "cash";
export type TxType = "expense" | "income";

// All money values are stored as integer cents to avoid floating-point rounding.
export interface Account {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: number;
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
  type: TxType;
  amount: number; // always positive; `type` decides the sign
  accountId: string;
  categoryId?: string;
  description: string;
}

export const db = new Dexie("BudgetBrotha") as Dexie & {
  accounts: EntityTable<Account, "id">;
  categories: EntityTable<Category, "id">;
  transactions: EntityTable<Transaction, "id">;
};

// Only indexed fields are listed here. Keep this list small: when encryption is added,
// indexed fields stay readable and everything else gets encrypted.
db.version(1).stores({
  accounts: "id, name",
  categories: "id, name, kind",
  transactions: "id, date, accountId, categoryId",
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

export function signedAmount(t: Transaction): number {
  return t.type === "income" ? t.amount : -t.amount;
}

export async function accountBalances(): Promise<Map<string, number>> {
  const [accounts, transactions] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);
  const balances = new Map(accounts.map((a) => [a.id, a.openingBalance]));
  for (const t of transactions) {
    balances.set(t.accountId, (balances.get(t.accountId) ?? 0) + signedAmount(t));
  }
  return balances;
}
