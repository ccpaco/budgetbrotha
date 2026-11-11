// Swipe left/right to move between the tabs in the bottom nav (Home, Accounts, Transactions, ...).

const MIN_DISTANCE = 60; // px the finger must travel horizontally
const DIRECTION_RATIO = 2; // ...and it must be this much more horizontal than vertical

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
      const ignore = event.touches.length !== 1 || target.closest("input, select, textarea") || scrollsHorizontally(target);
      start = ignore ? null : { x: event.touches[0].clientX, y: event.touches[0].clientY };
    },
    { passive: true },
  );

  document.addEventListener(
    "touchend",
    (event) => {
      if (!start || hasDraft) return;
      const dx = event.changedTouches[0].clientX - start.x;
      const dy = event.changedTouches[0].clientY - start.y;
      start = null;
      if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * DIRECTION_RATIO) return;

      // Swiping left reveals the next tab, swiping right the previous one. No wrap-around at the ends.
      const current = tabs.findIndex((a) => a.getAttribute("aria-current") === "page");
      const next = current < 0 ? undefined : tabs[current + (dx < 0 ? 1 : -1)];
      if (next) location.href = next.href;
    },
    { passive: true },
  );
}
