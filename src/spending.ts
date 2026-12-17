// Pure helpers for Home's "Spending by category" card, kept free of Dexie so they can be unit-tested with `npm test`.
import type { Category, CategoryGroup, Transaction } from "./db.js";
import { categoryPath } from "./categoryTree.js";

export interface SpendingItem {
  key: string; // category id; "" for uncategorized, OTHER_KEY for the folded rest
  label: string;
  cents: number;
  folded?: SpendingItem[]; // on the "Other" item only: what it holds, largest first
}

export const OTHER_KEY = "__other";
// The doughnut has one colour slot per slice, so anything past this folds into "Other".
export const MAX_SLICES = 8;

// Expense totals per category, largest first. Spending with no category, or one since deleted, is "Uncategorized".
// Categories are named on their own ("Groceries"); two with the same name get their group too ("Food › Other").
export function spendingByCategory(
  transactions: Transaction[],
  categories: Map<string, Category>,
  groups: Map<string, CategoryGroup>,
): SpendingItem[] {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "expense") continue;
    const key = t.categoryId && categories.has(t.categoryId) ? t.categoryId : "";
    totals.set(key, (totals.get(key) ?? 0) + t.amount);
  }
  const nameCount = new Map<string, number>();
  for (const key of totals.keys()) {
    const name = categories.get(key)?.name.toLowerCase();
    if (name) nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
  }
  const labelFor = (key: string) => {
    const category = categories.get(key);
    if (!category) return "Uncategorized";
    return (nameCount.get(category.name.toLowerCase()) ?? 0) > 1 ? categoryPath(categories, groups, key)! : category.name;
  };
  return [...totals]
    .map(([key, cents]) => ({ key, label: labelFor(key), cents }))
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
}

// Keeps the largest items and folds the rest into one "Other" slice, so a chart never needs more than `max` colours.
export function foldSmallest(items: SpendingItem[], max = MAX_SLICES): SpendingItem[] {
  if (items.length <= max) return items;
  const kept = items.slice(0, max - 1);
  const rest = items.slice(max - 1);
  return [...kept, { key: OTHER_KEY, label: `Other (${rest.length})`, cents: rest.reduce((sum, i) => sum + i.cents, 0), folded: rest }];
}
