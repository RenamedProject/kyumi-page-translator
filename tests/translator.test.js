// KYUMI Page Translator — unit tests for shared/translator.js with a stubbed fetch
// (node, no network). Run: node tests/translator.test.js

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "shared/translator.js"), "utf8");

function makeTranslator(fetchImpl) {
  const sandbox = { self: null, fetch: fetchImpl, AbortController, setTimeout, clearTimeout, URL, Map, Promise };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.KyumiTranslator;
}

const jsonResp = (data, status) => ({
  status: status || 200,
  ok: (status || 200) < 400,
  json: async () => data
});

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ok  " + name); }
  catch (err) { console.error("  FAIL " + name + "\n       " + (err && err.message)); process.exitCode = 1; }
}

(async () => {
  await test("batch maps answers back in order (sl=en flat rows)", async () => {
    const calls = [];
    const T = makeTranslator(async (url) => {
      calls.push(url);
      const qs = new URL(url).searchParams.getAll("q");
      return jsonResp(qs.map((q) => "RU:" + q));
    });
    const r = await T.translateBatch(["Hello", "How are you?"], "en", "ru");
    assert.deepStrictEqual([...r], ["RU:Hello", "RU:How are you?"]);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(new URL(calls[0]).searchParams.getAll("q").length, 2);
  });

  await test("batch handles sl=auto rows with detected-language tags", async () => {
    const T = makeTranslator(async (url) => {
      const qs = new URL(url).searchParams.getAll("q");
      return jsonResp(qs.map((q) => ["RU:" + q, "en"]));
    });
    const r = await T.translateBatch(["Hello world", "Good morning"], "auto", "ru");
    assert.deepStrictEqual([...r], ["RU:Hello world", "RU:Good morning"]);
  });

  await test("identical strings are deduplicated to one q and reused", async () => {
    let qCount = 0;
    const T = makeTranslator(async (url) => {
      const qs = new URL(url).searchParams.getAll("q");
      qCount += qs.length;
      return jsonResp(qs.map((q) => "RU:" + q));
    });
    const r = await T.translateBatch(["Home", "Edit", "Home", "Home"], "en", "ru");
    assert.deepStrictEqual([...r], ["RU:Home", "RU:Edit", "RU:Home", "RU:Home"]);
    assert.strictEqual(qCount, 2, "only unique strings go to Google");
  });

  await test("second call for the same strings uses the cache (no fetch)", async () => {
    let calls = 0;
    const T = makeTranslator(async (url) => {
      calls++;
      const qs = new URL(url).searchParams.getAll("q");
      return jsonResp(qs.map((q) => "RU:" + q));
    });
    await T.translateBatch(["Hello"], "en", "ru");
    await T.translateBatch(["Hello"], "en", "ru");
    assert.strictEqual(calls, 1);
  });

  await test("429 is retried with backoff and then succeeds", async () => {
    let calls = 0;
    const T = makeTranslator(async (url) => {
      calls++;
      if (calls <= 2) return jsonResp({}, 429);
      const qs = new URL(url).searchParams.getAll("q");
      return jsonResp(qs.map((q) => "RU:" + q));
    });
    const r = await T.translateBatch(["Hello"], "en", "ru");
    assert.deepStrictEqual([...r], ["RU:Hello"]);
    assert.strictEqual(calls, 3);
  });

  await test("failed multi-item batch falls back per item and keeps successes", async () => {
    let calls = 0;
    const T = makeTranslator(async (url) => {
      calls++;
      const qs = new URL(url).searchParams.getAll("q");
      if (qs.length > 1) return jsonResp({}, 500);
      return jsonResp(qs.map((q) => "RU:" + q));
    });
    const r = await T.translateBatch(["a", "b"], "en", "ru");
    assert.deepStrictEqual([...r], ["RU:a", "RU:b"]);
  });

  await test("translateChunk translates a single string", async () => {
    const T = makeTranslator(async (url) => {
      const qs = new URL(url).searchParams.getAll("q");
      return jsonResp(qs.map((q) => "RU:" + q));
    });
    assert.strictEqual(await T.translateChunk("Hello", "en", "ru"), "RU:Hello");
  });

  if (process.exitCode) console.error("\n" + passed + " passed, some failed");
  else console.log("\n" + passed + " passed");
})();
