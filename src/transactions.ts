import { db, newId, signedAmount, type TxType } from "./db.js";
import { $, el, field, initPage, formatMoney, formatDate, parseMoney, centsToInput, today, setMessage } from "./ui.js";

initPage();

const form = $<HTMLFormElement>("#transaction-form");
const list = $<HTMLUListElement>("#transaction-list");
const accountSelect = field<HTMLSelectElement>(form, "accountId");
const categorySelect = field<HTMLSelectElement>(form, "categoryId");
const typeSelect = field<HTMLSelectElement>(form, "type");
const submitButton = $<HTMLButtonElement>("#submit-button");
const cancelButton = $<HTMLButtonElement>("#cancel-button");
let editingId: string | null = null;

typeSelect.addEventListener("change", () => fillCategories(typeSelect.value as TxType));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const date = String(data.get("date") ?? "");
  const type = data.get("type") as TxType;
  const amount = parseMoney(String(data.get("amount") ?? ""));
  const accountId = String(data.get("accountId") ?? "");
  const categoryId = String(data.get("categoryId") ?? "") || undefined;
  const description = String(data.get("description") ?? "").trim();

  if (!date) return setMessage("Pick a date.");
  if (amount === null || amount <= 0) return setMessage("Amount must be a positive number like 42.50.");
  if (!accountId) return setMessage("Pick an account.");

  const record = { date, type, amount, accountId, categoryId, description };
  if (editingId) {
    await db.transactions.update(editingId, record);
  } else {
    await db.transactions.add({ id: newId(), ...record });
  }
  resetForm();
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
    await fillCategories(t.type);
    field(form, "amount").value = centsToInput(t.amount);
    accountSelect.value = t.accountId;
    categorySelect.value = t.categoryId ?? "";
    field(form, "description").value = t.description;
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
  fillCategories(typeSelect.value as TxType);
  submitButton.textContent = "Add transaction";
  cancelButton.hidden = true;
  setMessage("");
}

async function fillAccounts(): Promise<void> {
  const accounts = await db.accounts.orderBy("name").toArray();
  accountSelect.replaceChildren(...accounts.map((a) => el("option", { value: a.id }, a.name)));
  $("#no-accounts").hidden = accounts.length > 0;
  form.hidden = accounts.length === 0;
}

async function fillCategories(kind: TxType): Promise<void> {
  const categories = await db.categories.where("kind").equals(kind).sortBy("name");
  categorySelect.replaceChildren(
    el("option", { value: "" }, "Uncategorized"),
    ...categories.map((c) => el("option", { value: c.id }, c.name)),
  );
}

async function render(): Promise<void> {
  const [transactions, accounts, categories] = await Promise.all([
    db.transactions.orderBy("date").reverse().toArray(),
    db.accounts.toArray(),
    db.categories.toArray(),
  ]);
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));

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
        el("div", { className: "row-main" },
          el("strong", {}, t.description || category || (t.type === "income" ? "Income" : "Expense")),
          el("span", { className: "muted" },
            [formatDate(t.date), category ?? "Uncategorized", accountNames.get(t.accountId) ?? "Unknown account"].join(" · "),
          ),
        ),
        el("span", { className: `amount ${amount < 0 ? "negative" : "positive"}` }, formatMoney(amount)),
        el("div", { className: "row-actions" },
          el("button", { type: "button", className: "link", dataset: { action: "edit", id: t.id } }, "Edit"),
          el("button", { type: "button", className: "link danger", dataset: { action: "delete", id: t.id } }, "Delete"),
        ),
      );
    }),
  );
}

await fillAccounts();
resetForm();
await render();
