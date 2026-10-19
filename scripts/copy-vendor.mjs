// Copies browser-ready ES module builds out of node_modules so pages can load them via the import map.
import { cpSync, mkdirSync } from "node:fs";

mkdirSync("vendor", { recursive: true });
cpSync("node_modules/dexie/dist/dexie.mjs", "vendor/dexie.mjs");
console.log("Copied dexie.mjs to vendor/");
