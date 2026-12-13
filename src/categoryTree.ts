// Pure helpers for the two-level category tree (parent categories and their subcategories), kept free
// of Dexie so they can be unit-tested with `npm test`. A transaction's categoryId points at the most
// specific category chosen: a subcategory if there is one, otherwise the parent.
import type { Bucket, Category, TxType } from "./db.js";

export const BUCKET_LABELS: Record<Bucket, string> = { need: "Need", want: "Want", investment: "Investment" };

const byName = (a: Category, b: Category) => a.name.localeCompare(b.name);

export function categoryIndex(categories: Category[]): Map<string, Category> {
  return new Map(categories.map((c) => [c.id, c]));
}

// Parent categories of one kind. A subcategory whose parent is gone counts as top-level so it never vanishes.
export function parentCategories(categories: Category[], kind: TxType): Category[] {
  const index = categoryIndex(categories);
  return categories.filter((c) => c.kind === kind && !(c.parentId && index.has(c.parentId))).sort(byName);
}

export function subcategoriesOf(categories: Category[], parentId: string): Category[] {
  return categories.filter((c) => c.parentId === parentId).sort(byName);
}

// "Food › Groceries" for a subcategory, "Food" for a parent, undefined when the id is unknown.
export function categoryPath(index: Map<string, Category>, id: string | undefined): string | undefined {
  const category = id ? index.get(id) : undefined;
  if (!category) return undefined;
  const parent = category.parentId ? index.get(category.parentId) : undefined;
  return parent ? `${parent.name} › ${category.name}` : category.name;
}

// The parent a category rolls up into (itself when it is a parent), for totals by parent category.
export function parentOf(index: Map<string, Category>, id: string | undefined): Category | undefined {
  const category = id ? index.get(id) : undefined;
  if (!category) return undefined;
  return (category.parentId && index.get(category.parentId)) || category;
}

// Which parent and subcategory a stored categoryId means, for filling the two selects when editing.
export function splitSelection(index: Map<string, Category>, id: string | undefined): { parentId: string; subId: string } {
  const category = id ? index.get(id) : undefined;
  if (!category) return { parentId: "", subId: "" };
  if (category.parentId && index.has(category.parentId)) return { parentId: category.parentId, subId: category.id };
  return { parentId: category.id, subId: "" };
}

// Every category of a kind as one list of labelled choices, each parent followed by its subcategories.
export function flatOptions(categories: Category[], kind: TxType): { id: string; label: string }[] {
  const index = categoryIndex(categories);
  return parentCategories(categories, kind).flatMap((parent) => [
    { id: parent.id, label: categoryPath(index, parent.id)! },
    ...subcategoriesOf(categories, parent.id).map((sub) => ({ id: sub.id, label: categoryPath(index, sub.id)! })),
  ]);
}
