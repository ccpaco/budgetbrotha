import { test } from "node:test";
import assert from "node:assert/strict";
import { today, nowStamp, monthOf, addMonths, dueDate, ordinal } from "../js/dates.js";

test("monthOf takes the YYYY-MM part", () => {
  assert.equal(monthOf("2026-11-09"), "2026-11");
});

test("addMonths moves forward and back across year boundaries", () => {
  assert.equal(addMonths("2026-11", 1), "2026-12");
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
  assert.equal(addMonths("2026-03", -14), "2025-01");
  assert.equal(addMonths("2026-05", 0), "2026-05");
});

test("dueDate clamps to the last day of the month", () => {
  assert.equal(dueDate("2026-02", 31), "2026-02-28");
  assert.equal(dueDate("2028-02", 31), "2028-02-29"); // leap year
  assert.equal(dueDate("2026-04", 31), "2026-04-30");
  assert.equal(dueDate("2026-01", 31), "2026-01-31");
  assert.equal(dueDate("2026-06", 5), "2026-06-05");
});

test("ordinal handles the teens and the usual suffixes", () => {
  const got = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 30, 31].map(ordinal);
  assert.deepEqual(got, ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "30th", "31st"]);
});

test("nowStamp is a sortable local timestamp that starts with today()", () => {
  const stamp = nowStamp();
  assert.match(stamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$/);
  assert.equal(stamp.slice(0, 10), today());
});
