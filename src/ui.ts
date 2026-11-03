// Small DOM and formatting helpers shared by every page.

export function $<T extends Element = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}

export function field<T extends HTMLInputElement | HTMLSelectElement = HTMLInputElement>(
  form: HTMLFormElement,
  name: string,
): T {
  const found = form.elements.namedItem(name);
  if (!found) throw new Error(`Missing form field: ${name}`);
  return found as T;
}

type Child = Node | string | null | undefined | false;

// Builds elements with textContent (never innerHTML) so user-entered text can't inject markup.
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { dataset?: Record<string, string> } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const { dataset, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  if (dataset) Object.assign(node.dataset, dataset);
  for (const child of children) {
    if (child) node.append(child);
  }
  return node;
}

const currency = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });

export function formatMoney(cents: number): string {
  return currency.format(cents / 100);
}

// Accepts input like "12", "12.5", "$1,234.56" or "-40". Returns cents, or null if invalid.
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (cleaned === "" || !/^-?\d*\.?\d{0,2}$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function setMessage(text: string, kind: "error" | "info" = "error"): void {
  const box = $("#form-message");
  box.textContent = text;
  box.className = `form-message ${text ? kind : ""}`;
}

// Transactions is the start page: the first page opened in a session redirects there if it is Home.
function redirectToStartPage(page: string): void {
  try {
    const started = sessionStorage.getItem("bb-started");
    sessionStorage.setItem("bb-started", "1");
    if (!started && page === "index.html") location.replace("transactions.html");
  } catch {
    // sessionStorage can be unavailable; just stay on the page that was opened.
  }
}

export function initPage(): void {
  const page = location.pathname.split("/").pop() || "index.html";
  redirectToStartPage(page);
  for (const link of document.querySelectorAll<HTMLAnchorElement>("nav.tabs a")) {
    if (link.getAttribute("href") === page) link.setAttribute("aria-current", "page");
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch((err) => console.warn("Service worker failed to register", err));
  }
}
