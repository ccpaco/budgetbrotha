// Swipe left/right to move between the tabs in the bottom nav (Home, Accounts, Transactions, ...).

const MIN_DISTANCE = 60; // px the finger must travel horizontally
const DIRECTION_RATIO = 2; // ...and it must be this much more horizontal than vertical
const EDGE_GUARD = 24; // px: swipes starting this close to a screen edge belong to the system back/forward gesture

// Which tab a finger movement asks for: 1 for the next tab (swipe left), -1 for the previous one
// (swipe right), 0 when it wasn't a deliberate horizontal swipe.
export function swipeStep(dx: number, dy: number, startX: number, viewportWidth: number): -1 | 0 | 1 {
  if (startX < EDGE_GUARD || startX > viewportWidth - EDGE_GUARD) return 0;
  if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * DIRECTION_RATIO) return 0;
  return dx < 0 ? 1 : -1;
}

function scrollsHorizontally(node: Element | null): boolean {
  for (; node && node !== document.body; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

export function enableSwipeNavigation(): void {
  const tabs = [...document.querySelectorAll<HTMLAnchorElement>("nav.tabs a")];

  let start: { x: number; y: number } | null = null;

  // Don't swipe away from a form the user has typed into: the draft would be lost. Resetting the form
  // (after a save or Cancel) clears this, because `reset` bubbles up to the document.
  let hasDraft = false;
  document.addEventListener("input", (event) => {
    if ((event.target as Element).closest("form")) hasDraft = true;
  });
  document.addEventListener("reset", () => {
    hasDraft = false;
  });

  document.addEventListener(
    "touchstart",
    (event) => {
      const target = event.target as Element;
      // A swipe inside an open pop-up belongs to the pop-up, not the page behind it.
      const ignore = event.touches.length !== 1 || target.closest("input, select, textarea, dialog") || scrollsHorizontally(target);
      start = ignore ? null : { x: event.touches[0].clientX, y: event.touches[0].clientY };
    },
    { passive: true },
  );

  document.addEventListener(
    "touchend",
    (event) => {
      if (!start || hasDraft) return;
      const step = swipeStep(event.changedTouches[0].clientX - start.x, event.changedTouches[0].clientY - start.y, start.x, window.innerWidth);
      start = null;
      if (step === 0) return;

      // No wrap-around at the ends.
      const current = tabs.findIndex((a) => a.getAttribute("aria-current") === "page");
      const next = current < 0 ? undefined : tabs[current + step];
      if (next) location.href = next.href;
    },
    { passive: true },
  );
}
