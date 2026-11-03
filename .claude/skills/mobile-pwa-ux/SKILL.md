---
name: mobile-pwa-ux
description: Mobile-first PWA UI/UX guidelines (touch targets, safe areas, bottom navigation, offline/loading states, install and update flows, manifest, accessibility). Use when designing, building, or reviewing any screen, component, CSS, manifest, or service-worker behavior in this app.
---

# Mobile PWA UI/UX

Design for a one-handed phone in standalone mode first; desktop is a bonus. When reviewing or building UI, walk the checklists below and call out any violation.

## 1. Layout and viewport
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`. Never disable zoom.
- Pad fixed headers/footers/bottom bars with `env(safe-area-inset-top|right|bottom|left)` (notch, home indicator).
- Use `100dvh` (fallback `100vh`) for full-height layouts; `100vh` clips under mobile browser chrome.
- Design at 360-430px wide. Single column, fluid widths, no horizontal page scroll. Use `rem`/`clamp()` for type and spacing.
- Prevent rubber-band/pull-to-refresh fighting your own scrolling with `overscroll-behavior: contain` on inner scrollers; set `-webkit-tap-highlight-color` and `touch-action: manipulation` on controls to kill the 300ms delay and double-tap zoom.

## 2. Touch and ergonomics
- Tap targets at least 44x44 CSS px (iOS HIG) and preferably 48x48 (Material); keep at least 8px between adjacent targets. Enlarge hit areas with padding, not just the icon.
- Put primary actions in the thumb zone (bottom third). Top corners are hard to reach: avoid placing frequent actions there.
- Primary navigation: bottom tab bar with 3-5 destinations, icon + label, clear active state. Fold secondary items into a "More" or settings view.
- Gestures (swipe between pages, swipe to delete) must never be the only way to do something: always provide a visible button. Make destructive swipes undoable.
- Text inputs: set correct `type`, `inputmode`, `autocomplete`, and `enterkeyhint` (e.g. `inputmode="decimal"` for money). Input font size >= 16px or iOS Safari zooms on focus. Keep the focused field visible above the keyboard (use `visualViewport` or `scrollIntoView`).
- Use native controls where possible (`<select>`, `<input type="date">`, `<dialog>`) for accessible, familiar behavior.

## 3. Visual design
- Establish tokens (CSS custom properties) for color, spacing (4/8px scale), radius, elevation, and type; no one-off magic numbers.
- Support light and dark via `prefers-color-scheme`; set `<meta name="theme-color">` per scheme and keep the manifest `theme_color`/`background_color` matching to avoid a flash on launch.
- Contrast: 4.5:1 for body text, 3:1 for large text and UI boundaries (WCAG 2.1 AA). Never use color alone to convey meaning (e.g. red/green money): add a sign, icon, or label.
- Typography: system font stack, 16px base, line-height 1.4-1.6, tabular numerals (`font-variant-numeric: tabular-nums`) for amounts so columns align.
- Honor `prefers-reduced-motion`. Animations 150-300ms, transform/opacity only.
- Prioritize content: one primary action per screen, progressive disclosure for the rest, drop non-essential chrome and clutter on small screens.

## 4. Standalone / app-like feel
- Manifest: `display: "standalone"`, `start_url`, `scope`, `id`, `name`, `short_name`, `theme_color`, `background_color`, `orientation` only if truly required, icons 192 and 512 (PNG) plus a `purpose: "maskable"` icon (keep key art inside the central 80% safe zone), and `shortcuts` for frequent actions.
- iOS extras: `apple-touch-icon` (180x180), `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`.
- With no browser chrome there is no back button: provide visible in-app back/close on every sub-view, and keep the History API in sync so the Android system back gesture works as expected (close sheets/modals before leaving the page).
- Disable accidental text selection and long-press callouts on controls (`user-select: none`, `-webkit-touch-callout: none`), but keep selection on content users may copy.
- Use bottom sheets/action sheets instead of centered desktop modals on phones. Trap focus, close on Esc/back/scrim tap.

## 5. Performance and loading
- Budget: interactive in under ~3s on mid-range phone over 4G; keep JS small, defer non-critical scripts, lazy-load below-the-fold work.
- Show skeleton UI (not blank screens or lone spinners) while content loads; keep layout stable (reserve space, avoid CLS).
- Respond to every tap within 100ms: pressed state immediately, optimistic UI updates, and rollback with a message on failure.
- Virtualize or paginate long lists (transactions).

## 6. Offline and data
- Service worker precaches the app shell; use cache-first for static assets and stale-while-revalidate (or network-first) for data. Version caches and delete old ones on activate.
- Offline-first for local data (IndexedDB/Dexie): the app must be fully usable with no network. Never show a generic "no connection" wall; show the user's data and a subtle offline indicator.
- Request persistent storage (`navigator.storage.persist()`), and give users export/backup (JSON/CSV) since browsers can evict site data, especially iOS Safari.
- Save as the user goes; never lose a half-filled form on reload or app switch (draft state).

## 7. Install and updates
- Don't prompt to install on first load. Capture `beforeinstallprompt`, show a contextual, dismissible install affordance after the user has gotten value (e.g. after saving a first transaction). On iOS (no prompt event) show brief "Share > Add to Home Screen" instructions.
- Updates: detect a waiting service worker and show a non-blocking "Update available" toast with a Reload action. Never reload mid-task or mid-form.

## 8. Accessibility
- Semantic HTML first (`<nav>`, `<main>`, `<button>`, `<label for>`); ARIA only to fill gaps. Every icon-only button has an `aria-label`.
- Visible `:focus-visible` outlines; logical tab order; modals set focus on open and restore it on close.
- Announce async results (saved, error, undo) with an `aria-live="polite"` region.
- Layout survives 200% text zoom and system font scaling; test with VoiceOver/TalkBack.
- Forms: visible labels (not placeholder-only), inline errors tied via `aria-describedby`, clear recovery text.

## 9. Content and microcopy
- Short, specific, action-first labels ("Add transaction", not "Submit"). Empty states say what the screen is for and offer the next action. Error messages say what happened and how to fix it. Confirm destructive actions by naming what is deleted, or better, offer Undo.

## 10. Test before calling it done
- Chrome DevTools device emulation at 360x640, 390x844, 430x932 and landscape; throttle to Slow 4G; toggle Offline.
- Lighthouse: PWA/installability, Accessibility >= 90, Performance on mobile profile.
- Real device check on iOS Safari (home-screen install) and Android Chrome: safe areas, keyboard overlap, back gesture, status bar, launch splash.

## References
- web.dev PWA guides: https://web.dev/learn/pwa
- MDN, Progressive web apps: https://developer.mozilla.org/docs/Web/Progressive_web_apps
- Apple Human Interface Guidelines (touch targets, navigation): https://developer.apple.com/design/human-interface-guidelines
- Material Design 3 (48dp targets, bottom navigation): https://m3.material.io
- WCAG 2.1 AA: https://www.w3.org/TR/WCAG21/
- Microsoft, 28 best practices for PWA UI/UX: https://dev.to/azure/28-best-practices-for-pwa-uiux-177j
