import { db, accountBalances } from "./db.js";
import { $, el, initPage, formatMoney } from "./ui.js";

initPage();

async function render(): Promise<void> {
  const now = new Date();
  const monthPrefix = now.toLocaleDateString("en-CA").slice(0, 7); // YYYY-MM
  $("#month-label").textContent = now.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const [accounts, balances, categories, monthTx] = await Promise.all([
    db.accounts.orderBy("name").toArray(),
    accountBalances(),
    db.categories.toArray(),
    db.transactions.where("date").startsWith(monthPrefix).toArray(),
  ]);

  const total = [...balances.values()].reduce((sum, b) => sum + b, 0);
  const income = monthTx.filter((t) => t.type === "income").reduce((sum, t) => sum + t.amount, 0);
  const spent = monthTx.filter((t) => t.type === "expense").reduce((sum, t) => sum + t.amount, 0);

  $("#total-balance").textContent = formatMoney(total);
  $("#month-income").textContent = formatMoney(income);
  $("#month-spent").textContent = formatMoney(spent);

  const accountList = $<HTMLUListElement>("#account-summary");
  accountList.replaceChildren(
    ...(accounts.length
      ? accounts.map((a) => {
          const balance = balances.get(a.id) ?? 0;
          return el("li", { className: "row" },
            el("div", { className: "row-main" }, el("strong", {}, a.name)),
            el("span", { className: `amount ${balance < 0 ? "negative" : ""}` }, formatMoney(balance)),
          );
        })
      : [el("li", { className: "empty" }, "No accounts yet.")]),
  );

  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const byCategory = new Map<string, number>();
  for (const t of monthTx) {
    if (t.type !== "expense") continue;
    const name = (t.categoryId && categoryNames.get(t.categoryId)) || "Uncategorized";
    byCategory.set(name, (byCategory.get(name) ?? 0) + t.amount);
  }
  const spending = [...byCategory].sort((a, b) => b[1] - a[1]);

  const spendingList = $<HTMLUListElement>("#spending-summary");
  spendingList.replaceChildren(
    ...(spending.length
      ? spending.map(([name, cents]) => {
          const fill = el("span");
          fill.style.width = `${(cents / spent) * 100}%`;
          return el("li", { className: "row" },
            el("div", { className: "row-main" }, el("strong", {}, name), el("div", { className: "bar" }, fill)),
            el("span", { className: "amount" }, formatMoney(cents)),
          );
        })
      : [el("li", { className: "empty" }, "No spending recorded this month.")]),
  );
}

render();
