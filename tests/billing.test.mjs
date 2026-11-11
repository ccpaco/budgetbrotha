import { test } from "node:test";
import assert from "node:assert/strict";
import { dueTransactions } from "../js/billing.js";

const bill = (overrides = {}) => ({
  id: "b1",
  name: "Rent",
  type: "expense",
  amount: 150000,
  accountId: "chk",
  categoryId: "housing",
  dayOfMonth: 15,
  lastPostedMonth: "2026-08",
  active: true,
  ...overrides,
});

test("posts each month that has come due, catching up missed ones", () => {
  const { due, lastPostedMonth } = dueTransactions(bill(), "2026-11-20", "stamp");
  assert.deepEqual(due.map((t) => t.date), ["2026-09-15", "2026-10-15", "2026-11-15"]);
  assert.equal(lastPostedMonth, "2026-11");
});

test("ids are billId:YYYY-MM so a month is never recorded twice", () => {
  const { due } = dueTransactions(bill(), "2026-10-15", "stamp");
  assert.deepEqual(due.map((t) => t.id), ["b1:2026-09", "b1:2026-10"]);
});

test("a month is not posted before its due day", () => {
  const { due, lastPostedMonth } = dueTransactions(bill({ lastPostedMonth: "2026-10" }), "2026-11-14", "stamp");
  assert.deepEqual(due, []);
  assert.equal(lastPostedMonth, "2026-10");
});

test("the due day itself counts as due", () => {
  const { due } = dueTransactions(bill({ lastPostedMonth: "2026-10" }), "2026-11-15", "stamp");
  assert.equal(due.length, 1);
});

test("the 31st clamps to the last day of shorter months", () => {
  const { due } = dueTransactions(bill({ dayOfMonth: 31, lastPostedMonth: "2027-01" }), "2027-04-30", "stamp");
  assert.deepEqual(due.map((t) => t.date), ["2027-02-28", "2027-03-31", "2027-04-30"]);
});

test("catching up works across a year boundary", () => {
  const { due, lastPostedMonth } = dueTransactions(bill({ lastPostedMonth: "2026-11" }), "2027-01-20", "stamp");
  assert.deepEqual(due.map((t) => t.date), ["2026-12-15", "2027-01-15"]);
  assert.equal(lastPostedMonth, "2027-01");
});

test("posted transactions copy the bill and are stamped with createdAt", () => {
  const { due } = dueTransactions(bill({ lastPostedMonth: "2026-10" }), "2026-11-15", "2026-11-15T08:00:00.000");
  assert.deepEqual(due[0], {
    id: "b1:2026-11",
    date: "2026-11-15",
    type: "expense",
    amount: 150000,
    accountId: "chk",
    categoryId: "housing",
    description: "Rent",
    billId: "b1",
    createdAt: "2026-11-15T08:00:00.000",
  });
});
