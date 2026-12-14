import { db, newId, signedAmount, postDueBills, type TxType, type TransactionType } from "./db.js";
import { NAME_MAX } from "./backup.js";
import { today, nowStamp, monthOf, addMonths } from "./dates.js";
import { fillAccountOptions, fillParentOptions, fillSubOptions } from "./pickers.js";
import { categoryIndex, categoryPath, splitSelection } from "./categoryTree.js";
import type { Category } from "./db.js";
import { $, el, field, initPage, formatMoney, formatDate, parseMoney, centsToInput, setMessage, showUndoToast, rowButton, popup } from "./ui.js";

initPage();

const form = $<HTMLFormElement>("#transaction-form");
const list = $<HTMLUListElement>("#transaction-list");
const accountSelect = field<HTMLSelectElement>(form, "accountId");
const categorySelect = field<HTMLSelectElement>(form, "categoryId");
const subcategorySelect = field<HTMLSelectElement>(form, "subcategoryId");
const subcategoryRow = $("#subcategory-row");
const toAccountSelect = field<HTMLSelectElement>(form, "toAccountId");
const typeSelect = field<HTMLSelectElement>(form, "type");
const toAccountRow = $("#to-account-row");
const categoryRow = $("#category-row");
const accountLabel = $("#account-label");
const repeatRow = $("#repeat-row");
const billNote = $("#bill-note");
const submitButton = $<HTMLButtonElement>("#submit-button");
const deleteButton = $<HTMLButtonElement>("#delete-button");
const addButton = $<HTMLButtonElement>("#add-button");
const dialogTitle = $("#transaction-dialog-title");
// Adding and editing share one pop-up form; closing it however it closes resets it.
const transactionPopup = popup($<HTMLDialogElement>("#transaction-dialog"), resetForm);
let editingId: string | null = null;

// Transfers need two different accounts, so keep "To" off the "From" account (and off a blank).
function ensureDifferentToAccount(): void {
  if (toAccountSelect.value !== "" && toAccountSelect.value !== accountSelect.value) return;
  const other = [...toAccountSelect.options].find((o) => o.value !== accountSelect.value);
  if (other) toAccountSelect.value = other.value;
}

// The category selects: parents of the chosen type first, then the subcategories of the chosen parent.
let categories: Category[] = [];

function syncSubcategories(): void {
  subcategoryRow.hidden = !fillSubOptions(subcategorySelect, categories, categorySelect.value);
}

categorySelect.addEventListener("change", syncSubcategories);

async function fillCategories(type: TxType): Promise<void> {
  categories = await fillParentOptions(categorySelect, type);
  syncSubcategories();
}

// Transfers pick two accounts and have no category; everything else is the other way around.
function syncTypeFields(): void {
  const type = typeSelect.value as TransactionType;
  const transfer = type === "transfer";
  toAccountRow.hidden = !transfer;
  categoryRow.hidden = transfer;
  accountLabel.textContent = transfer ? "From account" : "Account";
  if (transfer) ensureDifferentToAccount();
  else void fillCategories(type as TxType);
  // Monthly bills are expenses only; recurring income isn't supported yet.
  repeatRow.hidden = editingId !== null || type !== "expense";
}

typeSelect.addEventListener("change", syncTypeFields);
accountSelect.addEventListener("change", ensureDifferentToAccount);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const date = String(data.get("date") ?? "");
  const type = data.get("type") as TransactionType;
  const amount = parseMoney(String(data.get("amount") ?? ""));
  const accountId = String(data.get("accountId") ?? "");
  const transfer = type === "transfer";
  const toAccountId = transfer ? String(data.get("toAccountId") ?? "") : undefined;
  // The subcategory, when one is chosen, is the more specific category to record.
  const categoryId = transfer ? undefined : String(data.get("subcategoryId") ?? "") || String(data.get("categoryId") ?? "") || undefined;
  const description = String(data.get("description") ?? "").trim();
  const repeats = !editingId && type === "expense" && data.get("repeats") === "on";

  if (!date) return setMessage("Pick a date.");
  if (amount === null || amount <= 0) return setMessage("Amount must be a positive number like 42.50.");
  if (!accountId) return setMessage("Pick an account.");
  if (transfer && !toAccountId) return setMessage("Pick the account to transfer to.");
  if (transfer && toAccountId === accountId) return setMessage("Pick two different accounts.");
  if (repeats && !description) return setMessage("Monthly bills need a description, e.g. Mortgage.");
  // The description becomes the bill's name, which is held to the shorter name limit so a backup restores.
  if (repeats && description.length > NAME_MAX) return setMessage(`Monthly bill descriptions can be up to ${NAME_MAX} characters.`);

  const record = { date, type, amount, accountId, toAccountId, categoryId, description };
  if (editingId) {
    await db.transactions.update(editingId, record);
  } else if (repeats) {
    // Save the rule and let the posting engine record this month (and any earlier months) if due.
    await db.bills.add({
      id: newId(),
      name: description,
      type: type as TxType,
      amount,
      accountId,
      categoryId,
      dayOfMonth: Number(date.slice(8, 10)),
      lastPostedMonth: addMonths(monthOf(date), -1),
      active: true,
    });
    await postDueBills();
  } else {
    await db.transactions.add({ id: newId(), ...record, createdAt: nowStamp() });
  }
  transactionPopup.close();
  // A bill due later posts nothing yet, so say when it will; the pop-up has closed, so this goes above History.
  if (repeats && date > today()) setMessage(`Monthly bill saved. It will first post on ${formatDate(date)}.`, "info", "page-message");
  await render();
});

addButton.addEventListener("click", () => {
  setMessage("", "info", "page-message");
  resetForm();
  transactionPopup.open();
});

// History shows the newest transactions first and reveals more on demand, so years of data don't make
// every page load build thousands of rows.
const PAGE_SIZE = 50;
let visible = PAGE_SIZE;

list.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;
  if (button.dataset.action === "more") {
    visible += PAGE_SIZE;
    await render();
    return;
  }
  const id = button.dataset.id!;

  if (button.dataset.action === "open") {
    const t = await db.transactions.get(id);
    if (!t) return;
    resetForm();
    editingId = id;
    field(form, "date").value = t.date;
    typeSelect.value = t.type;
    syncTypeFields();
    if (t.type !== "transfer") await fillCategories(t.type);
    field(form, "amount").value = centsToInput(t.amount);
    accountSelect.value = t.accountId;
    toAccountSelect.value = t.toAccountId ?? "";
    ensureDifferentToAccount();
    const selection = splitSelection(categoryIndex(categories), t.categoryId);
    categorySelect.value = selection.parentId;
    syncSubcategories();
    subcategorySelect.value = selection.subId;
    field(form, "description").value = t.description;
    billNote.hidden = !(t.billId && (await db.bills.get(t.billId)));
    dialogTitle.textContent = "Edit transaction";
    submitButton.textContent = "Save changes";
    deleteButton.hidden = false;
    transactionPopup.open();
  }
});

// Delete lives in the edit pop-up, and the toast offers Undo.
deleteButton.addEventListener("click", async () => {
  if (!editingId) return;
  const t = await db.transactions.get(editingId);
  if (!t) return;
  await db.transactions.delete(t.id);
  transactionPopup.close();
  await render();
  showUndoToast("Transaction deleted", async () => {
    await db.transactions.put(t);
    await render();
  });
});

function resetForm(): void {
  editingId = null;
  form.reset();
  field(form, "date").value = today();
  syncTypeFields();
  billNote.hidden = true;
  dialogTitle.textContent = "Add transaction";
  submitButton.textContent = "Add transaction";
  deleteButton.hidden = true;
  setMessage("");
}

async function fillAccounts(): Promise<void> {
  const count = await fillAccountOptions(accountSelect, toAccountSelect);
  $("#no-accounts").hidden = count > 0;
  addButton.hidden = count === 0;
}

async function render(): Promise<void> {
  const [transactions, accounts, allCategories, bills] = await Promise.all([
    db.transactions.orderBy("date").reverse().toArray(),
    db.accounts.toArray(),
    db.categories.toArray(),
    db.bills.toArray(),
  ]);
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryNames = categoryIndex(allCategories);
  const billIds = new Set(bills.map((b) => b.id));

  if (transactions.length === 0) {
    list.replaceChildren(el("li", { className: "empty" }, "No transactions yet. Tap Add transaction to record one."));
    return;
  }

  const rest = transactions.length - visible;
  list.replaceChildren(
    ...transactions.slice(0, visible).map((t) => {
      const transfer = t.type === "transfer";
      const amount = signedAmount(t);
      const category = categoryPath(categoryNames, t.categoryId);
      const title = t.description || (transfer ? "Transfer" : category) || (t.type === "income" ? "Income" : "Expense");
      return el(
        "li",
        { className: "row" },
        rowButton(t.id,
          el("span", { className: "row-main" },
            el("strong", {}, title),
            el("span", { className: "muted" },
              [
                formatDate(t.date, { omitCurrentYear: true }),
                ...(transfer
                  ? [`${accountNames.get(t.accountId) ?? "Unknown account"} → ${accountNames.get(t.toAccountId ?? "") ?? "Unknown account"}`]
                  : [category ?? "Uncategorized", accountNames.get(t.accountId) ?? "Unknown account"]),
              ].join(" · "),
              t.billId && billIds.has(t.billId) && el("span", { className: "tag" }, "↻ Monthly"),
            ),
          ),
          el("span", { className: `amount ${transfer ? "" : amount < 0 ? "negative" : "positive"}` }, formatMoney(transfer ? t.amount : amount)),
        ),
      );
    }),
    ...(rest > 0
      ? [el("li", { className: "more" },
          el("button", { type: "button", className: "secondary", dataset: { action: "more" } }, `Show more (${rest} older)`),
        )]
      : []),
  );
}

await fillAccounts();
resetForm();
await render();
