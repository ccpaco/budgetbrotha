// Network-first service worker: always tries for fresh files, falls back to the cache when offline.
// Bump CACHE when the file list changes.
const CACHE = "budgetbrotha-v12";

const APP_SHELL = [
  "./",
  "index.html",
  "accounts.html",
  "transactions.html",
  "categories.html",
  "bills.html",
  "styles.css",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "vendor/dexie.mjs",
  "js/db.js",
  "js/backup.js",
  "js/backupPanel.js",
  "js/balances.js",
  "js/billing.js",
  "js/payments.js",
  "js/categoryTree.js",
  "js/spending.js",
  "js/dates.js",
  "js/pickers.js",
  "js/ui.js",
  "js/swipe.js",
  "js/bills.js",
  "js/home.js",
  "js/accounts.js",
  "js/transactions.js",
  "js/categories.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// A slow or flaky connection (not just no connection) shouldn't hold the app up: when a cached copy
// exists, the network gets this long before the cached copy is used instead.
const NETWORK_TIMEOUT_MS = 4000;

async function networkFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  const controller = cached ? new AbortController() : null;
  const timer = controller && setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  try {
    const response = await fetch(request, controller ? { signal: controller.signal } : undefined);
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  } catch (error) {
    if (cached) return cached;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(networkFirst(request));
});
