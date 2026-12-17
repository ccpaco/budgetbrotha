import { db, newId, type Bucket, type Category, type CategoryGroup, type TxType } from "./db.js";
import { BUCKET_LABELS, UNGROUPED, categoriesIn, groupIndex, groupsOf, ungroupedCategories } from "./categoryTree.js";
import { $, el, field, initPage, setMessage, showUndoToast, rowButton, popup } from "./ui.js";

initPage();

const KIND_LABELS: Record<TxType, string> = { expense: "Purchases", income: "Income" };
// The Group select's last choice, which reveals a name field for a group made on the spot.
const NEW_GROUP = "__new";

const form = $<HTMLFormElement>("#category-form");
const expenseList = $<HTMLUListElement>("#expense-list");
const incomeList = $<HTMLUListElement>("#income-list");
const submitButton = $<HTMLButtonElement>("#submit-button");
const deleteButton = $<HTMLButtonElement>("#delete-button");
const dialogTitle = $("#category-dialog-title");
// Adding and editing share one pop-up form; closing it however it closes resets it.
const categoryPopup = popup($<HTMLDialogElement>("#category-dialog"), resetForm);
const kindSelect = field<HTMLSelectElement>(form, "kind");
const groupSelect = field<HTMLSelectElement>(form, "groupId");
const newGroupInput = field<HTMLInputElement>(form, "newGroupName");
const bucketSelect = field<HTMLSelectElement>(form, "bucket");
const newGroupRow = $("#new-group-row");
const bucketRow = $("#bucket-row");

const groupForm = $<HTMLFormElement>("#group-form");
const groupPopup = popup($<HTMLDialogElement>("#group-dialog"), () => {
  editingGroupId = null;
  groupForm.reset();
  setMessage("", "error", "group-form-message");
});

let editingId: string | null = null;
let editingGroupId: string | null = null;

// The last loaded data, so the form's group list and the lists below share one query.
let categories: Category[] = [];
let groups: CategoryGroup[] = [];

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------------------------------------------
// Category pop-up

// Groups of the chosen kind, then "New group…". With no groups yet, the new-group field is the only way in.
function fillGroupOptions(selected = groupSelect.value): void {
  const kind = kindSelect.value as TxType;
  groupSelect.replaceChildren(
    ...groupsOf(groups, kind).map((g) => el("option", { value: g.id }, g.name)),
    el("option", { value: NEW_GROUP }, "New group…"),
  );
  groupSelect.value = selected;
  if (groupSelect.value !== selected) groupSelect.selectedIndex = 0;
  syncFormFields();
}

// Budget types are for purchases only; the new-group name shows only when "New group…" is picked.
function syncFormFields(): void {
  bucketRow.hidden = kindSelect.value !== "expense";
  newGroupRow.hidden = groupSelect.value !== NEW_GROUP;
}

kindSelect.addEventListener("change", () => fillGroupOptions(""));
groupSelect.addEventListener("change", () => {
  syncFormFields();
  if (groupSelect.value === NEW_GROUP) newGroupInput.focus();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name") ?? "").trim();
  const kind = data.get("kind") as TxType;
  const chosenGroup = String(data.get("groupId") ?? "");
  const newGroupName = String(data.get("newGroupName") ?? "").trim();
  const bucket = kind === "expense" ? ((String(data.get("bucket") ?? "") as Bucket) || undefined) : undefined;

  if (chosenGroup === NEW_GROUP && !newGroupName) return setMessage("Give the new group a name.");
  if (!name) return setMessage("Give the category a name.");

  // A new group whose name already exists is just that group.
  const existingGroup = chosenGroup === NEW_GROUP ? groupsOf(groups, kind).find((g) => sameName(g.name, newGroupName)) : undefined;
  const newGroup: CategoryGroup | undefined =
    chosenGroup === NEW_GROUP && !existingGroup ? { id: newId(), name: newGroupName, kind } : undefined;
  const groupId = newGroup?.id ?? existingGroup?.id ?? chosenGroup;
  if (!newGroup && !groups.some((g) => g.id === groupId && g.kind === kind)) return setMessage("Pick a group.");

  // Names only have to be unique within a group: Food and Fun can each have an "Other" category.
  const duplicate = categories.some((c) => c.groupId === groupId && sameName(c.name, name) && c.id !== editingId);
  if (duplicate) return setMessage(`That group already has a category called "${name}".`);

  const record = { name, kind, groupId, bucket };
  if (editingId) {
    const current = await db.categories.get(editingId);
    const used =
      (await db.transactions.where("categoryId").equals(editingId).count()) +
      (await db.bills.where("categoryId").equals(editingId).count());
    if (used > 0 && current && current.kind !== kind) {
      return setMessage("This category is used by transactions, so it can't switch between purchases and income.");
    }
    await db.transaction("rw", db.categoryGroups, db.categories, async () => {
      if (newGroup) await db.categoryGroups.add(newGroup);
      await db.categories.update(editingId!, record);
    });
  } else {
    await db.transaction("rw", db.categoryGroups, db.categories, async () => {
      if (newGroup) await db.categoryGroups.add(newGroup);
      await db.categories.add({ id: newId(), ...record });
    });
  }
  categoryPopup.close();
  await render();
});

$("#add-button").addEventListener("click", () => {
  resetForm();
  categoryPopup.open();
});

// Delete lives in the edit pop-up. A category still in use stays, and the pop-up says why.
deleteButton.addEventListener("click", async () => {
  const id = editingId;
  if (!id) return;
  const used = await db.transactions.where("categoryId").equals(id).count();
  if (used > 0) return setMessage(`This category is used by ${plural(used, "transaction", "transactions")}. Recategorize them first.`);
  const bills = await db.bills.where("categoryId").equals(id).count();
  if (bills > 0) return setMessage(`This category is used by ${plural(bills, "monthly bill", "monthly bills")}. Change them on the Bills tab first.`);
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

function resetForm(kind: TxType = "expense", groupId = ""): void {
  editingId = null;
  form.reset();
  kindSelect.value = kind;
  fillGroupOptions(groupId);
  dialogTitle.textContent = "Add category";
  submitButton.textContent = "Add category";
  deleteButton.hidden = true;
  setMessage("");
}

function openCategory(category: Category): void {
  resetForm(category.kind, category.groupId);
  editingId = category.id;
  field(form, "name").value = category.name;
  bucketSelect.value = category.bucket ?? "";
  dialogTitle.textContent = "Edit category";
  submitButton.textContent = "Save changes";
  deleteButton.hidden = false;
  categoryPopup.open();
}

// ---------------------------------------------------------------------------------------------------------------
// Group pop-up: rename, add a category to it, or delete it once it's empty. A group keeps its kind.

function openGroup(group: CategoryGroup): void {
  editingGroupId = group.id;
  field(groupForm, "name").value = group.name;
  const count = categoriesIn(categories, group.id).length;
  $("#group-kind-note").textContent = `${KIND_LABELS[group.kind]} group · ${plural(count, "category", "categories")}`;
  setMessage("", "error", "group-form-message");
  groupPopup.open();
}

groupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = editingGroupId;
  const group = groups.find((g) => g.id === id);
  if (!id || !group) return;
  const name = String(new FormData(groupForm).get("name") ?? "").trim();
  if (!name) return setMessage("Give the group a name.", "error", "group-form-message");
  if (groupsOf(groups, group.kind).some((g) => g.id !== id && sameName(g.name, name))) {
    return setMessage(`There's already a ${KIND_LABELS[group.kind].toLowerCase()} group called "${name}".`, "error", "group-form-message");
  }
  await db.categoryGroups.update(id, { name });
  groupPopup.close();
  await render();
});

$("#group-add-category").addEventListener("click", () => {
  const group = groups.find((g) => g.id === editingGroupId);
  if (!group) return;
  groupPopup.close();
  resetForm(group.kind, group.id);
  categoryPopup.open();
});

$("#group-delete-button").addEventListener("click", async () => {
  const group = groups.find((g) => g.id === editingGroupId);
  if (!group) return;
  const count = (await db.categories.toArray()).filter((c) => c.groupId === group.id).length;
  if (count > 0) {
    return setMessage(`This group has ${plural(count, "category", "categories")}. Move or delete them first.`, "error", "group-form-message");
  }
  await db.categoryGroups.delete(group.id);
  groupPopup.close();
  await render();
  showUndoToast(`Deleted group "${group.name}"`, async () => {
    await db.categoryGroups.put(group);
    await render();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Lists

for (const list of [expenseList, incomeList]) {
  list.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
    if (!button) return;
    const id = button.dataset.id!;
    if (button.dataset.action === "open-group") {
      const group = groups.find((g) => g.id === id);
      if (group) openGroup(group);
    } else if (button.dataset.action === "open") {
      const category = categories.find((c) => c.id === id);
      if (category) openCategory(category);
    }
  });
}

function groupRow(group: CategoryGroup | null, count: number): HTMLLIElement {
  const label = el("span", { className: "row-main" },
    el("strong", {}, group?.name ?? UNGROUPED),
    count === 0 && el("span", { className: "muted" }, "No categories yet"),
  );
  if (!group) return el("li", { className: "row group" }, el("div", { className: "group-label" }, label));
  const button = el("button", { type: "button", className: "row-button", dataset: { action: "open-group", id: group.id } }, label);
  button.setAttribute("aria-label", `${group.name} group, edit`);
  return el("li", { className: "row group" }, button);
}

function categoryRow(category: Category): HTMLLIElement {
  return el(
    "li",
    { className: "row sub" },
    rowButton(category.id,
      el("span", { className: "row-main" },
        el("strong", {}, category.name),
        category.kind === "expense" && category.bucket &&
          el("span", { className: "tag bucket", dataset: { bucket: category.bucket } }, BUCKET_LABELS[category.bucket]),
      ),
    ),
  );
}

function rowsFor(kind: TxType): HTMLLIElement[] {
  const rows = groupsOf(groups, kind).flatMap((group) => {
    const members = categoriesIn(categories, group.id).filter((c) => c.kind === kind);
    return [groupRow(group, members.length), ...members.map(categoryRow)];
  });
  const stray = ungroupedCategories(categories, groupIndex(groups), kind);
  if (stray.length) rows.push(groupRow(null, stray.length), ...stray.map(categoryRow));
  return rows;
}

async function render(): Promise<void> {
  [categories, groups] = await Promise.all([db.categories.toArray(), db.categoryGroups.toArray()]);
  if (!editingId) fillGroupOptions();

  const expenseRows = rowsFor("expense");
  const incomeRows = rowsFor("income");
  expenseList.replaceChildren(...(expenseRows.length ? expenseRows : [el("li", { className: "empty" }, "No purchase categories. Tap Add category to make one.")]));
  incomeList.replaceChildren(...(incomeRows.length ? incomeRows : [el("li", { className: "empty" }, "No income categories. Tap Add category to make one.")]));
}

await render();
resetForm();
