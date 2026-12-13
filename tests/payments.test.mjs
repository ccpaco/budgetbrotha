import { test } from "node:test";
import assert from "node:assert/strict";
import { amountOwed, cardPayment } from "../js/payments.js";
import { computeBalances } from "../js/balances.js";

const account = (id, type, openingBalance) => ({ id, name: id, type, openingBalance, createdAt: "" });

test("amountOwed is the size of a negative balance and zero otherwise", () => {
  assert.equal(amountOwed(-30000), 30000);
  assert.equal(amountOwed(0), 0);
  assert.equal(amountOwed(2500), 0); // card in credit: nothing owed
});

test("cardPayment builds a transfer from the paying account to the card", () => {
  const t = cardPayment({ id: "p1", date: "2026-12-01", fromAccountId: "chk", cardId: "visa", cardName: "Visa", amount: 5000, createdAt: "stamp" });
  assert.deepEqual(t, {
    id: "p1",
    date: "2026-12-01",
    type: "transfer",
    amount: 5000,
    accountId: "chk",
    toAccountId: "visa",
    description: "Payment to Visa",
    createdAt: "stamp",
  });
});

test("paying the full amount owed zeroes the card and reduces the paying account", () => {
  const accounts = [account("chk", "checking", 100000), account("visa", "credit", -30000)];
  const payment = cardPayment({ id: "p1", date: "2026-12-01", fromAccountId: "chk", cardId: "visa", cardName: "Visa", amount: amountOwed(-30000), createdAt: "stamp" });
  const balances = computeBalances(accounts, [payment]);
  assert.equal(balances.get("visa"), 0);
  assert.equal(balances.get("chk"), 70000);
});

test("a partial payment leaves the rest owed", () => {
  const accounts = [account("chk", "checking", 100000), account("visa", "credit", -30000)];
  const payment = cardPayment({ id: "p1", date: "2026-12-01", fromAccountId: "chk", cardId: "visa", cardName: "Visa", amount: 10000, createdAt: "stamp" });
  assert.equal(computeBalances(accounts, [payment]).get("visa"), -20000);
});
