import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_FORMAT,
  MAX_BACKUP_BYTES,
  NAME_MAX,
  DESCRIPTION_MAX,
  createBackup,
  serializeBackup,
  backupFileName,
  parseBackup,
} from "../js/backup.js";

// Fixed UUIDs so failures are reproducible.
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CHK = uuid(1);
const VISA = uuid(2);
const FOOD = uuid(10);
const GROC = uuid(11);
const PAY = uuid(12);
const RENT_BILL = uuid(20);
const FOOD_GROUP = uuid(40);
const INCOME_GROUP = uuid(41);

const sample = () => ({
  accounts: [
    { id: CHK, name: "Checking", type: "checking", openingBalance: 250000, balanceAsOf: "2026-11-01T09:30:00.000", createdAt: "2026-10-01T08:00:00.000" },
    { id: VISA, name: "Visa", type: "credit", openingBalance: -30000, createdAt: "2026-10-01T08:01:00.000" },
  ],
  categoryGroups: [
    { id: FOOD_GROUP, name: "Food", kind: "expense" },
    { id: INCOME_GROUP, name: "Income", kind: "income" },
  ],
  categories: [
    { id: FOOD, name: "Dining Out", kind: "expense", groupId: FOOD_GROUP },
    { id: GROC, name: "Groceries", kind: "expense", groupId: FOOD_GROUP, bucket: "need" },
    { id: PAY, name: "Paycheck", kind: "income", groupId: INCOME_GROUP },
  ],
  transactions: [
    { id: uuid(30), date: "2026-11-03", type: "expense", amount: 4599, accountId: VISA, categoryId: GROC, description: "Weekly shop", createdAt: "2026-11-03T18:00:00.000" },
    { id: uuid(31), date: "2026-11-15", type: "income", amount: 300000, accountId: CHK, categoryId: PAY, description: "" },
    { id: uuid(32), date: "2026-11-20", type: "transfer", amount: 30000, accountId: CHK, toAccountId: VISA, description: "Payment to Visa" },
    { id: `${RENT_BILL}:2026-11`, date: "2026-11-01", type: "expense", amount: 150000, accountId: CHK, categoryId: GROC, description: "Rent", billId: RENT_BILL },
  ],
  bills: [
    { id: RENT_BILL, name: "Rent", type: "expense", amount: 150000, accountId: CHK, categoryId: GROC, dayOfMonth: 1, lastPostedMonth: "2026-11", active: true },
  ],
});

// The same data as it was stored before category groups: Food was a parent category with Groceries under it.
const legacySample = () => {
  const { categoryGroups, ...rest } = sample();
  return {
    ...rest,
    categories: [
      { id: FOOD, name: "Food", kind: "expense" },
      { id: GROC, name: "Groceries", kind: "expense", parentId: FOOD, bucket: "need" },
      { id: PAY, name: "Paycheck", kind: "income" },
    ],
  };
};

const fileText = (data, extra = {}) => JSON.stringify({ app: "BudgetBrotha", format: BACKUP_FORMAT, exportedAt: "2026-12-13T10:00:00.000", data, ...extra });

// Returns the errors for a file built from sample() after `mutate` changes it; fails if the file was accepted.
function errorsFor(mutate) {
  const data = sample();
  mutate(data);
  const result = parseBackup(fileText(data));
  assert.equal(result.ok, false, "expected the file to be rejected");
  return result.errors;
}

function assertRejected(mutate, location) {
  const errors = errorsFor(mutate);
  assert.ok(errors.some((e) => e.startsWith(location)), `expected an error at ${location}, got ${JSON.stringify(errors)}`);
}

function assertAccepted(mutate) {
  const data = sample();
  mutate(data);
  const result = parseBackup(fileText(data));
  assert.ok(result.ok, `expected the file to be accepted, got ${JSON.stringify(result.errors)}`);
  return result;
}

// --- Round trip and format ---------------------------------------------------------------------------------------

test("a backup round-trips through serialize and parse unchanged", () => {
  const data = sample();
  const backup = createBackup(data, "2026-12-13T10:00:00.000");
  assert.equal(backup.app, "BudgetBrotha");
  assert.equal(backup.format, BACKUP_FORMAT);
  const result = parseBackup(serializeBackup(backup));
  assert.ok(result.ok, JSON.stringify(result.errors));
  assert.deepEqual(result.backup, { app: "BudgetBrotha", format: BACKUP_FORMAT, exportedAt: "2026-12-13T10:00:00.000", data: sample() });
  assert.deepEqual(result.counts, { accounts: 2, categoryGroups: 2, categories: 3, transactions: 4, bills: 1 });
  // Absent optional fields stay absent rather than becoming undefined keys.
  assert.equal(Object.hasOwn(result.backup.data.accounts[1], "balanceAsOf"), false);
  assert.equal(Object.hasOwn(result.backup.data.transactions[1], "createdAt"), false);
  assert.equal(Object.hasOwn(result.backup.data.transactions[1], "toAccountId"), false);
});

test("createBackup copies the arrays and never throws on odd data", () => {
  const data = sample();
  const backup = createBackup(data, "x");
  assert.notEqual(backup.data.accounts, data.accounts);
  assert.deepEqual(backup.data.accounts, data.accounts);
  assert.doesNotThrow(() => createBackup({ accounts: null, categories: [null, 3], transactions: undefined }, "x"));
  assert.doesNotThrow(() => createBackup(undefined, "x"));
});

test("serializeBackup is compact JSON", () => {
  const backup = createBackup(sample(), "2026-12-13T10:00:00.000");
  assert.equal(serializeBackup(backup), JSON.stringify(backup));
});

// Groups made while converting an old file get fresh ids, so compare them by name.
function groupNames(data) {
  const groups = new Map(data.categoryGroups.map((g) => [g.id, g]));
  return data.categories.map((c) => [c.name, groups.get(c.groupId)?.name, groups.get(c.groupId)?.kind]);
}

test("a legacy file from the old Home export is upgraded and accepted", () => {
  const legacy = { app: "BudgetBrotha", exportedAt: "2026-12-01T15:04:05.678Z", ...legacySample() };
  const result = parseBackup(JSON.stringify(legacy, null, 2));
  assert.ok(result.ok, JSON.stringify(result.errors));
  assert.equal(result.backup.format, BACKUP_FORMAT);
  assert.equal(result.backup.exportedAt, "2026-12-01T15:04:05.678Z");
  assert.deepEqual(result.backup.data.transactions, sample().transactions);
});

test("a format 1 file's categories are converted into groups", () => {
  const result = parseBackup(fileText(legacySample(), { format: 1 }));
  assert.ok(result.ok, JSON.stringify(result.errors));
  // Food had a subcategory, so it becomes a group; nothing points at Food itself, so it isn't kept as a category.
  // Paycheck had no parent, so it goes into a General income group.
  assert.deepEqual(groupNames(result.backup.data), [
    ["Groceries", "Food", "expense"],
    ["Paycheck", "General", "income"],
  ]);
  assert.equal(result.backup.data.categories[0].id, GROC);
  assert.equal(result.backup.data.categories[0].bucket, "need");
  assert.equal(result.counts.categoryGroups, 2);
});

test("a format 1 parent category that transactions use stays as a category in its group", () => {
  const data = legacySample();
  data.transactions[0].categoryId = FOOD;
  const result = parseBackup(fileText(data, { format: 1 }));
  assert.ok(result.ok, JSON.stringify(result.errors));
  assert.deepEqual(groupNames(result.backup.data), [
    ["Food", "Food", "expense"],
    ["Groceries", "Food", "expense"],
    ["Paycheck", "General", "income"],
  ]);
});

test("a format 1 file still has its subcategory rules enforced", () => {
  const legacyErrors = (mutate) => {
    const data = legacySample();
    mutate(data);
    const result = parseBackup(fileText(data, { format: 1 }));
    assert.equal(result.ok, false);
    return result.errors;
  };
  const rejectedAt = (mutate, location) => {
    const errors = legacyErrors(mutate);
    assert.ok(errors.some((e) => e.startsWith(location)), `expected an error at ${location}, got ${JSON.stringify(errors)}`);
  };
  // A sub of a sub, missing bucket, parent missing, self-parent, income parent.
  rejectedAt((d) => d.categories.push({ id: uuid(13), name: "Organic", kind: "expense", parentId: GROC, bucket: "want" }), "categories[3].parentId");
  rejectedAt((d) => delete d.categories[1].bucket, "categories[1].bucket");
  rejectedAt((d) => (d.categories[1].parentId = uuid(404)), "categories[1].parentId");
  rejectedAt((d) => (d.categories[0].parentId = FOOD), "categories[0].parentId");
  rejectedAt((d) => (d.categories[1].parentId = PAY), "categories[1].parentId");
});

test("a file from a newer version is rejected", () => {
  const result = parseBackup(fileText(sample(), { format: BACKUP_FORMAT + 1 }));
  assert.equal(result.ok, false);
  assert.match(result.errors[0], /made by a newer version of BudgetBrotha/);
});

test("a non-integer or negative format is rejected", () => {
  for (const format of [1.5, -1, "1", null]) {
    assert.equal(parseBackup(fileText(sample(), { format })).ok, false, `format ${format}`);
  }
});

test("files that aren't BudgetBrotha backups are rejected", () => {
  const cases = {
    "wrong app": fileText(sample(), { app: "OtherApp" }),
    "app differing in case": fileText(sample(), { app: "budgetbrotha" }),
    "array top level": JSON.stringify([{ app: "BudgetBrotha" }]),
    null: "null",
    number: "42",
    string: '"BudgetBrotha"',
    "empty string": "",
    whitespace: "   \n\t ",
    "missing data": JSON.stringify({ app: "BudgetBrotha", format: 1, exportedAt: "2026-12-13T10:00:00.000" }),
    "missing table": fileText({ accounts: [], categories: [], transactions: [] }),
    "table not a list": fileText({ accounts: {}, categories: [], transactions: [], bills: [] }),
    "bad exportedAt": fileText(sample(), { exportedAt: "yesterday" }),
    "exportedAt not a real date": fileText(sample(), { exportedAt: "2026-02-30T10:00:00Z" }),
  };
  for (const [name, text] of Object.entries(cases)) {
    const result = parseBackup(text);
    assert.equal(result.ok, false, name);
    assert.ok(result.errors.length > 0, name);
  }
});

test("oversize text is rejected without parsing", () => {
  const text = " ".repeat(MAX_BACKUP_BYTES - 10) + fileText({ accounts: [], categoryGroups: [], categories: [], transactions: [], bills: [] });
  assert.ok(text.length > MAX_BACKUP_BYTES);
  const result = parseBackup(text);
  assert.equal(result.ok, false);
  assert.match(result.errors[0], /too large/);
});

test("invalid JSON gets one generic error that doesn't echo the file", () => {
  const result = parseBackup('{"app": "BudgetBrotha", SECRET-VALUE-123');
  assert.deepEqual(result, { ok: false, errors: ["This file isn't valid JSON."] });
});

test("deeply nested JSON is rejected rather than crashing", () => {
  const result = parseBackup("[".repeat(200000) + "]".repeat(200000));
  assert.equal(result.ok, false);
});

// --- Prototype pollution -----------------------------------------------------------------------------------------

test("__proto__, constructor and prototype keys anywhere are rejected and nothing is polluted", () => {
  const base = fileText(sample());
  const hostile = [
    // JSON.stringify drops __proto__, so these are written by hand.
    base.replace(`"name":"Checking"`, `"name":"Checking","__proto__":{"polluted":"yes"}`),
    base.replace(`{"app":`, `{"__proto__":{"polluted":"yes"},"app":`),
    base.replace(`"name":"Food"`, `"name":"Food","constructor":{"prototype":{"polluted":"yes"}}`),
    base.replace(`"name":"Rent","type"`, `"name":"Rent","prototype":{"polluted":"yes"},"type"`),
    base.replace(`"data":{`, `"data":{"extra":{"deep":[{"x":{"__proto__":{"polluted":"yes"}}}]},`),
  ];
  for (const text of hostile) {
    assert.notEqual(text, base, "the hostile key was inserted");
    const result = parseBackup(text);
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /isn't allowed/);
  }
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

// --- Allowlist rebuild -------------------------------------------------------------------------------------------

test("unknown fields are dropped, including markup in handler-like fields", () => {
  const xss = "<img src=x onerror=alert(1)>";
  const result = assertAccepted((d) => {
    d.accounts[0].onclick = xss;
    d.accounts[0].innerHTML = xss;
    d.transactions[0].note = "extra";
    d.bills[0].isAdmin = true;
  });
  const account = result.backup.data.accounts[0];
  assert.equal("onclick" in account, false);
  assert.equal("innerHTML" in account, false);
  assert.equal("note" in result.backup.data.transactions[0], false);
  assert.equal("isAdmin" in result.backup.data.bills[0], false);
  assert.deepEqual(result.backup.data, sample());
});

test("unknown top-level and data fields are ignored", () => {
  const data = { ...sample(), settings: { theme: "dark" } };
  const result = parseBackup(fileText(data, { signature: "abc" }));
  assert.ok(result.ok);
  assert.deepEqual(Object.keys(result.backup), ["app", "format", "exportedAt", "data"]);
  assert.deepEqual(Object.keys(result.backup.data), ["accounts", "categoryGroups", "categories", "transactions", "bills"]);
});

test("output records are new objects, not the parsed ones", () => {
  const result = assertAccepted(() => {});
  for (const table of Object.values(result.backup.data)) {
    for (const record of table) assert.equal(Object.getPrototypeOf(record), Object.prototype);
  }
});

test("markup in a name is accepted as plain text, unchanged", () => {
  const name = "<script>alert(1)</script>";
  const result = assertAccepted((d) => (d.accounts[0].name = name));
  assert.equal(result.backup.data.accounts[0].name, name);
});

test("null for an optional field is rejected", () => {
  assertRejected((d) => (d.accounts[0].balanceAsOf = null), "accounts[0].balanceAsOf");
  assertRejected((d) => (d.transactions[0].categoryId = null), "transactions[0].categoryId");
  assertRejected((d) => (d.categories[1].bucket = null), "categories[1].bucket");
});

test("a missing required field is rejected", () => {
  assertRejected((d) => delete d.accounts[0].createdAt, "accounts[0].createdAt");
  assertRejected((d) => delete d.transactions[0].description, "transactions[0].description");
  assertRejected((d) => delete d.bills[0].active, "bills[0].active");
});

test("a record that isn't an object is rejected", () => {
  assertRejected((d) => d.accounts.push(null), "accounts[2]");
  assertRejected((d) => d.transactions.push([1, 2]), "transactions[4]");
});

// --- Strings -----------------------------------------------------------------------------------------------------

test("control and bidi characters in text are rejected", () => {
  assertRejected((d) => (d.accounts[0].name = "Check\u0000ing"), "accounts[0].name");
  assertRejected((d) => (d.accounts[0].name = "Line\nbreak"), "accounts[0].name");
  assertRejected((d) => (d.accounts[0].name = "Del\u007F"), "accounts[0].name");
  assertRejected((d) => (d.categories[0].name = "abc\u202Egpj.exe"), "categories[0].name");
  assertRejected((d) => (d.bills[0].name = "\u2066isolate\u2069"), "bills[0].name");
  assertRejected((d) => (d.transactions[0].description = "a\u001Bb"), "transactions[0].description");
  assertAccepted((d) => (d.transactions[0].description = "tab\tseparated"));
});

test("name and description lengths are limited", () => {
  assertRejected((d) => (d.accounts[0].name = "x".repeat(NAME_MAX + 1)), "accounts[0].name");
  assertRejected((d) => (d.accounts[0].name = "   "), "accounts[0].name");
  assertRejected((d) => (d.accounts[0].name = ""), "accounts[0].name");
  assertRejected((d) => (d.transactions[0].description = "x".repeat(DESCRIPTION_MAX + 1)), "transactions[0].description");
  assertAccepted((d) => {
    d.accounts[0].name = "x".repeat(NAME_MAX);
    d.transactions[0].description = "x".repeat(DESCRIPTION_MAX);
  });
});

test("text fields must be strings", () => {
  assertRejected((d) => (d.accounts[0].name = 123), "accounts[0].name");
  assertRejected((d) => (d.accounts[0].name = ["Checking"]), "accounts[0].name");
  assertRejected((d) => (d.transactions[0].description = { toString: "x" }), "transactions[0].description");
});

// --- Money -------------------------------------------------------------------------------------------------------

test("amounts must be whole positive cents within the limit", () => {
  const base = fileText(sample());
  const infinite = parseBackup(base.replace(`"amount":4599`, `"amount":1e400`));
  assert.equal(infinite.ok, false);
  assert.ok(infinite.errors.some((e) => e.startsWith("transactions[0].amount: must be a whole number of cents between 1 and 1000000000000")));

  for (const amount of [1.5, -5, 0, "100", 1_000_000_000_001, Number.MAX_SAFE_INTEGER + 2, true]) {
    assertRejected((d) => (d.transactions[0].amount = amount), "transactions[0].amount");
    assertRejected((d) => (d.bills[0].amount = amount), "bills[0].amount");
  }
  assertAccepted((d) => (d.transactions[0].amount = 1_000_000_000_000));
});

test("opening balances may be negative or zero but stay within the limit", () => {
  assertAccepted((d) => (d.accounts[0].openingBalance = -5));
  assertAccepted((d) => (d.accounts[0].openingBalance = 0));
  assertAccepted((d) => (d.accounts[0].openingBalance = -1_000_000_000_000));
  assertRejected((d) => (d.accounts[0].openingBalance = -1_000_000_000_001), "accounts[0].openingBalance");
  assertRejected((d) => (d.accounts[0].openingBalance = 10.25), "accounts[0].openingBalance");
  assertRejected((d) => (d.accounts[0].openingBalance = "0"), "accounts[0].openingBalance");
});

// --- Dates -------------------------------------------------------------------------------------------------------

test("dates must be real calendar dates in range", () => {
  for (const date of ["2026-02-30", "2026-13-01", "2026-1-5", "1800-01-01", "2201-01-01", "2026-00-10", "2026-04-31", "2027-02-29", " 2026-01-05", "2026-01-05T00:00"]) {
    assertRejected((d) => (d.transactions[0].date = date), "transactions[0].date");
  }
  assertAccepted((d) => (d.transactions[0].date = "2028-02-29"));
});

test("months and timestamps are checked", () => {
  assertRejected((d) => (d.bills[0].lastPostedMonth = "2026-13"), "bills[0].lastPostedMonth");
  assertRejected((d) => (d.bills[0].lastPostedMonth = "2026-1"), "bills[0].lastPostedMonth");
  assertRejected((d) => (d.accounts[0].createdAt = "2026-02-30T10:00:00.000"), "accounts[0].createdAt");
  assertRejected((d) => (d.accounts[0].createdAt = "2026-01-01T25:00:00.000"), "accounts[0].createdAt");
  assertRejected((d) => (d.accounts[0].balanceAsOf = "2026-02-30"), "accounts[0].balanceAsOf");
  assertRejected((d) => (d.accounts[0].balanceAsOf = "2026-01-01T"), "accounts[0].balanceAsOf");
  assertRejected((d) => (d.transactions[0].createdAt = "Tue Dec 01 2026"), "transactions[0].createdAt");
  assertAccepted((d) => {
    d.accounts[0].createdAt = "2026-01-01T10:00:00Z";
    d.transactions[0].createdAt = "2026-01-01T10:00:00.5";
  });
});

test("a date-only balanceAsOf from older versions is accepted unchanged", () => {
  const data = sample();
  data.accounts[0].balanceAsOf = "2026-11-01";
  const result = parseBackup(JSON.stringify({ app: "BudgetBrotha", format: BACKUP_FORMAT, exportedAt: "2026-12-13T10:00:00.000", data }));
  assert.equal(result.ok, true);
  assert.equal(result.backup.data.accounts[0].balanceAsOf, "2026-11-01");
});

// --- Ids ---------------------------------------------------------------------------------------------------------

test("ids must be UUIDs, or UUID:YYYY-MM for transactions", () => {
  assertRejected((d) => (d.accounts[0].id = "1"), "accounts[0].id");
  assertRejected((d) => (d.categories[2].id = `${PAY}:2026-11`), "categories[2].id");
  assertRejected((d) => (d.bills[0].id = 7), "bills[0].id");
  assertRejected((d) => (d.transactions[1].id = `${RENT_BILL}:2026-13`), "transactions[1].id");
  assertRejected((d) => (d.transactions[1].id = "not-a-uuid:2026-11"), "transactions[1].id");
  assertRejected((d) => (d.transactions[0].billId = "bill"), "transactions[0].billId");
  assertAccepted((d) => (d.transactions[1].id = uuid(99).toUpperCase()));
});

test("duplicate ids within a table are rejected", () => {
  assertRejected((d) => d.accounts.push({ ...d.accounts[0], name: "Copy" }), "accounts[2].id");
  assertRejected((d) => (d.transactions[1].id = d.transactions[0].id), "transactions[1].id");
  assertRejected((d) => (d.categories[2].id = FOOD.toUpperCase()), "categories[2].id");
});

// --- Enums and bill fields ---------------------------------------------------------------------------------------

test("enum fields only accept their listed values", () => {
  assertRejected((d) => (d.accounts[0].type = "brokerage"), "accounts[0].type");
  assertRejected((d) => (d.accounts[0].type = "Checking"), "accounts[0].type");
  assertRejected((d) => (d.transactions[0].type = "refund"), "transactions[0].type");
  assertRejected((d) => (d.categories[0].kind = "transfer"), "categories[0].kind");
  assertRejected((d) => (d.bills[0].type = "transfer"), "bills[0].type");
  assertRejected((d) => (d.categories[1].bucket = "luxury"), "categories[1].bucket");
});

test("bill dayOfMonth and active are checked", () => {
  for (const day of [0, 32, 1.5, "1"]) assertRejected((d) => (d.bills[0].dayOfMonth = day), "bills[0].dayOfMonth");
  assertAccepted((d) => (d.bills[0].dayOfMonth = 31));
  assertRejected((d) => (d.bills[0].active = "true"), "bills[0].active");
  assertRejected((d) => (d.bills[0].active = 1), "bills[0].active");
  assertAccepted((d) => (d.bills[0].active = false));
});

// --- Integrity across records ------------------------------------------------------------------------------------

test("transactions must reference accounts in the file", () => {
  assertRejected((d) => (d.transactions[0].accountId = uuid(404)), "transactions[0].accountId");
  assertRejected((d) => (d.transactions[2].toAccountId = uuid(404)), "transactions[2].toAccountId");
});

test("transfers need a different to-account and no category", () => {
  assertRejected((d) => (d.transactions[2].toAccountId = CHK), "transactions[2].toAccountId");
  assertRejected((d) => delete d.transactions[2].toAccountId, "transactions[2].toAccountId");
  assertRejected((d) => (d.transactions[2].categoryId = GROC), "transactions[2].categoryId");
  assertRejected((d) => (d.transactions[0].toAccountId = CHK), "transactions[0].toAccountId");
});

test("a transaction's category must exist and match its type", () => {
  assertRejected((d) => (d.transactions[1].categoryId = GROC), "transactions[1].categoryId");
  assertRejected((d) => (d.transactions[0].categoryId = PAY), "transactions[0].categoryId");
  assertRejected((d) => (d.transactions[0].categoryId = uuid(404)), "transactions[0].categoryId");
  assertAccepted((d) => delete d.transactions[0].categoryId);
});

test("bills must reference an existing account and a matching category", () => {
  assertRejected((d) => (d.bills[0].accountId = uuid(404)), "bills[0].accountId");
  assertRejected((d) => (d.bills[0].categoryId = uuid(404)), "bills[0].categoryId");
  assertRejected((d) => (d.bills[0].categoryId = PAY), "bills[0].categoryId");
  assertAccepted((d) => delete d.bills[0].categoryId);
});

test("a transaction's billId may point at a deleted bill", () => {
  const result = assertAccepted((d) => (d.bills = []));
  assert.equal(result.backup.data.transactions[3].billId, RENT_BILL);
});

test("category group rules are enforced", () => {
  // Every category needs a group that exists and is of the same kind.
  assertRejected((d) => delete d.categories[0].groupId, "categories[0].groupId");
  assertRejected((d) => (d.categories[0].groupId = uuid(404)), "categories[0].groupId");
  assertRejected((d) => (d.categories[2].groupId = FOOD_GROUP), "categories[2].groupId");
  // Groups need a name and a kind, and ids are unique.
  assertRejected((d) => delete d.categoryGroups[0].name, "categoryGroups[0].name");
  assertRejected((d) => (d.categoryGroups[1].kind = "transfer"), "categoryGroups[1].kind");
  assertRejected((d) => (d.categoryGroups[1].id = FOOD_GROUP), "categoryGroups[1].id");
  // A category can't point at another category as its group, and the old parentId is dropped.
  assertRejected((d) => (d.categories[1].groupId = FOOD), "categories[1].groupId");
  const result = assertAccepted((d) => (d.categories[1].parentId = FOOD));
  assert.equal("parentId" in result.backup.data.categories[1], false);
  // A budget type is optional, and only for expense categories.
  assertAccepted((d) => delete d.categories[1].bucket);
  assertRejected((d) => (d.categories[2].bucket = "need"), "categories[2].bucket");
  // An empty group is fine.
  assertAccepted((d) => d.categoryGroups.push({ id: uuid(42), name: "Fun", kind: "expense" }));
});

// --- Limits and error messages -----------------------------------------------------------------------------------

test("per-table record limits are enforced", () => {
  const accounts = Array.from({ length: 1001 }, (_, i) => ({ id: uuid(1000 + i), name: `A${i}`, type: "cash", openingBalance: 0, createdAt: "2026-01-01T00:00:00.000" }));
  const result = parseBackup(fileText({ accounts, categoryGroups: [], categories: [], transactions: [], bills: [] }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.startsWith("accounts: has more than 1000 records")));
  assert.ok(parseBackup(fileText({ accounts: accounts.slice(0, 1000), categoryGroups: [], categories: [], transactions: [], bills: [] })).ok);
});

test("errors never include values from the file and are capped at 20", () => {
  const secret = "SECRET-VALUE-123";
  const accounts = Array.from({ length: 30 }, (_, i) => ({ id: uuid(2000 + i), name: secret.repeat(10), type: secret, openingBalance: 0, createdAt: "2026-01-01T00:00:00.000" }));
  const result = parseBackup(fileText({ accounts, categoryGroups: [], categories: [], transactions: [], bills: [] }));
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 21);
  assert.equal(result.errors[20], "…and 40 more problems.");
  assert.equal(result.errors[0], `accounts[0].name: must be text of 1 to ${NAME_MAX} characters without control or text-direction characters`);
  for (const e of result.errors) assert.equal(e.includes("SECRET"), false, e);
});

// --- File names --------------------------------------------------------------------------------------------------

test("backupFileName uses the export date and a restricted prefix", () => {
  assert.equal(backupFileName("2026-12-13T10:00:00.000"), "budgetbrotha-backup-2026-12-13.json");
  assert.equal(backupFileName("2026-12-13T10:00:00.000", "before-restore"), "budgetbrotha-before-restore-2026-12-13.json");
  for (const prefix of ["../x", "Backup", "a b", "", "x/y", "x.json"]) {
    assert.throws(() => backupFileName("2026-12-13T10:00:00.000", prefix), undefined, prefix);
  }
  assert.throws(() => backupFileName("../../etc/passwd"));
});
