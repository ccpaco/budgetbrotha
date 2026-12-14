import { db, newId, type Bucket, type Category, type TxType } from "./db.js";
import { BUCKET_LABELS, parentCategories, subcategoriesOf } from "./categoryTree.js";
import { $, el, field, initPage, setMessage, showUndoToast, rowButton, popup } from "./ui.js";

initPage();

const form = $<HTMLFormElement>("#category-form");
const expenseList = $<HTMLUListElement>("#expense-list");
const incomeList = $<HTMLUListElement>("#income-list");
const submitButton = $<HTMLButtonElement>("#submit-button");
const addSubButton = $<HTMLButtonElement>("#add-sub-button");
const deleteButton = $<HTMLButtonElement>("#delete-button");
const dialogTitle = $("#category-dialog-title");
// Adding and editing share one pop-up form; closing it however it closes resets it.
const categoryPopup = popup($<HTMLDialogElement>("#category-dialog"), resetForm);
const kindSelect = field<HTMLSelectElement>(form, "kind");
const parentSelect = field<HTMLSelectElement>(form, "parentId");
const bucketSelect = field<HTMLSelectElement>(form, "bucket");
const parentRow = $("#parent-row");
const bucketRow = $("#bucket-row");
let editingId: string | null = null;

// The last loaded categories, so the form's parent list and the lists below share one query.
let categories: Category[] = [];

// Only expense categories nest, and a category that has a parent also has a budget type.
function syncFormFields(): void {
  const expense = kindSelect.value === "expense";
  parentRow.hidden = !expense;
  bucketRow.hidden = !expense || parentSelect.value === "";
}

kindSelect.addEventListener("change", syncFormFields);
parentSelect.addEventListener("change", syncFormFields);

// Parent choices are the other top-level expense categories (a category can't be its own parent).
function fillParentOptions(selected = parentSelect.value): void {
  parentSelect.replaceChildren(
    el("option", { value: "" }, "None (top-level category)"),
    ...parentCategories(categories, "expense")
      .filter((c) => c.id !== editingId)
      .map((c) => el("option", { value: c.id }, c.name)),
  );
  parentSelect.value = selected;
  if (parentSelect.value !== selected) parentSelect.value = "";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name") ?? "").trim();
  const kind = data.get("kind") as TxType;
  const parentId = kind === "expense" ? String(data.get("parentId") ?? "") || undefined : undefined;
  const bucket = parentId ? ((String(data.get("bucket") ?? "") as Bucket) || undefined) : undefined;

  if (!name) return setMessage("Give the category a name.");
  if (parentId && !bucket) return setMessage("Pick a budget type: Need, Want or Investment.");

  // Names only have to be unique among siblings: two parents can each have an "Other" subcategory.
  const duplicate = await db.categories
    .filter((c) => c.kind === kind && c.parentId === parentId && c.name.toLowerCase() === name.toLowerCase() && c.id !== editingId)
    .count();
  if (duplicate) {
    return setMessage(parentId ? `That category already has a subcategory called "${name}".` : `There's already an ${kind} category called "${name}".`);
  }

  if (editingId) {
    const current = await db.categories.get(editingId);
    const subs = subcategoriesOf(categories, editingId).length;
    if (subs > 0 && (parentId || kind !== "expense")) {
      return setMessage(`This category has ${subs} subcategor${subs === 1 ? "y" : "ies"}, so it has to stay a top-level expense category. Move or delete them first.`);
    }
    const used =
      (await db.transactions.where("categoryId").equals(editingId).count()) +
      (await db.bills.where("categoryId").equals(editingId).count());
    if (used > 0 && current && current.kind !== kind) {
      return setMessage("This category is used by transactions, so it can't switch between expense and income.");
    }
    await db.categories.update(editingId, { name, kind, parentId, bucket });
  } else {
    await db.categories.add({ id: newId(), name, kind, parentId, bucket });
  }
  categoryPopup.close();
  await render();
});

$("#add-button").addEventListener("click", () => {
  resetForm();
  categoryPopup.open();
});

// Tapping a category opens it for editing. A top-level purchase category also offers Add subcategory.
for (const list of [expenseList, incomeList]) {
  list.addEventListener("click", async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action=open]");
    if (!button) return;
    const category = await db.categories.get(button.dataset.id!);
    if (!category) return;
    resetForm();
    editingId = category.id;
    field(form, "name").value = category.name;
    kindSelect.value = category.kind;
    fillParentOptions(category.parentId ?? "");
    bucketSelect.value = category.bucket ?? "";
    syncFormFields();
    dialogTitle.textContent = "Edit category";
    submitButton.textContent = "Save changes";
    addSubButton.hidden = category.kind !== "expense" || !!category.parentId;
    deleteButton.hidden = false;
    categoryPopup.open();
  });
}

// Switches the open pop-up from editing a parent to adding a subcategory under it.
addSubButton.addEventListener("click", () => {
  const parentId = editingId;
  if (!parentId) return;
  resetForm();
  kindSelect.value = "expense";
  fillParentOptions(parentId);
  syncFormFields();
  dialogTitle.textContent = "Add subcategory";
  submitButton.textContent = "Add subcategory";
});

// Delete lives in the edit pop-up. A category still in use stays, and the pop-up says why.
deleteButton.addEventListener("click", async () => {
  const id = editingId;
  if (!id) return;
  const subs = subcategoriesOf(categories, id).length;
  if (subs > 0) return setMessage(`This category has ${subs} subcategor${subs === 1 ? "y" : "ies"}. Delete or move them first.`);
  const used = await db.transactions.where("categoryId").equals(id).count();
  if (used > 0) return setMessage(`This category is used by ${used} transaction(s). Recategorize them first.`);
  const bills = await db.bills.where("categoryId").equals(id).count();
  if (bills > 0) return setMessage(`This category is used by ${bills} monthly bill(s). Change them on the Bills tab first.`);
  const category = await db.categories.get(id);
  if (!category) return;
  await db.categories.delete(id);
  categoryPopup.close();
  await render();
  showUndoToast(`Deleted "${category.name}"`, async () => {
    await db.categories.put(category);
    await render();
  });
});

function resetForm(): void {
  editingId = null;
  form.reset();
  fillParentOptions("");
  syncFormFields();
  dialogTitle.textContent = "Add category";
  submitButton.textContent = "Add category";
  addSubButton.hidden = true;
  deleteButton.hidden = true;
  setMessage("");
}

function categoryRow(category: Category, isSub: boolean): HTMLLIElement {
  return el(
    "li",
    { className: isSub ? "row sub" : "row" },
    rowButton(category.id,
      el("span", { className: "row-main" },
        el("strong", {}, category.name),
        isSub && category.bucket && el("span", { className: "tag bucket", dataset: { bucket: category.bucket } }, BUCKET_LABELS[category.bucket]),
      ),
    ),
  );
}

async function render(): Promise<void> {
  categories = await db.categories.orderBy("name").toArray();
  fillParentOptions();

  const expenseRows = parentCategories(categories, "expense").flatMap((parent) => [
    categoryRow(parent, false),
    ...subcategoriesOf(categories, parent.id).map((sub) => categoryRow(sub, true)),
  ]);
  const incomeRows = parentCategories(categories, "income").map((c) => categoryRow(c, false));

  expenseList.replaceChildren(...(expenseRows.length ? expenseRows : [el("li", { className: "empty" }, "No expense categories.")]));
  incomeList.replaceChildren(...(incomeRows.length ? incomeRows : [el("li", { className: "empty" }, "No income categories.")]));
}

await render();
syncFormFields();
