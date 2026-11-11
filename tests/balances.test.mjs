// Run with `npm test`. Tests the compiled output in js/, so no extra dependencies are needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBalances } from "../js/balances.js";

const account = (id, openingBalance, balanceAsOf) => ({ id, name: id, type: "checking", openingBalance, createdAt: "", balanceAsOf });
const tx = (id, date, type, amount, accountId, extra = {}) => ({ id, date, type, amount, accountId, description: "", ...extra });
const balanceOf = (accounts, transactions, id) => computeBalances(accounts, transactions).get(id);

test("with no snapshot every transaction counts", () => {
  const txs = [tx("a", "2026-01-01", "income", 5000, "chk"), tx("b", "2026-01-02", "expense", 1200, "chk")];
  assert.equal(balanceOf([account("chk", 10000)], txs, "chk"), 13800);
});

test("transactions before the snapshot day are already in the amount", () => {
  const txs = [tx("a", "2026-11-09", "expense", 5000, "chk"), tx("b", "2026-11-11", "expense", 1000, "chk")];
  assert.equal(balanceOf([account("chk", 100000, "2026-11-10T15:00:00.000")], txs, "chk"), 99000);
});

test("same day: entered before the snapshot is skipped, entered after is counted", () => {
  const asOf = "2026-11-10T15:00:00.000";
  const before = tx("a", "2026-11-10", "expense", 5000, "chk", { createdAt: "2026-11-10T09:00:00.000" });
  const after = tx("b", "2026-11-10", "expense", 1000, "chk", { createdAt: "2026-11-10T16:30:00.000" });
  assert.equal(balanceOf([account("chk", 100000, asOf)], [before, after], "chk"), 99000);
});

test("same-day transactions with no createdAt (older data) count as already included", () => {
  const txs = [tx("a", "2026-11-10", "expense", 5000, "chk")];
  assert.equal(balanceOf([account("chk", 100000, "2026-11-10T15:00:00.000")], txs, "chk"), 100000);
});

test("a transfer pays down a credit card and leaves the total unchanged", () => {
  const accounts = [account("chk", 100000), { ...account("card", 0), type: "credit" }];
  const txs = [
    tx("a", "2026-10-01", "expense", 30000, "card"),
    tx("b", "2026-10-02", "transfer", 30000, "chk", { toAccountId: "card" }),
  ];
  const balances = computeBalances(accounts, txs);
  assert.equal(balances.get("card"), 0);
  assert.equal(balances.get("chk"), 70000);
});

test("each side of a transfer uses its own account's snapshot", () => {
  const accounts = [account("chk", 100000, "2026-11-10T15:00:00.000"), account("sav", 0)];
  const txs = [tx("a", "2026-11-09", "transfer", 2000, "chk", { toAccountId: "sav" })];
  const balances = computeBalances(accounts, txs);
  assert.equal(balances.get("chk"), 100000); // already inside the edited amount
  assert.equal(balances.get("sav"), 2000);
});
