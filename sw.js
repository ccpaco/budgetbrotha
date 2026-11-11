// Network-first service worker: always tries for fresh files, falls back to the cache when offline.
// Bump CACHE when the file list changes.
const CACHE = "budgetbrotha-v5";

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
  "js/balances.js",
  "js/billing.js",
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

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});
