// KYUMI Page Translator — unit tests for content/dom.js (node, no dependencies).
// Run: node tests/dom.test.js   (from the extension folder)

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "content/dom.js"), "utf8");

// Minimal DOM shims the module touches at load time.
const sandbox = {
  NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
  document: { createTreeWalker: () => ({ nextNode: () => null }), documentElement: {} }
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const D = sandbox.KyumiDom;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("  ok  " + name);
  } catch (err) {
    console.error("  FAIL " + name);
    console.error("       " + (err && err.message));
    process.exitCode = 1;
  }
}

// A fake element accepted by isSkippedElement()/isVisible().
function fakeEl(tag, classes) {
  const classList = { contains: (c) => (classes || []).indexOf(c) !== -1 };
  return {
    nodeType: 1,
    tagName: tag || "P",
    classList,
    offsetParent: {}, // non-null => fast visible path
    isContentEditable: false,
    getAttribute: () => null,
    hidden: false,
    getClientRects: () => [{ width: 1, height: 1 }]
  };
}
function fakeNode(text, tag, classes) {
  return { nodeType: 3, nodeValue: text, parentElement: fakeEl(tag, classes) };
}

// ---- isSkippedElement: code blocks are never translated --------------------

test("inline <code> is skipped", () => {
  assert.strictEqual(D.isSkippedElement(fakeEl("CODE")), true);
});

test("<pre> and <code> inside <pre> are skipped", () => {
  // isSkippedElement() checks the ancestor chain (isInsidePre), so a text node
  // inside a code container is rejected at any depth.
  const pre = fakeEl("PRE");
  const inner = fakeEl("SPAN");
  inner.parentElement = pre;
  assert.strictEqual(D.isSkippedElement(inner), true);
  assert.strictEqual(D.isSkippedElement(pre), true);
});

test("div.highlight / .sourceCode ancestors skip their children", () => {
  const wrap = fakeEl("DIV", ["highlight"]);
  const child = fakeEl("SPAN");
  child.parentElement = wrap;
  assert.strictEqual(D.isSkippedElement(child), true);
});

test("normal paragraph text is not skipped", () => {
  assert.strictEqual(D.isSkippedElement(fakeEl("P")), false);
});

test("attrNode reads/writes the attribute through nodeValue", () => {
  const attrs = { title: "Hello" };
  const el = { tagName: "IMG", getAttribute: (a) => (a in attrs ? attrs[a] : null), setAttribute: (a, v) => { attrs[a] = v; } };
  const n = D.attrNode(el, "title");
  assert.strictEqual(n.nodeValue, "Hello");
  n.nodeValue = "Привет";
  assert.strictEqual(attrs.title, "Привет");
});

test("TRANSLATE_ATTRS covers title, alt, placeholder, aria-label", () => {
  assert.strictEqual(Array.from(D.TRANSLATE_ATTRS).join(","), "title,alt,placeholder,aria-label");
});

// ---- buildChunks / splitOversized -----------------------------------------

test("short nodes are grouped into one chunk and sent joined by newline", () => {
  const a = fakeNode("Hello");
  const b = fakeNode("World");
  const chunks = D.buildChunks([a, b]);
  assert.strictEqual(chunks.length, 1);
  const payload = D.chunkPayload(chunks[0]);
  assert.strictEqual(payload.text, "Hello\nWorld");
});

test("oversized node is split into parts each <= MAX_CHUNK", () => {
  const long = ("Sentence about foxes. ").repeat(300).trim(); // ~6900 chars
  const chunks = D.buildChunks([fakeNode(long)]);
  assert.strictEqual(chunks.length, 1);
  assert.ok(chunks[0].parts && chunks[0].parts.length > 1, "must be split");
  for (const part of chunks[0].parts) {
    assert.ok(part.length <= D.MAX_CHUNK, "part too long: " + part.length);
  }
  // Joining with spaces must reproduce all the content (no lost words).
  const joined = chunks[0].parts.join(" ");
  assert.strictEqual(joined.replace(/\s+/g, " "), long.replace(/\s+/g, " "));
});

test("oversized node without punctuation is cut at word boundaries", () => {
  const long = ("word ").repeat(1200).trim(); // ~6000 chars, no punctuation
  const chunks = D.buildChunks([fakeNode(long)]);
  const parts = chunks[0].parts;
  assert.ok(parts.length >= 2);
  for (const part of parts) {
    assert.ok(part.length <= D.MAX_CHUNK);
    assert.ok(!/^ /.test(part), "part must not start with a space");
  }
  assert.strictEqual(parts.join(" ").replace(/\s+/g, " "), long);
});

test("oversized node with a single huge token is cut exactly at MAX_CHUNK", () => {
  const long = "x".repeat(D.MAX_CHUNK * 2 + 100);
  const chunks = D.buildChunks([fakeNode(long)]);
  const parts = chunks[0].parts;
  assert.strictEqual(parts.length, 3);
  assert.strictEqual(parts[0].length, D.MAX_CHUNK);
  assert.strictEqual(parts[1].length, D.MAX_CHUNK);
  assert.strictEqual(parts.join(""), long);
});

test("a normal node and an oversized node produce separate chunks", () => {
  const normal = fakeNode("Small text");
  const long = "A. ".repeat(2000).trim();
  const chunks = D.buildChunks([normal, fakeNode(long)]);
  assert.strictEqual(chunks.length, 2);
  assert.ok(chunks[0].parts === undefined);
  assert.ok(chunks[1].parts.length > 1);
});

test("chunkPayload for a part chunk carries only the parts (no key)", () => {
  const chunks = D.buildChunks([fakeNode("B. ".repeat(2000).trim())]);
  const payload = D.chunkPayload(chunks[0]);
  assert.deepStrictEqual(Object.keys(payload), ["parts"]);
  assert.ok(Array.isArray(payload.parts));
});

if (process.exitCode) {
  console.error("\n" + passed + " passed, some failed");
} else {
  console.log("\n" + passed + " passed");
}
