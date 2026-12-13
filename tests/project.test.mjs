// Catches the easy-to-forget wiring: files missing from the service worker's precache list, broken
// manifest references, and pages missing the tags every page needs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";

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

// Security: the Content Security Policy and the rules that keep imported or typed text from ever running as code.
test("every page sets a strict Content Security Policy before any script", () => {
  for (const page of pages) {
    const html = read(page);
    const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    assert.ok(meta, `${page}: missing CSP meta tag`);
    const csp = meta[1];
    assert.ok(html.indexOf(meta[0]) < html.indexOf("<script"), `${page}: CSP must come before the first script`);
    for (const directive of ["default-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "require-trusted-types-for 'script'"]) {
      assert.ok(csp.includes(directive), `${page}: CSP is missing ${directive}`);
    }
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|unsafe-hashes|\*|blob:/, `${page}: CSP must not loosen script or style rules`);
    // data: is allowed for images only (the nav icons are inline SVGs in styles.css); never for scripts or styles.
    for (const directive of csp.split(";").map((d) => d.trim()).filter((d) => d.includes("data:"))) {
      assert.match(directive, /^img-src /, `${page}: data: is only allowed in img-src`);
    }

    // The only inline script allowed is the import map, and its hash must be the one the policy lists.
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)];
    assert.equal(inline.length, 1, `${page}: only the import map may be an inline script`);
    assert.match(inline[0][0], /<script type="importmap">/, `${page}: the inline script must be the import map`);
    const hash = crypto.createHash("sha256").update(inline[0][1]).digest("base64");
    assert.ok(csp.includes(`'sha256-${hash}'`), `${page}: CSP hash doesn't match the import map`);
  }
});

test("pages have no inline event handlers, inline styles or javascript: URLs", () => {
  for (const page of pages) {
    const html = read(page);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${page}: inline event handler`);
    assert.doesNotMatch(html, /\sstyle\s*=/i, `${page}: inline style attribute`);
    assert.doesNotMatch(html, /javascript:/i, `${page}: javascript: URL`);
  }
});

test("source never uses HTML-string or code-string sinks", () => {
  const banned = /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\b|setTimeout\(\s*["'`]|setInterval\(\s*["'`]/;
  for (const name of fs.readdirSync(new URL("src/", root))) {
    const source = read(`src/${name}`).replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(source, banned, `src/${name} uses a banned sink`);
  }
});

test("source files contain no invisible bidi or zero-width characters (Trojan Source)", () => {
  const invisible = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
  const files = [
    ...fs.readdirSync(new URL("src/", root)).map((name) => `src/${name}`),
    ...fs.readdirSync(new URL("tests/", root)).map((name) => `tests/${name}`),
    ...pages,
    "sw.js",
  ];
  for (const file of files) assert.doesNotMatch(read(file), invisible, `${file} contains an invisible character; write it as a \\u escape`);
});
