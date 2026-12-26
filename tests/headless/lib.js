// KYUMI Page Translator — shared helpers for the CDP headless tests.
// Keeps run.js and mock-run.js small: args, browser/site launch, CDP client,
// evaluation helpers and a waitFor() poller.
// Node 18+ (global WebSocket) or the `ws` package (node 22+ has WebSocket).

"use strict";

const http = require("http");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { spawn } = require("child_process");

function arg(name, def) {
  const i = process.argv.indexOf("--" + name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getJSON(port, p) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: port, path: p }, (res) => {
      let d = "";
      res.on("data", (c) => (d += c));
      res.on("end", () => resolve(JSON.parse(d)));
    }).on("error", reject);
  });
}

function getWS() {
  if (typeof WebSocket !== "undefined") return WebSocket;
  try { return require("ws"); } catch (e) { /* no ws */ }
  throw new Error("No WebSocket implementation: use node 22+ or npm i ws");
}

// Minimal CDP client over a WebSocket.
async function connect(wsUrl) {
  const ws = await new (getWS())(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const handlers = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    for (const h of handlers) h(m);
  };
  return {
    ws,
    send(method, params) {
      return new Promise((r) => {
        const mid = ++id;
        pending.set(mid, r);
        ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
      });
    },
    onEvent(fn) { handlers.push(fn); },
    close() { try { ws.close(); } catch (e) {} }
  };
}

// Launch the test site (tests/headless/site.js) on a port.
async function startSite(port) {
  const site = spawn(process.execPath, [path.join(__dirname, "site.js"), String(port)], { stdio: "ignore" });
  await sleep(500);
  return site;
}

// Launch the browser headless with a throwaway profile and the unpacked
// extension loaded. Returns the child process.
async function startBrowser(opts) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), (opts.profilePrefix || "kyumi-test-")));
  const logPath = opts.logPath || "/tmp/kyumi-headless-browser.log";
  const logFd = fs.openSync(logPath, "w");
  const child = spawn(opts.browser || "helium-browser", [
    "--headless=new", "--no-sandbox", "--disable-gpu",
    "--remote-debugging-port=" + opts.port,
    "--user-data-dir=" + profile,
    "--load-extension=" + opts.extension,
    "--window-size=1000,700",
    "about:blank"
  ], { stdio: ["ignore", logFd, logFd] });
  let lastErr = null;
  for (let i = 0; i < 80; i++) {
    try { await getJSON(opts.port, "/json/version"); return child; } catch (e) { lastErr = e; await sleep(250); }
  }
  throw new Error("browser did not start: " + (opts.browser || "helium-browser") + " (" + (lastErr && lastErr.message) + ")");
}

// Poll fn() until it returns truthy (or timeout). Returns the last value.
async function waitFor(fn, timeoutMs, intervalMs) {
  const end = Date.now() + (timeoutMs || 10000);
  let v;
  while (Date.now() < end) {
    v = await fn();
    if (v) return v;
    await sleep(intervalMs || 150);
  }
  return v;
}

// Find a target by type + optional URL predicate.
async function findTarget(port, type, match) {
  const list = await getJSON(port, "/json/list");
  return list.find((t) => t.type === type && (!match || match(t)));
}

// Run an expression in the latest content-script world of the page.
// The isolated world is re-created on navigation, so the context is resolved
// lazily on every call.
function makeExtEval(conn, contexts) {
  return async function extEval(expr) {
    const e = contexts.filter((c) => /KYUMI Page Translator/i.test(c.name || "")).pop();
    if (!e) return undefined;
    const r = await conn.send("Runtime.evaluate", { expression: expr, contextId: e.id, returnByValue: true, awaitPromise: true });
    return r.result && r.result.result && r.result.result.value;
  };
}

// Run an expression in the page's main world.
function makePageEval(conn) {
  return async function pageEval(expr) {
    const r = await conn.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result && r.result.result && r.result.result.value;
  };
}

// Ask the service worker which tabId has a URL containing `portText`.
async function findWebTabId(swConn, port, text) {
  const r = await swConn.send("Runtime.evaluate", {
    expression: `new Promise(function (res) { chrome.tabs.query({}, function (tabs) {
      var t = tabs.find(function (x) { return x.url && x.url.indexOf(${JSON.stringify(text || ("127.0.0.1:" + port))}) !== -1; });
      res(t ? t.id : -1);
    }); })`,
    returnByValue: true, awaitPromise: true
  });
  return r.result && r.result.result && r.result.result.value;
}

// Simple check() helper that counts failures and prints "ok"/"FAIL".
function makeChecker() {
  const state = { failures: 0 };
  function check(name, cond, extra) {
    if (cond) console.log("  ok  " + name);
    else { state.failures++; console.error("  FAIL " + name + (extra ? " — " + extra : "")); }
  }
  check.summary = function () {
    if (state.failures) { console.error("\n" + state.failures + " check(s) failed"); process.exitCode = 1; }
    else console.log("\nall checks passed");
  };
  return check;
}

module.exports = {
  arg, sleep, getJSON, getWS, connect, startSite, startBrowser, waitFor,
  findTarget, makeExtEval, makePageEval, findWebTabId, makeChecker
};
