import { enableSwipeNavigation } from "./swipe.js";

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

// "Hide accounts" masks account balances everywhere. Transactions and monthly totals stay visible.
// The flag lives in memory so the toggle works even when storage is unavailable; storage only
// makes it survive a reload.
const HIDE_KEY = "bb-hide-accounts";

function storedHidden(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === "1";
  } catch {
    return false;
  }
}

let hidden = storedHidden();

export function isPrivate(): boolean {
  return hidden;
}

function setPrivate(next: boolean): void {
  hidden = next;
  try {
    if (next) localStorage.setItem(HIDE_KEY, "1");
    else localStorage.removeItem(HIDE_KEY);
  } catch {
    // Not remembered, but the toggle still applies to this page view.
  }
  window.dispatchEvent(new Event("privacychange"));
}

// Like formatMoney, but shows a mask while accounts are hidden.
export function formatBalance(cents: number): string {
  return hidden ? "••••" : formatMoney(cents);
}

// Pages call this to redraw whenever the Hide accounts toggle flips.
export function onPrivacyChange(render: () => void): void {
  window.addEventListener("privacychange", render);
}

function addPrivacyToggle(): void {
  const header = document.querySelector<HTMLElement>(".app-header");
  if (!header) return;
  const button = el("button", { type: "button", className: "privacy-toggle" });
  const sync = () => {
    button.textContent = hidden ? "Show accounts" : "Hide accounts";
    button.setAttribute("aria-pressed", String(hidden));
  };
  button.addEventListener("click", () => setPrivate(!hidden));
  window.addEventListener("privacychange", sync);
  // Another open tab or window flipped it.
  window.addEventListener("storage", (event) => {
    if (event.key !== HIDE_KEY || storedHidden() === hidden) return;
    hidden = storedHidden();
    window.dispatchEvent(new Event("privacychange"));
  });
  sync();
  header.append(button);
}

// `omitCurrentYear` drops the year for dates in this year, which keeps dense lists to fewer wrapped lines.
export function formatDate(isoDate: string, options: { omitCurrentYear?: boolean; now?: Date } = {}): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const sameYear = y === (options.now ?? new Date()).getFullYear();
  const showYear = !(options.omitCurrentYear && sameYear);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(showYear && { year: "numeric" }) });
}

// A small button beside a list row. The label names the item, so a screen reader hears "Pay Visa"
// instead of the same bare "Pay" on every row.
export function rowAction(action: string, id: string, label: string, glyph: string, subject: string, danger = false): HTMLButtonElement {
  return el("button", { type: "button", className: danger ? "link danger" : "link", title: label, ariaLabel: `${label} ${subject}`, dataset: { action, id } }, glyph);
}

// A list row that is itself one button: tapping anywhere on it opens the item for editing.
// Children must be phrasing content (spans, strong), since they sit inside a <button>.
export function rowButton(id: string, ...children: Child[]): HTMLButtonElement {
  return el("button", { type: "button", className: "row-button", dataset: { action: "open", id } }, ...children);
}

export interface Popup {
  open(): void;
  close(): void;
}

// Pop-up forms are native <dialog>s opened with showModal(). The browser traps focus inside, closes them on
// Escape and the Android back gesture, and returns focus to the button that opened them. This adds closing
// from any [data-close] button and from a tap on the backdrop, and runs onClose however the dialog closed,
// so the page can reset its form.
export function popup(dialog: HTMLDialogElement, onClose: () => void): Popup {
  // The dialog box has no padding of its own, so a click whose target is the dialog landed on the backdrop.
  // Both ends of the click must be there: a drag that starts in a field and ends outside shouldn't close it.
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener("click", (event) => {
    const target = event.target as Element;
    if ((target === dialog && pressedBackdrop) || target.closest("[data-close]")) dialog.close();
  });
  // The close event arrives a moment after close(). If the pop-up was reopened in between (a quick tap on
  // another row), resetting now would wipe the item that was just loaded.
  dialog.addEventListener("close", () => {
    if (!dialog.open) onClose();
  });
  return {
    open() {
      if (!dialog.open) dialog.showModal();
      // Focus the dialog itself rather than its first field, so a phone doesn't throw up the keyboard
      // over a form the user may only want to read.
      dialog.focus();
    },
    close() {
      dialog.close();
    },
  };
}

// Brings the form into view when an item is picked for editing, without animating for people who asked for less motion.
export function scrollToForm(form: HTMLElement): void {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  form.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
}

// Writes into a form's message line; pages with a second form pass that form's message id.
export function setMessage(text: string, kind: "error" | "info" = "error", boxId = "form-message"): void {
  const box = $(`#${boxId}`);
  box.textContent = text;
  box.className = `form-message ${text ? kind : ""}`;
}

// Screen readers only reliably announce changes to a live region that already exists, so one is created
// at page start and the toast's message is mirrored into it.
function addStatusRegion(): void {
  const region = el("div", { id: "sr-status", className: "sr-only" });
  region.setAttribute("role", "status");
  region.setAttribute("aria-live", "polite");
  document.body.append(region);
}

function announce(message: string): void {
  const region = document.querySelector<HTMLElement>("#sr-status");
  if (!region) return;
  region.textContent = "";
  window.setTimeout(() => (region.textContent = message), 50); // empty first so a repeated message is read again
}

// Deletes happen straight away and a toast offers Undo, instead of a blocking confirm() dialog.
const TOAST_MS = 6000;
let toastTimer: number | undefined;

export function showUndoToast(message: string, undo: () => Promise<void>): void {
  let toast = document.querySelector<HTMLElement>(".toast");
  if (!toast) {
    toast = el("div", { className: "toast", hidden: true });
    document.body.append(toast);
  }
  const hide = () => {
    toast.hidden = true;
    toast.replaceChildren();
  };
  const undoButton = el("button", { type: "button", className: "link", textContent: "Undo" });
  undoButton.addEventListener("click", async () => {
    window.clearTimeout(toastTimer);
    hide();
    await undo();
  });
  toast.replaceChildren(el("span", { textContent: message }), undoButton);
  toast.hidden = false;
  announce(message);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hide, TOAST_MS);
}

// Asks the browser not to evict the local database under storage pressure (it may decline silently).
function requestPersistentStorage(): void {
  navigator.storage?.persist?.().catch(() => {});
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

// Cards marked data-collapsible fold up to just their heading. The state is remembered per page.
// The heading's contents move into a real <button>, so it keeps its heading role and gets keyboard
// and screen-reader behaviour (aria-expanded) for free.
function makeCollapsible(card: HTMLElement, page: string): void {
  const heading = card.querySelector<HTMLElement>(":scope > h2");
  if (!heading) return;
  const key = `bb-collapsed:${page}:${heading.firstChild?.textContent?.trim()}`;

  const toggleButton = el("button", { type: "button", className: "collapse-toggle" });
  toggleButton.append(...heading.childNodes);
  heading.append(toggleButton);

  const set = (collapsed: boolean) => {
    card.classList.toggle("collapsed", collapsed);
    toggleButton.setAttribute("aria-expanded", String(!collapsed));
  };
  const save = (collapsed: boolean) => {
    try {
      if (collapsed) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch {
      // Storage can be unavailable; the card still folds, it just isn't remembered.
    }
  };

  let saved = false;
  try {
    saved = localStorage.getItem(key) === "1";
  } catch {
    // Treat unreadable storage as "expanded".
  }
  set(saved);

  const toggle = () => {
    const collapsed = !card.classList.contains("collapsed");
    set(collapsed);
    save(collapsed);
  };
  toggleButton.addEventListener("click", toggle);
}

export function initPage(): void {
  const page = location.pathname.split("/").pop() || "index.html";
  redirectToStartPage(page);
  addPrivacyToggle();
  enableSwipeNavigation();
  addStatusRegion();
  requestPersistentStorage();
  for (const card of document.querySelectorAll<HTMLElement>(".card[data-collapsible]")) makeCollapsible(card, page);
  for (const link of document.querySelectorAll<HTMLAnchorElement>("nav.tabs a")) {
    if (link.getAttribute("href") === page) link.setAttribute("aria-current", "page");
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register(serviceWorkerUrl()).catch((err) => console.warn("Service worker failed to register", err));
  }
}

// The Content Security Policy enforces Trusted Types, so the service worker URL has to come from a policy. The
// policy only ever allows this one file; browsers without Trusted Types just get the plain string.
function serviceWorkerUrl(): string {
  const tt = (window as unknown as { trustedTypes?: { createPolicy(name: string, rules: { createScriptURL(url: string): string }): { createScriptURL(url: string): string } } }).trustedTypes;
  if (!tt) return "sw.js";
  const policy = tt.createPolicy("budgetbrotha", {
    createScriptURL: (url) => {
      if (url !== "sw.js") throw new TypeError("Blocked script URL");
      return url;
    },
  });
  return policy.createScriptURL("sw.js");
}
