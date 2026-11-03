import { db, newId, postDueBills, type Bill, type TxType } from "./db.js";
import { today, monthOf, addMonths, dueDate, ordinal } from "./dates.js";
import { fillAccountOptions, fillCategoryOptions } from "./pickers.js";
import { $, el, field, initPage, formatMoney, formatDate, parseMoney, centsToInput, setMessage, showUndoToast } from "./ui.js";

initPage();

const form = $<HTMLFormElement>("#bill-form");
const list = $<HTMLUListElement>("#bill-list");
const accountSelect = field<HTMLSelectElement>(form, "accountId");
const categorySelect = field<HTMLSelectElement>(form, "categoryId");
const submitButton = $<HTMLButtonElement>("#submit-button");
const cancelButton = $<HTMLButtonElement>("#cancel-button");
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
  resetForm();
  await render();
});

cancelButton.addEventListener("click", resetForm);

list.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;
  const id = button.dataset.id!;
  const bill = await db.bills.get(id);
  if (!bill) return;

  switch (button.dataset.action) {
    case "edit":
      editingId = id;
      field(form, "name").value = bill.name;
      field(form, "amount").value = centsToInput(bill.amount);
      field(form, "nextDue").value = nextDueDate(bill);
      accountSelect.value = bill.accountId;
      categorySelect.value = bill.categoryId ?? "";
      submitButton.textContent = "Save changes";
      cancelButton.hidden = false;
      setMessage("Changes apply to future months. Already-posted months stay as they are.", "info");
      form.scrollIntoView({ behavior: "smooth" });
      return;

    case "pause":
      await db.bills.update(id, { active: false });
      break;

    case "resume": {
      // Skip the months it was paused: post from this month onward.
      const lastMonth = addMonths(monthOf(today()), -1);
      await db.bills.update(id, {
        active: true,
        lastPostedMonth: bill.lastPostedMonth > lastMonth ? bill.lastPostedMonth : lastMonth,
      });
      await postDueBills();
      break;
    }

    case "delete":
      await db.bills.delete(id);
      if (editingId === id) resetForm();
      showUndoToast(`Deleted "${bill.name}". Transactions it already posted are kept.`, async () => {
        await db.bills.put(bill);
        await render();
      });
      break;
  }
  await render();
});

function nextDueDate(bill: Bill): string {
  return dueDate(addMonths(bill.lastPostedMonth, 1), bill.dayOfMonth);
}

function status(bill: Bill): string {
  if (!bill.active) return "Paused";
  const month = monthOf(today());
  if (bill.lastPostedMonth === month) return `Posted ${formatDate(dueDate(month, bill.dayOfMonth))}`;
  const next = nextDueDate(bill);
  return `${monthOf(next) > month ? "Starts" : "Due"} ${formatDate(next)}`;
}

function resetForm(): void {
  editingId = null;
  form.reset();
  fillCategoryOptions(categorySelect, "expense");
  submitButton.textContent = "Add bill";
  cancelButton.hidden = true;
  setMessage("");
}

async function fillAccounts(): Promise<void> {
  const count = await fillAccountOptions(accountSelect);
  $("#no-accounts").hidden = count > 0;
  form.hidden = count === 0;
}

async function render(): Promise<void> {
  const [bills, accounts] = await Promise.all([db.bills.toArray(), db.accounts.toArray()]);
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  bills.sort((a, b) => a.dayOfMonth - b.dayOfMonth || a.name.localeCompare(b.name));

  const monthlyTotal = bills.filter((b) => b.active && b.type === "expense").reduce((sum, b) => sum + b.amount, 0);
  $("#bills-total").textContent = monthlyTotal ? `· ${formatMoney(monthlyTotal)}/mo` : "";

  if (bills.length === 0) {
    list.replaceChildren(el("li", { className: "empty" }, "No monthly bills yet."));
    return;
  }

  list.replaceChildren(
    ...bills.map((bill) => {
      const signed = bill.type === "income" ? bill.amount : -bill.amount;
      return el(
        "li",
        { className: `row ${bill.active ? "" : "paused"}` },
        el("div", { className: "row-actions" },
          el("button", { type: "button", className: "link", title: "Edit", ariaLabel: "Edit", dataset: { action: "edit", id: bill.id } }, "✎"),
          el("button", { type: "button", className: "link", title: bill.active ? "Pause" : "Resume", ariaLabel: bill.active ? "Pause" : "Resume", dataset: { action: bill.active ? "pause" : "resume", id: bill.id } },
            bill.active ? "⏸" : "▶",
          ),
          el("button", { type: "button", className: "link danger", title: "Delete", ariaLabel: "Delete", dataset: { action: "delete", id: bill.id } }, "✕"),
        ),
        el("div", { className: "row-main" },
          el("strong", {}, bill.name),
          el("span", { className: "muted" },
            [`Due on the ${ordinal(bill.dayOfMonth)}`, accountNames.get(bill.accountId) ?? "Unknown account", status(bill)].join(" · "),
          ),
        ),
        el("span", { className: `amount ${signed < 0 ? "negative" : "positive"}` }, formatMoney(signed)),
      );
    }),
  );
}

await fillAccounts();
resetForm();
await render();
