import { db, newId, accountBalances, type Account, type AccountType } from "./db.js";
import { nowStamp } from "./dates.js";
import { $, el, field, initPage, formatBalance, isPrivate, onPrivacyChange, parseMoney, centsToInput, setMessage, showUndoToast } from "./ui.js";

initPage();

const TYPE_LABELS: Record<AccountType, string> = {
  checking: "Checking",
  savings: "Savings",
  credit: "Credit card",
  cash: "Cash",
};

const form = $<HTMLFormElement>("#account-form");
const list = $<HTMLUListElement>("#account-list");
const submitButton = $<HTMLButtonElement>("#submit-button");
const cancelButton = $<HTMLButtonElement>("#cancel-button");
let editingId: string | null = null;
// While Hide accounts is on, the edit form doesn't show the real balance. Leaving the field blank keeps it.
let balanceMasked = false;

function showBalance(cents: number): void {
  const input = field(form, "openingBalance");
  balanceMasked = isPrivate();
  input.value = balanceMasked ? "" : centsToInput(cents);
  input.placeholder = balanceMasked ? "Hidden: leave blank to keep" : "0.00";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name") ?? "").trim();
  const type = data.get("type") as AccountType;
  const rawBalance = String(data.get("openingBalance") ?? "");
  // The form shows the current balance (the same figure as Home), so compare against that.
  const currentBalance = editingId ? (await accountBalances()).get(editingId) : undefined;
  const keepBalance = currentBalance !== undefined && balanceMasked && rawBalance.trim() === "";
  const balance = keepBalance ? currentBalance : parseMoney(rawBalance || "0");

  if (!name) return setMessage("Give the account a name.");
  if (balance === null) return setMessage("Balance must be a number like 1250.00.");

  if (editingId) {
    // Typing a different balance re-bases the account on it from now; transactions recorded up to now
    // are already included. Leaving it alone must not touch the stored amount, or they would count twice.
    const rebased = balance !== currentBalance ? { openingBalance: balance, balanceAsOf: nowStamp() } : {};
    await db.accounts.update(editingId, { name, type, ...rebased });
  } else {
    await db.accounts.add({ id: newId(), name, type, openingBalance: balance, createdAt: new Date().toISOString() });
  }
  resetForm();
  await render();
});

cancelButton.addEventListener("click", resetForm);

// A new credit card starts at 0; it goes negative as you charge it and is paid off with a transfer.
field<HTMLSelectElement>(form, "type").addEventListener("change", (event) => {
  const balance = field(form, "openingBalance");
  if ((event.target as HTMLSelectElement).value === "credit" && !balanceMasked && balance.value.trim() === "") balance.value = "0.00";
});

list.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;
  const id = button.dataset.id!;

  if (button.dataset.action === "edit") {
    const account = await db.accounts.get(id);
    if (!account) return;
    const balance = (await accountBalances()).get(id) ?? account.openingBalance;
    editingId = id;
    field(form, "name").value = account.name;
    field<HTMLSelectElement>(form, "type").value = account.type;
    showBalance(balance);
    submitButton.textContent = "Save changes";
    cancelButton.hidden = false;
    form.scrollIntoView({ behavior: "smooth" });
  }

  if (button.dataset.action === "delete") {
    const used =
      (await db.transactions.where("accountId").equals(id).count()) +
      (await db.transactions.filter((t) => t.toAccountId === id).count());
    if (used > 0) return setMessage(`This account has ${used} transaction(s). Delete or move them first.`);
    const bills = await db.bills.where("accountId").equals(id).count();
    if (bills > 0) return setMessage(`This account has ${bills} monthly bill(s). Delete or move them on the Bills tab first.`);
    const account = await db.accounts.get(id);
    if (!account) return;
    await db.accounts.delete(id);
    if (editingId === id) resetForm();
    await render();
    showUndoToast(`Deleted "${account.name}"`, async () => {
      await db.accounts.put(account);
      await render();
    });
  }
});

function resetForm(): void {
  editingId = null;
  balanceMasked = false;
  form.reset();
  field(form, "openingBalance").placeholder = "0.00";
  submitButton.textContent = "Add account";
  cancelButton.hidden = true;
  setMessage("");
}

// The last loaded data, so toggling Hide accounts can redraw the list without another query.
let accounts: Account[] = [];
let balances = new Map<string, number>();

async function render(): Promise<void> {
  [accounts, balances] = await Promise.all([db.accounts.orderBy("name").toArray(), accountBalances()]);
  drawList();
}

function drawList(): void {
  if (accounts.length === 0) {
    list.replaceChildren(el("li", { className: "empty" }, "No accounts yet. Add your first one above."));
    return;
  }

  list.replaceChildren(
    ...accounts.map((account) => {
      const balance = balances.get(account.id) ?? account.openingBalance;
      return el(
        "li",
        { className: "row" },
        el("div", { className: "row-actions" },
          el("button", { type: "button", className: "link", title: "Edit", ariaLabel: "Edit", dataset: { action: "edit", id: account.id } }, "✎"),
          el("button", { type: "button", className: "link danger", title: "Delete", ariaLabel: "Delete", dataset: { action: "delete", id: account.id } }, "✕"),
        ),
        el("div", { className: "row-main" },
          el("strong", {}, account.name),
          el("span", { className: "muted" }, TYPE_LABELS[account.type]),
        ),
        el("span", { className: `amount ${balance < 0 ? "negative" : ""}` }, formatBalance(balance)),
      );
    }),
  );
}

onPrivacyChange(async () => {
  // Turning Hide accounts on mid-edit must not leave the real balance sitting in the form.
  if (editingId && isPrivate() && !balanceMasked) showBalance(0);
  drawList();
});
render();
