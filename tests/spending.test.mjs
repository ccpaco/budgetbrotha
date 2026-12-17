import { test } from "node:test";
import assert from "node:assert/strict";
import { spendingByCategory, foldSmallest, OTHER_KEY, MAX_SLICES } from "../js/spending.js";
import { categoryIndex, groupIndex } from "../js/categoryTree.js";

const groups = groupIndex([
  { id: "food", name: "Food", kind: "expense" },
  { id: "fun", name: "Fun", kind: "expense" },
]);
const categories = categoryIndex([
  { id: "groc", name: "Groceries", kind: "expense", groupId: "food" },
  { id: "dine", name: "Dining Out", kind: "expense", groupId: "food" },
  { id: "other1", name: "Other", kind: "expense", groupId: "food" },
  { id: "other2", name: "Other", kind: "expense", groupId: "fun" },
]);
const tx = (amount, categoryId, type = "expense") => ({ id: String(Math.random()), date: "2026-12-01", type, amount, accountId: "a", categoryId, description: "" });

test("spending is totalled per category, not per group, largest first", () => {
  const items = spendingByCategory([tx(500, "groc"), tx(300, "dine"), tx(200, "groc")], categories, groups);
  assert.deepEqual(items, [
    { key: "groc", label: "Groceries", cents: 700 },
    { key: "dine", label: "Dining Out", cents: 300 },
  ]);
});

test("income and transfers are left out, and missing or deleted categories are Uncategorized", () => {
  const items = spendingByCategory([tx(100, undefined), tx(50, "gone"), tx(999, "groc", "income"), tx(999, undefined, "transfer")], categories, groups);
  assert.deepEqual(items, [{ key: "", label: "Uncategorized", cents: 150 }]);
});

test("two categories with the same name are told apart by their group", () => {
  const labels = spendingByCategory([tx(100, "other1"), tx(50, "other2"), tx(10, "groc")], categories, groups).map((i) => i.label);
  assert.deepEqual(labels, ["Food › Other", "Fun › Other", "Groceries"]);
});

test("foldSmallest keeps the largest slices and folds the rest into Other", () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ key: `c${i}`, label: `C${i}`, cents: 100 - i }));
  const folded = foldSmallest(items);
  assert.equal(folded.length, MAX_SLICES);
  assert.deepEqual(folded.at(-1), { key: OTHER_KEY, label: "Other (3)", cents: 93 + 92 + 91, folded: items.slice(7) });
  assert.equal(folded.reduce((s, i) => s + i.cents, 0), items.reduce((s, i) => s + i.cents, 0));
  assert.equal(foldSmallest(items.slice(0, MAX_SLICES)).length, MAX_SLICES);
});
