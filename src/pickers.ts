// Fills the account and category <select>s used by the Transactions and Bills forms.
import { db, type TxType } from "./db.js";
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

export async function fillCategoryOptions(select: HTMLSelectElement, kind: TxType): Promise<void> {
  const categories = await db.categories.where("kind").equals(kind).sortBy("name");
  select.replaceChildren(
    el("option", { value: "" }, "Uncategorized"),
    ...categories.map((c) => el("option", { value: c.id }, c.name)),
  );
}
