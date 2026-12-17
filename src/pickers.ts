// Fills the account and category <select>s used by the Transactions and Bills forms.
import { db, type TxType } from "./db.js";
import { groupedOptions } from "./categoryTree.js";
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

// One list of every category of a kind, sectioned by group with <optgroup>s.
export async function fillCategoryOptions(select: HTMLSelectElement, kind: TxType): Promise<void> {
  const [categories, groups] = await Promise.all([db.categories.toArray(), db.categoryGroups.toArray()]);
  select.replaceChildren(
    el("option", { value: "" }, "Uncategorized"),
    ...groupedOptions(categories, groups, kind).map((section) =>
      el("optgroup", { label: section.label }, ...section.options.map((o) => el("option", { value: o.id }, o.label))),
    ),
  );
}
