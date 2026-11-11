import { test } from "node:test";
import assert from "node:assert/strict";
import { swipeStep } from "../js/swipe.js";

const WIDTH = 390;

test("a clear leftward swipe asks for the next tab, rightward the previous", () => {
  assert.equal(swipeStep(-120, 10, 300, WIDTH), 1);
  assert.equal(swipeStep(120, -10, 100, WIDTH), -1);
});

test("short movements are ignored", () => {
  assert.equal(swipeStep(-59, 0, 300, WIDTH), 0);
  assert.equal(swipeStep(-60, 0, 300, WIDTH), 1);
});

test("mostly-vertical or diagonal movements are ignored", () => {
  assert.equal(swipeStep(-100, 80, 300, WIDTH), 0); // scrolling with some drift
  assert.equal(swipeStep(-100, 50, 300, WIDTH), 1); // exactly 2:1 still counts
  assert.equal(swipeStep(-100, 51, 300, WIDTH), 0);
});

test("swipes that start at a screen edge are left to the system back gesture", () => {
  assert.equal(swipeStep(120, 0, 10, WIDTH), 0);
  assert.equal(swipeStep(-120, 0, WIDTH - 10, WIDTH), 0);
  assert.equal(swipeStep(120, 0, 24, WIDTH), -1);
});
