import { db, newId, postDueBills, type Bill, type TxType } from "./db.js";
import { today, monthOf, addMonths, dueDate, ordinal } from "./dates.js";
import { fillAccountOptions, fillCategoryOptions } from "./pickers.js";
import { $, el, field, initPage, formatMoney, formatDate, parseMoney, centsToInput, setMessage, showUndoToast, rowButton, popup } from "./ui.js";

initPage();

const form = $<HTMLFormElement>("#bill-form");
const list = $<HTMLUListElement>("#bill-list");
const accountSelect = field<HTMLSelectElement>(form, "accountId");
const categorySelect = field<HTMLSelectElement>(form, "categoryId");
const submitButton = $<HTMLButtonElement>("#submit-button");
const pauseButton = $<HTMLButtonElement>("#pause-button");
const deleteButton = $<HTMLButtonElement>("#delete-button");
const addButton = $<HTMLButtonElement>("#add-button");
const dialogTitle = $("#bill-dialog-title");
// Adding and editing share one pop-up form; closing it however it closes resets it.
const billPopup = popup($<HTMLDialogElement>("#bill-dialog"), resetForm);
let editingId: string | null = null;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name") ?? "").trim();
  const type = data.get("type") as TxType;
  const amount = parseMoney(String(data.get("amount") ?? ""));
  const nextDue = String(data.get("nextDue") ?? "");
  const accountId = String(data.get("accountId") ?? "");
  const categoryId = String(data.get("categoryId") ?? "") || undefined;

  if (!name) return setMessage("Give the bill a name.");
  if (amount === null || amount <= 0) return setMessage("Amount must be a positive number like 89.99.");
  if (!nextDue) return setMessage("Pick the next due date.");
  if (!accountId) return setMessage("Pick an account.");

  // The next due date sets both the day of the month and where posting resumes.
  // Months that already have a posted transaction are never posted twice.
  const rule = {
    name,
    type,
    amount,
    accountId,
    categoryId,
    dayOfMonth: Number(nextDue.slice(8, 10)),
    lastPostedMonth: addMonths(monthOf(nextDue), -1),
  };
  if (editingId) {
    await db.bills.update(editingId, rule);
  } else {
    await db.bills.add({ id: newId(), ...rule, active: true });
  }
  await postDueBills();
  billPopup.close();
  await render();
});

addButton.addEventListener("click", () => {
  resetForm();
  billPopup.open();
});

// Tapping a bill opens it for editing; Pause/Resume and Delete live in the pop-up.
list.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action=open]");
  if (!button) return;
  const bill = await db.bills.get(button.dataset.id!);
  if (!bill) return;
  resetForm();
  editingId = bill.id;
  field(form, "name").value = bill.name;
  field(form, "amount").value = centsToInput(bill.amount);
  field(form, "nextDue").value = nextDueDate(bill);
  accountSelect.value = bill.accountId;
  categorySelect.value = bill.categoryId ?? "";
  dialogTitle.textContent = "Edit bill";
  submitButton.textContent = "Save changes";
  pauseButton.textContent = bill.active ? "Pause" : "Resume";
  pauseButton.hidden = false;
  deleteButton.hidden = false;
  setMessage("Changes apply to future months. Already-posted months stay as they are.", "info");
  billPopup.open();
});

pauseButton.addEventListener("click", async () => {
  const bill = editingId ? await db.bills.get(editingId) : undefined;
  if (!bill) return;
  if (bill.active) {
    await db.bills.update(bill.id, { active: false });
  } else {
    // Skip the months it was paused: post from this month onward.
    const lastMonth = addMonths(monthOf(today()), -1);
    await db.bills.update(bill.id, {
      active: true,
      lastPostedMonth: bill.lastPostedMonth > lastMonth ? bill.lastPostedMonth : lastMonth,
    });
    await postDueBills();
  }
  billPopup.close();
  await render();
});

deleteButton.addEventListener("click", async () => {
  const bill = editingId ? await db.bills.get(editingId) : undefined;
  if (!bill) return;
  await db.bills.delete(bill.id);
  billPopup.close();
  await render();
  showUndoToast(`Deleted "${bill.name}". Transactions it already posted are kept.`, async () => {
    await db.bills.put(bill);
    await render();
  });
});

function nextDueDate(bill: Bill): string {
  return dueDate(addMonths(bill.lastPostedMonth, 1), bill.dayOfMonth);
}

// `postedThisMonth` says whether this month's transaction exists. lastPostedMonth alone can't tell: a new bill
// whose first due date is next month also starts with lastPostedMonth set to this month, with nothing posted.
function status(bill: Bill, postedThisMonth: boolean): string {
  if (!bill.active) return "Paused";
  const month = monthOf(today());
  if (bill.lastPostedMonth === month && postedThisMonth) return `Posted ${formatDate(dueDate(month, bill.dayOfMonth))}`;
  const next = nextDueDate(bill);
  return `${monthOf(next) > month ? "Starts" : "Due"} ${formatDate(next)}`;
}

function resetForm(): void {
  editingId = null;
  form.reset();
  fillCategoryOptions(categorySelect, "expense");
  dialogTitle.textContent = "Add bill";
  submitButton.textContent = "Add bill";
  pauseButton.hidden = true;
  deleteButton.hidden = true;
  setMessage("");
}

async function fillAccounts(): Promise<void> {
  const count = await fillAccountOptions(accountSelect);
  $("#no-accounts").hidden = count > 0;
  addButton.hidden = count === 0;
}

async function render(): Promise<void> {
  const [bills, accounts] = await Promise.all([db.bills.toArray(), db.accounts.toArray()]);
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  // Bill-posted transactions have the id `<billId>:YYYY-MM`, so this month's can be looked up directly.
  const month = monthOf(today());
  const thisMonth = await db.transactions.bulkGet(bills.map((b) => `${b.id}:${month}`));
  const postedThisMonth = new Set(bills.filter((_, i) => thisMonth[i]).map((b) => b.id));
  bills.sort((a, b) => a.dayOfMonth - b.dayOfMonth || a.name.localeCompare(b.name));

  const monthlyTotal = bills.filter((b) => b.active && b.type === "expense").reduce((sum, b) => sum + b.amount, 0);
  $("#bills-total").textContent = monthlyTotal ? `· ${formatMoney(monthlyTotal)}/mo` : "";

  if (bills.length === 0) {
    list.replaceChildren(el("li", { className: "empty" }, "No monthly bills yet. Tap Add bill to set one up."));
    return;
  }

  list.replaceChildren(
    ...bills.map((bill) => {
      const signed = bill.type === "income" ? bill.amount : -bill.amount;
      return el(
        "li",
        { className: `row ${bill.active ? "" : "paused"}` },
        rowButton(bill.id,
          el("span", { className: "row-main" },
            el("strong", {}, bill.name),
            el("span", { className: "muted" },
              [`Due on the ${ordinal(bill.dayOfMonth)}`, accountNames.get(bill.accountId) ?? "Unknown account", status(bill, postedThisMonth.has(bill.id))].join(" · "),
            ),
          ),
          el("span", { className: `amount ${signed < 0 ? "negative" : "positive"}` }, formatMoney(signed)),
        ),
      );
    }),
  );
}

await fillAccounts();
resetForm();
await render();
