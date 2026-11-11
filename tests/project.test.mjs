// Catches the easy-to-forget wiring: files missing from the service worker's precache list, broken
// manifest references, and pages missing the tags every page needs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");
const exists = (path) => fs.existsSync(new URL(path, root));

const appShell = [...read("sw.js").matchAll(/^\s+"([^"]+)",$/gm)].map((m) => m[1]);
const pages = fs.readdirSync(root).filter((name) => name.endsWith(".html"));

test("every compiled script is in the service worker's APP_SHELL", () => {
  const scripts = fs.readdirSync(new URL("src/", root)).map((name) => `js/${name.replace(/\.ts$/, ".js")}`);
  for (const script of scripts) assert.ok(appShell.includes(script), `${script} is missing from APP_SHELL in sw.js`);
});

test("every APP_SHELL entry exists on disk", () => {
  for (const entry of appShell.filter((e) => e !== "./")) assert.ok(exists(entry), `${entry} is listed in sw.js but not found`);
});

test("every page is in APP_SHELL", () => {
  for (const page of pages) assert.ok(appShell.includes(page), `${page} is missing from APP_SHELL in sw.js`);
});

test("manifest icons, start_url and shortcuts point at real files", () => {
  const manifest = JSON.parse(read("manifest.webmanifest"));
  for (const icon of manifest.icons) assert.ok(exists(icon.src), `icon ${icon.src} not found`);
  const targets = [manifest.start_url, ...(manifest.shortcuts ?? []).map((s) => s.url)];
  for (const target of targets) assert.ok(exists(target.replace(/^\.\//, "")), `${target} not found`);
  for (const shortcut of manifest.shortcuts ?? []) for (const icon of shortcut.icons ?? []) assert.ok(exists(icon.src), `icon ${icon.src} not found`);
  assert.ok(manifest.id, "manifest should set an id so changing start_url doesn't change the app's identity");
});

test("every page has the viewport, manifest, theme colour and a labelled nav", () => {
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /<meta name="viewport"[^>]*viewport-fit=cover/, `${page}: viewport`);
    assert.match(html, /<link rel="manifest"/, `${page}: manifest link`);
    assert.match(html, /<meta name="theme-color"[^>]*prefers-color-scheme: dark/, `${page}: dark theme-color`);
    assert.match(html, /<link rel="apple-touch-icon"/, `${page}: apple-touch-icon`);
    assert.match(html, /<nav class="tabs" aria-label="Main">/, `${page}: nav label`);
  }
});

test("every page's nav lists the same five tabs", () => {
  const nav = (html) => [...html.matchAll(/<nav class="tabs"[\s\S]*?<\/nav>/g)][0][0].replace(/\s+/g, " ");
  const first = nav(read(pages[0]));
  for (const page of pages) assert.equal(nav(read(page)), first, `${page}: nav differs from ${pages[0]}`);
});
