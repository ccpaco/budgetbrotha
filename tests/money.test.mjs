import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMoney, centsToInput } from "../js/ui.js";

test("parseMoney returns integer cents for plain and formatted amounts", () => {
  assert.equal(parseMoney("12"), 1200);
  assert.equal(parseMoney("12.5"), 1250);
  assert.equal(parseMoney("$1,234.56"), 123456);
  assert.equal(parseMoney(" 42.50 "), 4250);
  assert.equal(parseMoney(".99"), 99);
});

test("parseMoney keeps negatives and avoids floating-point drift", () => {
  assert.equal(parseMoney("-40"), -4000);
  assert.equal(parseMoney("-0.07"), -7);
  assert.equal(parseMoney("19.99"), 1999);
  assert.equal(parseMoney("1.15"), 115);
});

test("parseMoney rejects anything that is not a money amount", () => {
  for (const bad of ["", "   ", "abc", "1.234", "1.2.3", "12abc", "--5", "$"]) {
    assert.equal(parseMoney(bad), null, `expected ${JSON.stringify(bad)} to be rejected`);
  }
});

test("centsToInput round-trips through parseMoney", () => {
  assert.equal(centsToInput(123456), "1234.56");
  assert.equal(centsToInput(-30000), "-300.00");
  assert.equal(centsToInput(5), "0.05");
  for (const cents of [0, 1, 99, 100, 123456, -7, -30000]) {
    assert.equal(parseMoney(centsToInput(cents)), cents);
  }
});
