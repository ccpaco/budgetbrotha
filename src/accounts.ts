import { db, newId, accountBalances, type Account, type AccountType } from "./db.js";
import { today, nowStamp } from "./dates.js";
import { amountOwed, cardPayment } from "./payments.js";
import { $, el, field, initPage, formatBalance, formatMoney, isPrivate, onPrivacyChange, parseMoney, centsToInput, setMessage, showUndoToast, rowAction, rowButton, popup } from "./ui.js";

initPage();

const TYPE_LABELS: Record<AccountType, string> = {
  checking: "Checking",
  savings: "Savings",
  credit: "Credit card",
  cash: "Cash",
};

const form = $<HTMLFormElement>("#account-form");
const list = $<HTMLUListElement>("#account-list");
const cardList = $<HTMLUListElement>("#card-list");
const payForm = $<HTMLFormElement>("#pay-form");
const submitButton = $<HTMLButtonElement>("#submit-button");
const deleteButton = $<HTMLButtonElement>("#delete-button");
const dialogTitle = $("#account-dialog-title");
// Adding and editing share one pop-up form; closing it however it closes (Cancel, Escape, backdrop) resets it.
const accountPopup = popup($<HTMLDialogElement>("#account-dialog"), resetForm);
const payPopup = popup($<HTMLDialogElement>("#pay-dialog"), resetPayForm);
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
  accountPopup.close();
  await render();
});

$("#add-button").addEventListener("click", () => {
  resetForm();
  accountPopup.open();
});

// A new credit card starts at 0; it goes negative as you charge it and is paid off with a transfer.
field<HTMLSelectElement>(form, "type").addEventListener("change", (event) => {
  const balance = field(form, "openingBalance");
  if ((event.target as HTMLSelectElement).value === "credit" && !balanceMasked && balance.value.trim() === "") balance.value = "0.00";
});

for (const rows of [list, cardList]) rows.addEventListener("click", onRowClick);

async function onRowClick(event: Event): Promise<void> {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;
  const id = button.dataset.id!;

  if (button.dataset.action === "pay") openPayForm(id);

  if (button.dataset.action === "open") {
    const account = await db.accounts.get(id);
    if (!account) return;
    const balance = (await accountBalances()).get(id) ?? account.openingBalance;
    resetForm();
    editingId = id;
    field(form, "name").value = account.name;
    field<HTMLSelectElement>(form, "type").value = account.type;
    showBalance(balance);
    dialogTitle.textContent = "Edit account";
    submitButton.textContent = "Save changes";
    deleteButton.hidden = false;
    accountPopup.open();
  }
}

// Delete lives in the edit pop-up. An account still in use stays, and the pop-up says why.
deleteButton.addEventListener("click", async () => {
  const id = editingId;
  if (!id) return;
  const used =
    (await db.transactions.where("accountId").equals(id).count()) +
    (await db.transactions.filter((t) => t.toAccountId === id).count());
  if (used > 0) return setMessage(`This account has ${used} transaction(s). Delete or move them first.`);
  const bills = await db.bills.where("accountId").equals(id).count();
  if (bills > 0) return setMessage(`This account has ${bills} monthly bill(s). Delete or move them on the Bills tab first.`);
  const account = await db.accounts.get(id);
  if (!account) return;
  await db.accounts.delete(id);
  accountPopup.close();
  await render();
  showUndoToast(`Deleted "${account.name}"`, async () => {
    await db.accounts.put(account);
    await render();
  });
});

// Paying a card is a transfer from another account, so the form lists every non-credit account to pay from.
function openPayForm(cardId: string): void {
  const cards = accounts.filter((a) => a.type === "credit");
  const sources = accounts.filter((a) => a.type !== "credit");
  const cardSelect = field<HTMLSelectElement>(payForm, "cardId");
  const fromSelect = field<HTMLSelectElement>(payForm, "fromAccountId");
  cardSelect.replaceChildren(...cards.map((a) => el("option", { value: a.id }, a.name)));
  fromSelect.replaceChildren(
    ...sources.map((a) => el("option", { value: a.id }, `${a.name} (${formatBalance(balances.get(a.id) ?? a.openingBalance)})`)),
  );
  cardSelect.value = cardId;
  field(payForm, "date").value = today();
  // Default to paying off the whole balance, unless balances are hidden: that would reveal it.
  const owed = amountOwed(balances.get(cardId) ?? 0);
  field(payForm, "amount").value = owed > 0 && !isPrivate() ? centsToInput(owed) : "";
  setMessage(sources.length === 0 ? "Add a checking, savings or cash account to pay from." : "", "error", "pay-message");
  payPopup.open();
}

function resetPayForm(): void {
  payForm.reset();
  setMessage("", "error", "pay-message");
}

// Switching the card re-suggests its balance as the amount.
field<HTMLSelectElement>(payForm, "cardId").addEventListener("change", (event) => {
  const owed = amountOwed(balances.get((event.target as HTMLSelectElement).value) ?? 0);
  field(payForm, "amount").value = owed > 0 && !isPrivate() ? centsToInput(owed) : "";
});

payForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(payForm);
  const cardId = String(data.get("cardId") ?? "");
  const fromAccountId = String(data.get("fromAccountId") ?? "");
  const amount = parseMoney(String(data.get("amount") ?? ""));
  const date = String(data.get("date") ?? "");
  const card = accounts.find((a) => a.id === cardId);

  if (!card) return void setMessage("Pick the credit card to pay.", "error", "pay-message");
  if (!fromAccountId) return void setMessage("Pick an account to pay from.", "error", "pay-message");
  if (fromAccountId === cardId) return void setMessage("Pick a different account to pay from.", "error", "pay-message");
  if (amount === null || amount <= 0) return void setMessage("Amount must be a positive number like 250.00.", "error", "pay-message");
  if (!date) return void setMessage("Pick a date.", "error", "pay-message");

  const payment = cardPayment({ id: newId(), date, fromAccountId, cardId, cardName: card.name, amount, createdAt: nowStamp() });
  await db.transactions.add(payment);
  payPopup.close();
  await render();
  showUndoToast(`Paid ${isPrivate() ? "the card" : formatMoney(amount)} to "${card.name}"`, async () => {
    await db.transactions.delete(payment.id);
    await render();
  });
});

function resetForm(): void {
  editingId = null;
  balanceMasked = false;
  form.reset();
  field(form, "openingBalance").placeholder = "0.00";
  dialogTitle.textContent = "Add account";
  submitButton.textContent = "Add account";
  deleteButton.hidden = true;
  setMessage("");
}

// The last loaded data, so toggling Hide accounts can redraw the list without another query.
let accounts: Account[] = [];
let balances = new Map<string, number>();

async function render(): Promise<void> {
  [accounts, balances] = await Promise.all([db.accounts.orderBy("name").toArray(), accountBalances()]);
  drawList();
}

function accountRow(account: Account): HTMLLIElement {
  const balance = balances.get(account.id) ?? account.openingBalance;
  const isCard = account.type === "credit";
  // Tapping the row edits the account; a card also gets a Pay button beside it.
  return el(
    "li",
    { className: "row" },
    rowButton(account.id,
      el("span", { className: "row-main" },
        el("strong", {}, account.name),
        el("span", { className: "muted" }, isCard ? (amountOwed(balance) > 0 ? "Balance owed" : "Nothing owed") : TYPE_LABELS[account.type]),
      ),
      el("span", { className: `amount ${balance < 0 ? "negative" : ""}` }, formatBalance(balance)),
    ),
    isCard && rowAction("pay", account.id, "Pay", "Pay", account.name),
  );
}

function drawList(): void {
  const cards = accounts.filter((a) => a.type === "credit");
  const others = accounts.filter((a) => a.type !== "credit");

  list.replaceChildren(
    ...(others.length ? others.map(accountRow) : [el("li", { className: "empty" }, "No accounts yet. Tap Add account to add your first one.")]),
  );
  cardList.replaceChildren(
    ...(cards.length ? cards.map(accountRow) : [el("li", { className: "empty" }, "No credit cards yet. Tap Add account and choose the type Credit card.")]),
  );

  const owed = cards.reduce((sum, a) => sum + amountOwed(balances.get(a.id) ?? a.openingBalance), 0);
  $("#cards-total").textContent = owed > 0 ? `· ${formatBalance(owed)} owed` : "";
}

onPrivacyChange(async () => {
  // Turning Hide accounts on mid-edit must not leave the real balance sitting in the form.
  if (editingId && isPrivate() && !balanceMasked) showBalance(0);
  drawList();
});
render();
