// KYUMI Page Translator — headless smoke test in Helium/Chromium via CDP (network).
// Usage: node tests/headless/run.js --browser helium-browser --extension "$PWD"
//
// Starts a local test page (tests/headless/site.js), launches the browser with
// a throwaway profile (--user-data-dir), loads the unpacked extension, then
// drives the page over the DevTools protocol and checks the main flows.
// For the offline variant see tests/headless/mock-run.js (fetch is stubbed).

"use strict";

const path = require("path");
const L = require("./lib");

const BROWSER = L.arg("browser", "helium-browser");
const EXT = path.resolve(L.arg("extension", path.join(__dirname, "..", "..")));
const SITE_PORT = parseInt(L.arg("site-port", "8765"), 10);
const CDP_PORT = parseInt(L.arg("cdp-port", "9223"), 10);

async function main() {
  const site = await L.startSite(SITE_PORT);
  const browser = await L.startBrowser({
    browser: BROWSER, extension: EXT, port: CDP_PORT,
    profilePrefix: "kyumi-test-", logPath: "/tmp/kyumi-headless-browser.log"
  });
  let page = null;
  try {
    const pageTarget = await L.findTarget(CDP_PORT, "page");
    page = await L.connect(pageTarget.webSocketDebuggerUrl);
    const contexts = [];
    page.onEvent((m) => { if (m.method === "Runtime.executionContextCreated") contexts.push(m.params.context); });
    await page.send("Runtime.enable");
    await page.send("Page.enable");
    const inExt = L.makeExtEval(page, contexts);
    const inPage = L.makePageEval(page);
    const check = L.makeChecker();
    const url = (q) => "http://127.0.0.1:" + SITE_PORT + "/" + q;

    // --- English page: offer appears ---------------------------------------
    await page.send("Page.navigate", { url: url("") });
    await sleep(2600);
    const offer = await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); return h ? h.shadowRoot.querySelector('.kyumi-msg').textContent : null;})()`);
    check("offer bar appears on English page", /Перевести с English/.test(offer || ""), String(offer));

    // --- translate ----------------------------------------------------------
    await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var b=h&&h.shadowRoot.querySelector('.kyumi-btn-primary'); if(b) b.click();})()`);
    await L.waitFor(async () => (await inPage(`document.querySelector('h1').textContent`)) !== "Hello world", 15000, 250);
    const state = JSON.parse(await inPage(`JSON.stringify({h1:document.querySelector('h1').textContent, code:document.querySelector('pre code').textContent.slice(0,12), p:document.querySelectorAll('p')[0].textContent.slice(0,20)})`));
    check("page text translated", state.h1 !== "Hello world", state.h1);
    check("code block untouched", String(state.code).startsWith("git clone"), state.code);

    // --- dynamic paragraph ---------------------------------------------------
    await page.send("Runtime.evaluate", { expression: `document.getElementById('add').click()`, returnByValue: true });
    let dyn = "";
    await L.waitFor(async () => {
      dyn = String(await inPage(`(function(){var ps=document.querySelectorAll('p'); return ps[ps.length-1].textContent;})()`));
      return !/This paragraph/.test(dyn);
    }, 10000, 250);
    check("dynamic paragraph translated", !/This paragraph/.test(dyn), dyn);

    // --- restore original -----------------------------------------------------
    await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var b=h&&h.shadowRoot.querySelector('.kyumi-btn-ghost'); if(b) b.click();})()`);
    await sleep(500);
    check("original text restored", (await inPage(`document.querySelector('h1').textContent`)) === "Hello world", await inPage(`document.querySelector('h1').textContent`));

    // --- Russian page: no offer ----------------------------------------------
    await page.send("Page.navigate", { url: url("ru") });
    await sleep(2200);
    check("no offer on Russian page", (await inPage(`!!document.getElementById('kyumi-bar-host')`)) === false);

    check.summary();
  } finally {
    try { page && page.close(); } catch (e) {}
    try { browser.kill("SIGKILL"); } catch (e) {}
    try { site.kill("SIGKILL"); } catch (e) {}
  }
}

const sleep = L.sleep;

main().catch((e) => { console.error("headless test error:", e.message || e); process.exit(1); });
