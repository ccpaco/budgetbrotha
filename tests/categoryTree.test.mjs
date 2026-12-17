import { test } from "node:test";
import assert from "node:assert/strict";
import {
  UNGROUPED,
  categoryIndex,
  groupIndex,
  groupsOf,
  categoriesIn,
  ungroupedCategories,
  categoryPath,
  groupedOptions,
  groupLegacyCategories,
} from "../js/categoryTree.js";

const group = (id, name, kind = "expense") => ({ id, name, kind });
const cat = (id, name, groupId, kind = "expense", extra = {}) => ({ id, name, kind, groupId, ...extra });

const groups = [group("food", "Food"), group("fun", "Entertainment"), group("work", "Work", "income")];
const categories = [
  cat("groc", "Groceries", "food", "expense", { bucket: "need" }),
  cat("dine", "Dining Out", "food", "expense", { bucket: "want" }),
  cat("stream", "Streaming", "fun"),
  cat("pay", "Paycheck", "work", "income"),
];
const cats = categoryIndex(categories);
const grps = groupIndex(groups);

test("groupsOf lists the groups of one kind, sorted by name", () => {
  assert.deepEqual(groupsOf(groups, "expense").map((g) => g.id), ["fun", "food"]);
  assert.deepEqual(groupsOf(groups, "income").map((g) => g.id), ["work"]);
});

test("categoriesIn lists a group's categories sorted by name", () => {
  assert.deepEqual(categoriesIn(categories, "food").map((c) => c.id), ["dine", "groc"]);
  assert.deepEqual(categoriesIn(categories, "nope"), []);
});

test("a category whose group is missing or of the other kind is ungrouped, not lost", () => {
  const stray = [...categories, cat("x", "Stray", "gone"), cat("y", "Mismatch", "work")];
  assert.deepEqual(ungroupedCategories(stray, grps, "expense").map((c) => c.id), ["y", "x"]);
  assert.equal(categoryPath(categoryIndex(stray), grps, "x"), "Stray");
});

test("categoryPath joins group and category and is undefined for unknown ids", () => {
  assert.equal(categoryPath(cats, grps, "groc"), "Food › Groceries");
  assert.equal(categoryPath(cats, grps, "nope"), undefined);
  assert.equal(categoryPath(cats, grps, undefined), undefined);
});

test("groupedOptions sections a kind's categories by group and skips empty groups", () => {
  const withEmpty = [...groups, group("home", "Housing")];
  const stray = [...categories, cat("x", "Stray", "gone")];
  assert.deepEqual(groupedOptions(stray, withEmpty, "expense"), [
    { label: "Entertainment", options: [{ id: "stream", label: "Streaming" }] },
    { label: "Food", options: [{ id: "dine", label: "Dining Out" }, { id: "groc", label: "Groceries" }] },
    { label: UNGROUPED, options: [{ id: "x", label: "Stray" }] },
  ]);
  assert.deepEqual(groupedOptions(categories, groups, "income"), [{ label: "Work", options: [{ id: "pay", label: "Paycheck" }] }]);
});

// --- Converting the old parent/subcategory tree -------------------------------------------------------------------

const ids = () => {
  let n = 0;
  return () => `g${++n}`;
};
const legacy = (id, name, kind = "expense", extra = {}) => ({ id, name, kind, ...extra });

test("flat old categories all become categories in a General group of their kind", () => {
  const result = groupLegacyCategories(
    [legacy("dine", "Dining Out"), legacy("groc", "Groceries"), legacy("pay", "Paycheck", "income")],
    new Set(),
    ids(),
  );
  assert.deepEqual(result.groups, [group("g1", "General"), group("g2", "General", "income")]);
  assert.deepEqual(result.categories, [
    cat("dine", "Dining Out", "g1"),
    cat("groc", "Groceries", "g1"),
    cat("pay", "Paycheck", "g2", "income"),
  ]);
});

test("an old parent becomes a group holding its subcategories, and stays a category only if used", () => {
  const old = [
    legacy("food", "Food"),
    legacy("groc", "Groceries", "expense", { parentId: "food", bucket: "need" }),
    legacy("home", "Housing"),
    legacy("rent", "Rent", "expense", { parentId: "home", bucket: "need" }),
    legacy("misc", "Misc"),
  ];
  const result = groupLegacyCategories(old, new Set(["home"]), ids());
  assert.deepEqual(result.groups, [group("g1", "Food"), group("g2", "Housing"), group("g3", "General")]);
  assert.deepEqual(result.categories, [
    cat("groc", "Groceries", "g1", "expense", { bucket: "need" }),
    cat("home", "Housing", "g2"),
    cat("rent", "Rent", "g2", "expense", { bucket: "need" }),
    cat("misc", "Misc", "g3"),
  ]);
});

test("odd old data never loses a category", () => {
  const old = [
    legacy("a", "Orphan", "expense", { parentId: "gone", bucket: "want" }),
    legacy("b", "Self", "expense", { parentId: "b" }),
    legacy("c", "Top"),
    legacy("d", "Mid", "expense", { parentId: "c" }),
    legacy("e", "Deep", "expense", { parentId: "d" }),
    legacy("f", "Bonus", "income", { parentId: "c", bucket: "want" }),
  ];
  const result = groupLegacyCategories(old, new Set(), ids());
  // Every category except the unused parent "Top" survives, and income never keeps a budget type.
  assert.deepEqual(result.categories.map((c) => c.id).sort(), ["a", "b", "d", "e", "f"]);
  assert.equal(result.categories.find((c) => c.id === "f").bucket, undefined);
  const groupKinds = new Map(result.groups.map((g) => [g.id, g.kind]));
  for (const c of result.categories) assert.equal(groupKinds.get(c.groupId), c.kind, c.name);
});

test("an old parent named General shares its group with the leftover categories", () => {
  const old = [legacy("gen", "General"), legacy("x", "Sub", "expense", { parentId: "gen" }), legacy("y", "Flat")];
  const result = groupLegacyCategories(old, new Set(), ids());
  assert.deepEqual(result.groups, [group("g1", "General")]);
  assert.deepEqual(result.categories.map((c) => c.groupId), ["g1", "g1"]);
});
