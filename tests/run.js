// KYUMI Page Translator — run all unit tests (node only, no dependencies).
// Usage: node tests/run.js

"use strict";

const { spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");

const dir = __dirname;
const files = fs.readdirSync(dir)
  .filter((f) => f.endsWith(".test.js"))
  .sort();

let failed = 0;
for (const f of files) {
  console.log("\n== " + f + " ==");
  const r = spawnSync(process.execPath, [path.join(dir, f)], { stdio: "inherit" });
  if (r.status !== 0) failed++;
}

if (failed) {
  console.error("\n" + failed + " file(s) failed");
  process.exit(1);
}
console.log("\nall test files passed");
