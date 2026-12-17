import { db, accountBalances, type Account } from "./db.js";
import { addMonths, dueDate } from "./dates.js";
import { categoryIndex, groupIndex } from "./categoryTree.js";
import { spendingByCategory, foldSmallest, OTHER_KEY, type SpendingItem } from "./spending.js";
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

  const [accounts, balances, categories, groups, monthTx, bills] = await Promise.all([
    db.accounts.orderBy("name").toArray(),
    accountBalances(),
    db.categories.toArray(),
    db.categoryGroups.toArray(),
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

  spending = spendingByCategory(monthTx, categoryIndex(categories), groupIndex(groups));
  drawSpending();
}

// ---------------------------------------------------------------------------------------------------------------
// Spending by category: a bar list ("Default") or a doughnut with a legend. The choice is remembered.

type SpendingView = "default" | "doughnut";
const VIEW_KEY = "bb-spending-view";
const SVG_NS = "http://www.w3.org/2000/svg";
let spending: SpendingItem[] = [];
let view: SpendingView = storedView();
let selected: string | null = null; // the doughnut slice being pointed at or tapped

function storedView(): SpendingView {
  try {
    return localStorage.getItem(VIEW_KEY) === "doughnut" ? "doughnut" : "default";
  } catch {
    return "default";
  }
}

function setView(next: SpendingView): void {
  view = next;
  selected = null;
  try {
    if (next === "default") localStorage.removeItem(VIEW_KEY);
    else localStorage.setItem(VIEW_KEY, next);
  } catch {
    // Not remembered, but the switch still applies to this page view.
  }
  drawSpending();
}

for (const button of document.querySelectorAll<HTMLButtonElement>("#spending-view button[data-view]")) {
  button.addEventListener("click", () => setView(button.dataset.view as SpendingView));
}

const total = () => spending.reduce((sum, i) => sum + i.cents, 0);
const percent = (cents: number) => `${Math.round((cents / total()) * 100)}%`;

function drawSpending(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("#spending-view button[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  const list = $<HTMLUListElement>("#spending-summary");
  const doughnut = $("#spending-doughnut");
  $("#spending-view").hidden = spending.length === 0;
  if (spending.length === 0) {
    doughnut.hidden = true;
    list.hidden = false;
    list.replaceChildren(el("li", { className: "empty" }, "No spending recorded this month."));
    return;
  }
  list.hidden = view !== "default";
  doughnut.hidden = view !== "doughnut";
  if (view === "default") drawBars(list);
  else drawDoughnut(doughnut);
}

function drawBars(list: HTMLUListElement): void {
  const spent = total();
  list.replaceChildren(
    ...spending.map((item) => {
      const fill = el("span");
      fill.style.width = `${(item.cents / spent) * 100}%`;
      return el("li", { className: "row" },
        el("div", { className: "row-main" }, el("strong", {}, item.label), el("div", { className: "bar" }, fill)),
        el("span", { className: "amount" }, formatMoney(item.cents)),
      );
    }),
  );
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

// Each slice gets a colour slot in order (largest first); "Other" is grey. Slices are separated by a small
// surface-coloured gap, and the legend below names every slice with its amount, so colour is never the only cue.
function drawDoughnut(container: HTMLElement): void {
  const slices = foldSmallest(spending);
  const spent = total();
  const R = 48;
  const C = 2 * Math.PI * R;
  const GAP = slices.length > 1 ? 1.2 : 0; // about 2px at the drawn size
  const swatchClass = (item: SpendingItem, i: number) => (item.key === OTHER_KEY ? "other" : `s${i + 1}`);

  const ring = svg("g", { transform: "rotate(-90 60 60)" });
  ring.append(svg("circle", { class: "doughnut-track", cx: 60, cy: 60, r: R }));
  let start = 0;
  slices.forEach((item, i) => {
    const length = (item.cents / spent) * C;
    const slice = svg("circle", {
      class: `doughnut-slice ${swatchClass(item, i)}`,
      cx: 60,
      cy: 60,
      r: R,
      "stroke-dasharray": `${Math.max(length - GAP, 0.01)} ${C}`,
      "stroke-dashoffset": -start,
      "data-key": item.key,
    });
    if (selected && selected !== item.key) slice.classList.add("dim");
    ring.append(slice);
    start += length;
  });

  const focus = slices.find((s) => s.key === selected);
  const chart = svg("svg", { viewBox: "0 0 120 120", class: "doughnut-chart", role: "img" });
  chart.setAttribute("aria-label", `Spending by category, ${formatMoney(spent)} in total. The list below gives each amount.`);
  chart.append(
    ring,
    svg("text", { class: "doughnut-value", x: 60, y: 60 }, formatMoney(focus ? focus.cents : spent)),
    svg("text", { class: "doughnut-caption", x: 60, y: 74 }, focus ? `${shorten(focus.label, 16)} · ${percent(focus.cents)}` : "spent"),
  );
  chart.addEventListener("click", (event) => {
    const key = (event.target as Element).getAttribute("data-key");
    select(key !== null && key !== selected ? key : null);
  });

  const legend = el("ul", { className: "list doughnut-legend" },
    ...slices.flatMap((item, i) => {
      const isOther = item.key === OTHER_KEY;
      const open = selected === item.key;
      const button = el("button", { type: "button", className: "row-button legend-item", dataset: { key: item.key } },
        el("span", { className: "row-main" },
          el("span", { className: "legend-name" }, el("span", { className: `swatch ${swatchClass(item, i)}` }), el("strong", {}, item.label)),
          el("span", { className: "muted" }, isOther ? `${percent(item.cents)} · ${open ? "Hide" : "Show"} categories` : percent(item.cents)),
        ),
        el("span", { className: "amount" }, formatMoney(item.cents)),
      );
      // "Other" is a disclosure: it opens the list of what it holds right below it. The rest are toggle buttons.
      if (isOther) {
        button.setAttribute("aria-expanded", String(open));
        button.setAttribute("aria-controls", "other-breakdown");
      } else {
        button.setAttribute("aria-pressed", String(open));
      }
      button.addEventListener("click", () => select(open ? null : item.key));
      const row = el("li", { className: `row${selected && !open ? " dim" : ""}` }, button);
      if (!isOther || !open || !item.folded) return [row];
      return [row, el("li", { className: "other-breakdown" },
        el("ul", { className: "list", id: "other-breakdown", ariaLabel: `Categories in ${item.label}` },
          ...item.folded.map((sub) =>
            el("li", { className: "row" },
              el("span", { className: "row-main" }, el("strong", {}, sub.label), el("span", { className: "muted" }, percent(sub.cents))),
              el("span", { className: "amount" }, formatMoney(sub.cents)),
            ),
          ),
        ),
      )];
    }),
  );
  container.replaceChildren(chart, legend);
}

// The doughnut hole only fits a short name; the legend shows it in full.
const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function select(key: string | null): void {
  selected = key;
  // The legend is rebuilt, so put keyboard focus back on the row that was used.
  const focusedKey = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".legend-item")?.dataset.key;
  drawDoughnut($("#spending-doughnut"));
  if (focusedKey !== undefined) document.querySelector<HTMLElement>(`.legend-item[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
  // Tapping the grey slice opens the breakdown in the legend, which may be below the fold.
  if (key === OTHER_KEY) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("other-breakdown")?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }
}

onPrivacyChange(drawBalances);
render();
initBackupPanel();
