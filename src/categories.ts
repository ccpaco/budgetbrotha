import { db, newId, type TxType } from "./db.js";
import { $, el, field, initPage, setMessage, showUndoToast } from "./ui.js";

initPage();

const form = $<HTMLFormElement>("#category-form");
const expenseList = $<HTMLUListElement>("#expense-list");
const incomeList = $<HTMLUListElement>("#income-list");
const submitButton = $<HTMLButtonElement>("#submit-button");
const cancelButton = $<HTMLButtonElement>("#cancel-button");
let editingId: string | null = null;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name") ?? "").trim();
  const kind = data.get("kind") as TxType;

  if (!name) return setMessage("Give the category a name.");
  const duplicate = await db.categories
    .filter((c) => c.kind === kind && c.name.toLowerCase() === name.toLowerCase() && c.id !== editingId)
    .count();
  if (duplicate) return setMessage(`There's already an ${kind} category called "${name}".`);

  if (editingId) {
    const used =
      (await db.transactions.where("categoryId").equals(editingId).count()) +
      (await db.bills.where("categoryId").equals(editingId).count());
    const current = await db.categories.get(editingId);
    if (used > 0 && current && current.kind !== kind) {
      return setMessage("This category is used by transactions, so it can't switch between expense and income.");
    }
    await db.categories.update(editingId, { name, kind });
  } else {
    await db.categories.add({ id: newId(), name, kind });
  }
  resetForm();
  await render();
});

cancelButton.addEventListener("click", resetForm);

for (const list of [expenseList, incomeList]) {
  list.addEventListener("click", async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
    if (!button) return;
    const id = button.dataset.id!;

    if (button.dataset.action === "edit") {
      const category = await db.categories.get(id);
      if (!category) return;
      editingId = id;
      field(form, "name").value = category.name;
      field<HTMLSelectElement>(form, "kind").value = category.kind;
      submitButton.textContent = "Save changes";
      cancelButton.hidden = false;
      form.scrollIntoView({ behavior: "smooth" });
    }

    if (button.dataset.action === "delete") {
      const used = await db.transactions.where("categoryId").equals(id).count();
      if (used > 0) return setMessage(`This category is used by ${used} transaction(s). Recategorize them first.`);
      const bills = await db.bills.where("categoryId").equals(id).count();
      if (bills > 0) return setMessage(`This category is used by ${bills} monthly bill(s). Change them on the Bills tab first.`);
      const category = await db.categories.get(id);
      if (!category) return;
      await db.categories.delete(id);
      if (editingId === id) resetForm();
      await render();
      showUndoToast(`Deleted "${category.name}"`, async () => {
        await db.categories.put(category);
        await render();
      });
    }
  });
}

function resetForm(): void {
  editingId = null;
  form.reset();
  submitButton.textContent = "Add category";
  cancelButton.hidden = true;
  setMessage("");
}

async function render(): Promise<void> {
  const categories = await db.categories.orderBy("name").toArray();

  for (const [kind, list] of [["expense", expenseList], ["income", incomeList]] as const) {
    const items = categories.filter((c) => c.kind === kind);
    if (items.length === 0) {
      list.replaceChildren(el("li", { className: "empty" }, `No ${kind} categories.`));
      continue;
    }
    list.replaceChildren(
      ...items.map((category) =>
        el(
          "li",
          { className: "row" },
          el("div", { className: "row-actions" },
            el("button", { type: "button", className: "link", title: "Edit", ariaLabel: "Edit", dataset: { action: "edit", id: category.id } }, "✎"),
            el("button", { type: "button", className: "link danger", title: "Delete", ariaLabel: "Delete", dataset: { action: "delete", id: category.id } }, "✕"),
          ),
          el("div", { className: "row-main" }, el("strong", {}, category.name)),
        ),
      ),
    );
  }
}

render();
