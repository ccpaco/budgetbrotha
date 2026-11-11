// Pure monthly-bill math, kept free of Dexie so it can be unit-tested with `npm test`.
import type { Bill, Transaction } from "./db.js";
import { addMonths, dueDate } from "./dates.js";

// Every month `bill` has come due since it last posted, up to and including `now` (YYYY-MM-DD), as the
// ordinary transactions to record, plus the month the bill is then posted up to. Ids are
// `${billId}:${YYYY-MM}` so a month can never be recorded twice.
export function dueTransactions(
  bill: Bill,
  now: string,
  createdAt: string,
): { due: Transaction[]; lastPostedMonth: string } {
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
      createdAt,
    });
    month = addMonths(month, 1);
  }
  return { due, lastPostedMonth: addMonths(month, -1) };
}
