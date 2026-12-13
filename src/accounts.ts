import { db, newId, accountBalances, type Account, type AccountType } from "./db.js";
import { today, nowStamp } from "./dates.js";
import { amountOwed, cardPayment } from "./payments.js";
import { $, el, field, initPage, formatBalance, formatMoney, isPrivate, onPrivacyChange, parseMoney, centsToInput, setMessage, showUndoToast, scrollToForm, rowAction } from "./ui.js";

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
const payCard = $("#pay-card");
const payForm = $<HTMLFormElement>("#pay-form");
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

for (const rows of [list, cardList]) rows.addEventListener("click", onRowAction);

async function onRowAction(event: Event): Promise<void> {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;
  const id = button.dataset.id!;

  if (button.dataset.action === "pay") openPayForm(id);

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
    scrollToForm(form);
  }

  if (button.dataset.action === "delete") {
    const used =
      (await db.transactions.where("accountId").equals(id).count()) +
      (await db.transactions.filter((t) => t.toAccountId === id).count());
    if (used > 0) return void setMessage(`This account has ${used} transaction(s). Delete or move them first.`);
    const bills = await db.bills.where("accountId").equals(id).count();
    if (bills > 0) return void setMessage(`This account has ${bills} monthly bill(s). Delete or move them on the Bills tab first.`);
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
}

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
  payCard.hidden = false;
  scrollToForm(payCard);
}

function closePayForm(): void {
  payCard.hidden = true;
  payForm.reset();
  setMessage("", "error", "pay-message");
}

// Switching the card re-suggests its balance as the amount.
field<HTMLSelectElement>(payForm, "cardId").addEventListener("change", (event) => {
  const owed = amountOwed(balances.get((event.target as HTMLSelectElement).value) ?? 0);
  field(payForm, "amount").value = owed > 0 && !isPrivate() ? centsToInput(owed) : "";
});

$("#pay-cancel").addEventListener("click", closePayForm);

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
  closePayForm();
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

function accountRow(account: Account): HTMLLIElement {
  const balance = balances.get(account.id) ?? account.openingBalance;
  const isCard = account.type === "credit";
  return el(
    "li",
    { className: "row" },
    el("div", { className: "row-actions" },
      ...(isCard ? [rowAction("pay", account.id, "Pay", "Pay", account.name)] : []),
      rowAction("edit", account.id, "Edit", "✎", account.name),
      rowAction("delete", account.id, "Delete", "✕", account.name, true),
    ),
    el("div", { className: "row-main" },
      el("strong", {}, account.name),
      el("span", { className: "muted" }, isCard ? (amountOwed(balance) > 0 ? "Balance owed" : "Nothing owed") : TYPE_LABELS[account.type]),
    ),
    el("span", { className: `amount ${balance < 0 ? "negative" : ""}` }, formatBalance(balance)),
  );
}

function drawList(): void {
  const cards = accounts.filter((a) => a.type === "credit");
  const others = accounts.filter((a) => a.type !== "credit");

  list.replaceChildren(
    ...(others.length ? others.map(accountRow) : [el("li", { className: "empty" }, "No accounts yet. Add your first one above.")]),
  );
  cardList.replaceChildren(
    ...(cards.length ? cards.map(accountRow) : [el("li", { className: "empty" }, "No credit cards yet. Add one above with the type Credit card.")]),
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
