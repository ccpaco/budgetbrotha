import { db, newId, signedAmount, postDueBills, type TxType } from "./db.js";
import { today, monthOf, addMonths } from "./dates.js";
import { fillAccountOptions, fillCategoryOptions } from "./pickers.js";
import { $, el, field, initPage, formatMoney, formatDate, parseMoney, centsToInput, setMessage } from "./ui.js";

initPage();

const form = $<HTMLFormElement>("#transaction-form");
const list = $<HTMLUListElement>("#transaction-list");
const accountSelect = field<HTMLSelectElement>(form, "accountId");
const categorySelect = field<HTMLSelectElement>(form, "categoryId");
const typeSelect = field<HTMLSelectElement>(form, "type");
const repeatRow = $("#repeat-row");
const billNote = $("#bill-note");
const submitButton = $<HTMLButtonElement>("#submit-button");
const cancelButton = $<HTMLButtonElement>("#cancel-button");
let editingId: string | null = null;

typeSelect.addEventListener("change", () => {
  fillCategoryOptions(categorySelect, typeSelect.value as TxType);
  // Monthly bills are expenses only; recurring income isn't supported yet.
  repeatRow.hidden = editingId !== null || typeSelect.value !== "expense";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const date = String(data.get("date") ?? "");
  const type = data.get("type") as TxType;
  const amount = parseMoney(String(data.get("amount") ?? ""));
  const accountId = String(data.get("accountId") ?? "");
  const categoryId = String(data.get("categoryId") ?? "") || undefined;
  const description = String(data.get("description") ?? "").trim();
  const repeats = !editingId && type === "expense" && data.get("repeats") === "on";

  if (!date) return setMessage("Pick a date.");
  if (amount === null || amount <= 0) return setMessage("Amount must be a positive number like 42.50.");
  if (!accountId) return setMessage("Pick an account.");
  if (repeats && !description) return setMessage("Monthly bills need a description, e.g. Mortgage.");

  const record = { date, type, amount, accountId, categoryId, description };
  if (editingId) {
    await db.transactions.update(editingId, record);
  } else if (repeats) {
    // Save the rule and let the posting engine record this month (and any earlier months) if due.
    await db.bills.add({
      id: newId(),
      name: description,
      type,
      amount,
      accountId,
      categoryId,
      dayOfMonth: Number(date.slice(8, 10)),
      lastPostedMonth: addMonths(monthOf(date), -1),
      active: true,
    });
    await postDueBills();
  } else {
    await db.transactions.add({ id: newId(), ...record });
  }
  resetForm();
  if (repeats && date > today()) setMessage(`Monthly bill saved. It will first post on ${formatDate(date)}.`, "info");
  await render();
});

cancelButton.addEventListener("click", resetForm);

list.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;
  const id = button.dataset.id!;

  if (button.dataset.action === "edit") {
    const t = await db.transactions.get(id);
    if (!t) return;
    editingId = id;
    field(form, "date").value = t.date;
    typeSelect.value = t.type;
    await fillCategoryOptions(categorySelect, t.type);
    field(form, "amount").value = centsToInput(t.amount);
    accountSelect.value = t.accountId;
    categorySelect.value = t.categoryId ?? "";
    field(form, "description").value = t.description;
    repeatRow.hidden = true;
    billNote.hidden = !(t.billId && (await db.bills.get(t.billId)));
    submitButton.textContent = "Save changes";
    cancelButton.hidden = false;
    form.scrollIntoView({ behavior: "smooth" });
  }

  if (button.dataset.action === "delete") {
    if (!confirm("Delete this transaction?")) return;
    await db.transactions.delete(id);
    if (editingId === id) resetForm();
    await render();
  }
});

function resetForm(): void {
  editingId = null;
  form.reset();
  field(form, "date").value = today();
  fillCategoryOptions(categorySelect, typeSelect.value as TxType);
  repeatRow.hidden = false;
  billNote.hidden = true;
  submitButton.textContent = "Add transaction";
  cancelButton.hidden = true;
  setMessage("");
}

async function fillAccounts(): Promise<void> {
  const count = await fillAccountOptions(accountSelect);
  $("#no-accounts").hidden = count > 0;
  form.hidden = count === 0;
}

async function render(): Promise<void> {
  const [transactions, accounts, categories, bills] = await Promise.all([
    db.transactions.orderBy("date").reverse().toArray(),
    db.accounts.toArray(),
    db.categories.toArray(),
    db.bills.toArray(),
  ]);
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const billIds = new Set(bills.map((b) => b.id));

  if (transactions.length === 0) {
    list.replaceChildren(el("li", { className: "empty" }, "No transactions yet."));
    return;
  }

  list.replaceChildren(
    ...transactions.map((t) => {
      const amount = signedAmount(t);
      const category = t.categoryId ? categoryNames.get(t.categoryId) : undefined;
      return el(
        "li",
        { className: "row" },
        el("div", { className: "row-actions" },
          el("button", { type: "button", className: "link", title: "Edit", ariaLabel: "Edit", dataset: { action: "edit", id: t.id } }, "✎"),
          el("button", { type: "button", className: "link danger", title: "Delete", ariaLabel: "Delete", dataset: { action: "delete", id: t.id } }, "✕"),
        ),
        el("div", { className: "row-main" },
          el("strong", {}, t.description || category || (t.type === "income" ? "Income" : "Expense")),
          el("span", { className: "muted" },
            [formatDate(t.date), category ?? "Uncategorized", accountNames.get(t.accountId) ?? "Unknown account"].join(" · "),
            t.billId && billIds.has(t.billId) && el("span", { className: "tag" }, "↻ Monthly"),
          ),
        ),
        el("span", { className: `amount ${amount < 0 ? "negative" : "positive"}` }, formatMoney(amount)),
      );
    }),
  );
}

await fillAccounts();
resetForm();
await render();
