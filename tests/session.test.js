// KYUMI Page Translator — unit tests for content/session.js (node, no dependencies).
// Run: node tests/session.test.js   (from the extension folder)

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "content/session.js"), "utf8");

// Fake chrome.storage.session shared between test instances.
function makeSessionStore() {
  const store = {};
  return {
    store,
    storage: {
      session: {
        get: (keys, cb) => {
          const out = {};
          keys.forEach((k) => { if (k in store) out[k] = store[k]; });
          cb(out);
        },
        set: (obj, cb) => { Object.assign(store, obj); if (cb) cb(); }
      }
    }
  };
}

function loadSession(store) {
  const sandbox = {
    WeakSet, WeakMap, Set, Promise,
    chrome: { storage: store.storage, runtime: { lastError: null } }
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.KyumiSession;
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok  " + name); }
  catch (err) { console.error("  FAIL " + name + "\n       " + (err && err.message)); process.exitCode = 1; }
}

test("state starts idle and empty", () => {
  const K = loadSession(makeSessionStore());
  const s = K.create().state;
  assert.strictEqual(s.active, false);
  assert.strictEqual(s.busy, false);
  assert.strictEqual(s.progress, null);
  assert.strictEqual(s.records.length, 0);
});

test("pass counter: bump makes previous pass stale", () => {
  const K = loadSession(makeSessionStore());
  const se = K.create();
  const p1 = se.bumpPass();
  assert.strictEqual(se.isStale(p1), false);
  const p2 = se.bumpPass();
  assert.strictEqual(se.isStale(p1), true);
  assert.strictEqual(se.isStale(p2), false);
  assert.strictEqual(se.currentPass(), p2);
});

test("record/forget tracks nodes in the WeakSets and the original map", () => {
  const K = loadSession(makeSessionStore());
  const se = K.create();
  const node = { nodeValue: "x" };
  se.record({ node: node, original: "Hello", translated: "Привет" });
  assert.strictEqual(se.isOwnNode(node), true);
  assert.strictEqual(se.isKnownNode(node), true);
  assert.strictEqual(se.originalByNode.get(node), "Hello");
  se.forget(node);
  assert.strictEqual(se.isOwnNode(node), false);
  assert.strictEqual(se.isKnownNode(node), false);
  assert.strictEqual(se.originalByNode.has(node), false);
});

test("siteMode once: markOffered only writes for siteMode once", () => {
  const K = loadSession(makeSessionStore());
  const se = K.create();
  se.markOfferedThisSession("example.com", "ask");
  assert.strictEqual(se.isOfferedThisSession(), false);
  se.markOfferedThisSession("example.com", "once");
  assert.strictEqual(se.isOfferedThisSession(), true);
});

test("siteMode once: mark / wasOffered / clear round-trip via storage.session", async () => {
  // synchronous wrapper: storage callbacks run synchronously in our fake
  const store = makeSessionStore();
  const K = loadSession(store);
  const se = K.create();
  se.markOfferedThisSession("example.com", "once");
  await new Promise((r) => setTimeout(r, 10));
  const was = await se.wasOfferedThisSession("example.com");
  assert.strictEqual(was, true);
  await se.clearSessionHost("example.com");
  const after = await se.wasOfferedThisSession("example.com");
  assert.strictEqual(after, false);
  assert.strictEqual(se.isOfferedThisSession(), false);
});

// async tests: run them last and wait before summarizing
(async () => {
  await new Promise((r) => setTimeout(r, 30));
  if (process.exitCode) console.error("\n" + passed + " passed, some failed");
  else console.log("\n" + passed + " passed");
})();
