import { test } from "node:test";
import assert from "node:assert/strict";
import {
  categoryIndex,
  parentCategories,
  subcategoriesOf,
  categoryPath,
  parentOf,
  splitSelection,
  flatOptions,
} from "../js/categoryTree.js";

const cat = (id, name, kind = "expense", extra = {}) => ({ id, name, kind, ...extra });
const categories = [
  cat("food", "Food"),
  cat("groc", "Groceries", "expense", { parentId: "food", bucket: "need" }),
  cat("dine", "Dining Out", "expense", { parentId: "food", bucket: "want" }),
  cat("fun", "Entertainment"),
  cat("pay", "Paycheck", "income"),
];
const index = categoryIndex(categories);

test("parentCategories lists top-level categories of one kind, sorted by name", () => {
  assert.deepEqual(parentCategories(categories, "expense").map((c) => c.id), ["fun", "food"]);
  assert.deepEqual(parentCategories(categories, "income").map((c) => c.id), ["pay"]);
});

test("subcategoriesOf lists a parent's children sorted by name", () => {
  assert.deepEqual(subcategoriesOf(categories, "food").map((c) => c.id), ["dine", "groc"]);
  assert.deepEqual(subcategoriesOf(categories, "fun"), []);
});

test("a subcategory whose parent was deleted is treated as top-level", () => {
  const orphaned = [cat("x", "Stray", "expense", { parentId: "gone", bucket: "want" })];
  assert.deepEqual(parentCategories(orphaned, "expense").map((c) => c.id), ["x"]);
  assert.equal(categoryPath(categoryIndex(orphaned), "x"), "Stray");
});

test("categoryPath joins parent and subcategory and is undefined for unknown ids", () => {
  assert.equal(categoryPath(index, "groc"), "Food › Groceries");
  assert.equal(categoryPath(index, "food"), "Food");
  assert.equal(categoryPath(index, "nope"), undefined);
  assert.equal(categoryPath(index, undefined), undefined);
});

test("parentOf rolls a subcategory up to its parent and leaves parents alone", () => {
  assert.equal(parentOf(index, "groc").id, "food");
  assert.equal(parentOf(index, "food").id, "food");
  assert.equal(parentOf(index, "nope"), undefined);
});

test("splitSelection fills the parent and subcategory selects from a stored categoryId", () => {
  assert.deepEqual(splitSelection(index, "groc"), { parentId: "food", subId: "groc" });
  assert.deepEqual(splitSelection(index, "food"), { parentId: "food", subId: "" });
  assert.deepEqual(splitSelection(index, undefined), { parentId: "", subId: "" });
  assert.deepEqual(splitSelection(index, "deleted"), { parentId: "", subId: "" });
});

test("flatOptions lists each parent followed by its subcategories", () => {
  assert.deepEqual(flatOptions(categories, "expense"), [
    { id: "fun", label: "Entertainment" },
    { id: "food", label: "Food" },
    { id: "dine", label: "Food › Dining Out" },
    { id: "groc", label: "Food › Groceries" },
  ]);
});
