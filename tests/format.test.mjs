import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate } from "../js/ui.js";

const now = new Date(2026, 10, 10);

test("formatDate shows the year by default", () => {
  assert.match(formatDate("2026-11-09"), /2026/);
  assert.match(formatDate("2025-03-01"), /2025/);
});

test("omitCurrentYear drops the year only for dates in the current year", () => {
  assert.doesNotMatch(formatDate("2026-11-09", { omitCurrentYear: true, now }), /2026/);
  assert.match(formatDate("2025-12-31", { omitCurrentYear: true, now }), /2025/);
});

test("formatDate keeps the day the user entered, with no timezone shift", () => {
  assert.match(formatDate("2026-01-01", { now }), /\b1\b/);
  assert.match(formatDate("2026-12-31", { now }), /\b31\b/);
});
