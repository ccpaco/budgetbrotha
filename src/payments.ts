// Pure credit-card payment helpers, kept free of Dexie so they can be unit-tested with `npm test`.
import type { Transaction } from "./db.js";
import { DESCRIPTION_MAX } from "./backup.js";

// What is owed on a card whose balance is `balance` (negative means debt). Zero when it is paid off or in credit.
export function amountOwed(balance: number): number {
  return balance < 0 ? -balance : 0;
}

// Paying a card is a transfer from the paying account to the card, so it brings the card's balance up
// toward zero without counting as income or spending.
export function cardPayment(payment: {
  id: string;
  date: string;
  fromAccountId: string;
  cardId: string;
  cardName: string;
  amount: number;
  createdAt: string;
}): Transaction {
  return {
    id: payment.id,
    date: payment.date,
    type: "transfer",
    amount: payment.amount,
    accountId: payment.fromAccountId,
    toAccountId: payment.cardId,
    // Card names are capped at NAME_MAX, but older data may not be, so the description is held to the limit a restore accepts.
    description: `Payment to ${payment.cardName}`.slice(0, DESCRIPTION_MAX),
    createdAt: payment.createdAt,
  };
}
