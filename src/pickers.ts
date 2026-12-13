// Fills the account and category <select>s used by the Transactions and Bills forms.
import { db, type Category, type TxType } from "./db.js";
import { flatOptions, parentCategories, subcategoriesOf } from "./categoryTree.js";
import { el } from "./ui.js";

// Fills every given <select> from one query. Returns how many accounts exist so the caller can
// show a "add an account first" hint.
export async function fillAccountOptions(...selects: HTMLSelectElement[]): Promise<number> {
  const accounts = await db.accounts.orderBy("name").toArray();
  for (const select of selects) {
    select.replaceChildren(...accounts.map((a) => el("option", { value: a.id }, a.name)));
  }
  return accounts.length;
}

// One list of every category of a kind, each parent followed by its subcategories. Used by Bills, which
// keeps a single category field.
export async function fillCategoryOptions(select: HTMLSelectElement, kind: TxType): Promise<void> {
  const categories = await db.categories.toArray();
  select.replaceChildren(
    el("option", { value: "" }, "Uncategorized"),
    ...flatOptions(categories, kind).map((o) => el("option", { value: o.id }, o.label)),
  );
}

// The Transactions form picks the parent category first, then a subcategory filtered by it.
export async function fillParentOptions(select: HTMLSelectElement, kind: TxType): Promise<Category[]> {
  const categories = await db.categories.toArray();
  select.replaceChildren(
    el("option", { value: "" }, "Uncategorized"),
    ...parentCategories(categories, kind).map((c) => el("option", { value: c.id }, c.name)),
  );
  return categories;
}

// Fills the subcategory select for a parent. Returns false (and leaves it empty) when the parent has none.
export function fillSubOptions(select: HTMLSelectElement, categories: Category[], parentId: string): boolean {
  const subs = parentId ? subcategoriesOf(categories, parentId) : [];
  select.replaceChildren(
    el("option", { value: "" }, "No subcategory"),
    ...subs.map((c) => el("option", { value: c.id }, c.bucket ? `${c.name} (${c.bucket})` : c.name)),
  );
  return subs.length > 0;
}
