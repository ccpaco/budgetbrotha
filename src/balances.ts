// Pure balance math, kept free of Dexie so it can be unit-tested with `npm test`.
import type { Account, Transaction } from "./db.js";

// The effect on `accountId`. A transfer also credits `toAccountId` (see computeBalances).
export function signedAmount(t: Transaction): number {
  return t.type === "income" ? t.amount : -t.amount;
}

// Whether a transaction is newer than the balance snapshot an account was last set to.
// `balanceAsOf` is a local timestamp; on that same day, only transactions recorded after the
// snapshot count (earlier ones are already in the amount the user typed).
function isAfterSnapshot(t: Transaction, balanceAsOf: string | undefined): boolean {
  if (!balanceAsOf) return true;
  const day = balanceAsOf.slice(0, 10);
  if (t.date !== day) return t.date > day;
  return (t.createdAt ?? "") > balanceAsOf;
}

// Balance as shown on Home: the account's amount plus the transactions recorded after it was set.
// Editing the amount on the Accounts page re-bases it instead of being offset by old transactions.
export function computeBalances(accounts: Account[], transactions: Transaction[]): Map<string, number> {
  const balances = new Map(accounts.map((a) => [a.id, a.openingBalance]));
  const asOf = new Map(accounts.map((a) => [a.id, a.balanceAsOf]));
  const apply = (accountId: string, t: Transaction, delta: number) => {
    if (isAfterSnapshot(t, asOf.get(accountId))) balances.set(accountId, (balances.get(accountId) ?? 0) + delta);
  };
  for (const t of transactions) {
    apply(t.accountId, t, signedAmount(t));
    if (t.type === "transfer" && t.toAccountId) apply(t.toAccountId, t, t.amount);
  }
  return balances;
}
