import { db, accountBalances, type Account } from "./db.js";
import { addMonths, dueDate } from "./dates.js";
import { categoryIndex, parentOf } from "./categoryTree.js";
import { initBackupPanel } from "./backupPanel.js";
import { $, el, initPage, formatMoney, formatBalance, formatDate, onPrivacyChange } from "./ui.js";

initPage();

// Only the balances depend on Hide accounts, so toggling it redraws them from the last load
// instead of querying the whole database again.
let loaded: { accounts: Account[]; balances: Map<string, number> } | null = null;

function drawBalances(): void {
  if (!loaded) return;
  const { accounts, balances } = loaded;
  const total = [...balances.values()].reduce((sum, b) => sum + b, 0);
  $("#total-balance").textContent = formatBalance(total);

  $<HTMLUListElement>("#account-summary").replaceChildren(
    ...(accounts.length
      ? accounts.map((a) => {
          const balance = balances.get(a.id) ?? 0;
          return el("li", { className: "row" },
            el("div", { className: "row-main" }, el("strong", {}, a.name)),
            el("span", { className: `amount ${balance < 0 ? "negative" : ""}` }, formatBalance(balance)),
          );
        })
      : [el("li", { className: "empty" }, "No accounts yet.")]),
  );
}

async function render(): Promise<void> {
  const now = new Date();
  const monthPrefix = now.toLocaleDateString("en-CA").slice(0, 7); // YYYY-MM
  $("#month-label").textContent = now.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const [accounts, balances, categories, monthTx, bills] = await Promise.all([
    db.accounts.orderBy("name").toArray(),
    accountBalances(),
    db.categories.toArray(),
    db.transactions.where("date").startsWith(monthPrefix).toArray(),
    db.bills.toArray(),
  ]);

  // Due bills were already posted on startup, so anything whose next month is this month is still to come.
  const upcoming = bills
    .filter((b) => b.active && addMonths(b.lastPostedMonth, 1) === monthPrefix)
    .map((b) => ({ ...b, due: dueDate(monthPrefix, b.dayOfMonth) }))
    .sort((a, b) => a.due.localeCompare(b.due));
  const upcomingTotal = upcoming.reduce((sum, b) => sum + (b.type === "income" ? b.amount : -b.amount), 0);

  $("#upcoming-total").textContent = upcoming.length ? `· ${formatMoney(upcomingTotal)}` : "";
  $<HTMLUListElement>("#upcoming-bills").replaceChildren(
    ...(upcoming.length
      ? upcoming.map((b) =>
          el("li", { className: "row" },
            el("div", { className: "row-main" },
              el("strong", {}, b.name),
              el("span", { className: "muted" }, `Due ${formatDate(b.due)}`),
            ),
            el("span", { className: `amount ${b.type === "income" ? "positive" : "negative"}` },
              formatMoney(b.type === "income" ? b.amount : -b.amount),
            ),
          ),
        )
      : [el("li", { className: "empty" }, "Nothing else due this month.")]),
  );

  loaded = { accounts, balances };
  drawBalances();

  const income = monthTx.filter((t) => t.type === "income").reduce((sum, t) => sum + t.amount, 0);
  const spent = monthTx.filter((t) => t.type === "expense").reduce((sum, t) => sum + t.amount, 0);

  $("#month-income").textContent = formatMoney(income);
  $("#month-spent").textContent = formatMoney(spent);

  // Spending rolls up to the parent category, so subcategories don't scatter the summary.
  const categoryIds = categoryIndex(categories);
  const byCategory = new Map<string, number>();
  for (const t of monthTx) {
    if (t.type !== "expense") continue;
    const name = parentOf(categoryIds, t.categoryId)?.name ?? "Uncategorized";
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

onPrivacyChange(drawBalances);
render();
initBackupPanel();
