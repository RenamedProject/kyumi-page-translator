// KYUMI Page Translator — offline headless check (no network).
// Stubs fetch inside the extension's service worker so the translation flow
// runs end-to-end against deterministic answers, then drives the page over CDP
// exactly like a user: offer bar, translate, restore, language selects,
// selection bubble (via the context-menu message), hover tooltip (real mouse).
// Usage: node tests/headless/mock-run.js [--browser helium-browser] [--extension $PWD]

"use strict";

const path = require("path");
const L = require("./lib");

const BROWSER = L.arg("browser", "helium-browser");
const EXT = path.resolve(L.arg("extension", path.join(__dirname, "..", "..")));
const SITE_PORT = parseInt(L.arg("site-port", "8780"), 10);
const CDP_PORT = parseInt(L.arg("cdp-port", "9230"), 10);

// Service-worker fetch stub: deterministic answers for both Google endpoints.
// The mock prefixes EVERY line of a multi-node chunk ("a\nb" -> "RU[ru]a\nRU[ru]b")
// so the extension's line-by-line mapping works as it does with real answers.
const STUB = `
  (function () {
    var orig = self.fetch;
    self.fetch = function (url) {
      var u = typeof url === "string" ? url : url.url;
      if (u.indexOf("/translate_a/l") !== -1) {
        var cat = { auto: "Detect language", en: "English", ru: "Russian", de: "German" };
        return Promise.resolve(new Response(JSON.stringify({ sl: cat, tl: { en: "English", ru: "Russian", de: "German" } }), { status: 200 }));
      }
      if (u.indexOf("/translate_a/t") !== -1) {
        var parsed = new URL(u);
        var qs = parsed.searchParams.getAll("q");
        var tl = parsed.searchParams.get("tl") || "ru";
        var out = qs.map(function (q) {
          return q.split("\\n").map(function (line) { return "RU[" + tl + "]" + line; }).join("\\n");
        });
        return Promise.resolve(new Response(JSON.stringify(out), { status: 200 }));
      }
      return orig.apply(self, arguments);
    };
  })();
`;

async function main() {
  const sleep = L.sleep;
  const site = await L.startSite(SITE_PORT);
  const browser = await L.startBrowser({
    browser: BROWSER, extension: EXT, port: CDP_PORT,
    profilePrefix: "kyumi-mock-", logPath: "/tmp/kyumi-mock-browser.log"
  });
  let sw = null;
  let page = null;
  try {
    const swTarget = await L.findTarget(CDP_PORT, "service_worker", (t) => /background\.js$/.test(t.url || ""));
    if (!swTarget) throw new Error("service worker target not found");
    sw = await L.connect(swTarget.webSocketDebuggerUrl);
    await sw.send("Runtime.enable");
    const sr = await sw.send("Runtime.evaluate", { expression: STUB, returnByValue: true });
    if (sr.result && sr.result.exceptionDetails) throw new Error("stub failed: " + JSON.stringify(sr.result.exceptionDetails));

    const pageTarget = await L.findTarget(CDP_PORT, "page");
    page = await L.connect(pageTarget.webSocketDebuggerUrl);
    const contexts = [];
    page.onEvent((m) => { if (m.method === "Runtime.executionContextCreated") contexts.push(m.params.context); });
    await page.send("Runtime.enable");
    await page.send("Page.enable");
    const inExt = L.makeExtEval(page, contexts);
    const inPage = L.makePageEval(page);
    const check = L.makeChecker();

    const setSync = (obj) => sw.send("Runtime.evaluate", {
      expression: `chrome.storage.sync.set(${JSON.stringify(obj)})`, returnByValue: true, awaitPromise: true
    });
    const url = (q) => "http://127.0.0.1:" + SITE_PORT + "/" + q;
    const translateViaButton = async () => {
      await L.waitFor(() => inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); return !!(h && h.shadowRoot.querySelector('.kyumi-btn-primary'));})()`), 8000, 200);
      await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var b=h&&h.shadowRoot.querySelector('.kyumi-btn-primary'); if(b) b.click();})()`);
    };

    // --- offer + translate + restore + re-translate (same DOM nodes) -------
    await page.send("Page.navigate", { url: url("") });
    await sleep(2500);
    const offerText = await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); return h ? h.shadowRoot.querySelector('.kyumi-msg').textContent : '';})()`);
    check("offer appears (offline mock)", /Перевести с English/.test(offerText), offerText);

    await translateViaButton();
    await L.waitFor(async () => (await inPage(`document.querySelector('h1').textContent`)) !== "Hello world", 9000, 150);
    check("page translated via mock", (await inPage(`document.querySelector('h1').textContent`)) === "RU[ru]Hello world", await inPage(`document.querySelector('h1').textContent`));
    check("code block untouched", (await inPage(`document.querySelector('pre code').textContent.slice(0, 9)`)) === "git clone");

    await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var b=h&&h.shadowRoot.querySelector('.kyumi-btn-ghost'); if(b) b.click();})()`);
    await sleep(300);
    check("restored", (await inPage(`document.querySelector('h1').textContent`)) === "Hello world");
    // translate again via the content-script message (same as the shortcut/popup)
    await sleep(300);
    const webTab = await L.findWebTabId(sw, SITE_PORT);
    await sw.send("Runtime.evaluate", { expression: `relayToTab(${webTab}, { type: "translatePage" })`, returnByValue: true, awaitPromise: true });
    await L.waitFor(async () => (await inPage(`document.querySelector('h1').textContent`)) !== "Hello world", 9000, 150);
    check("re-translated after restore (same DOM nodes)", (await inPage(`document.querySelector('h1').textContent`)) === "RU[ru]Hello world", await inPage(`document.querySelector('h1').textContent`));

    // --- B: source/target selects in the bar -------------------------------
    await setSync({ sourceLang: "auto", targetLang: "ru" });
    await sleep(300);
    await page.send("Page.navigate", { url: url("?b=1") });
    await sleep(2200);
    const selects = await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); return h ? h.shadowRoot.querySelectorAll('select.kyumi-lang').length : 0;})()`);
    check("offer bar has source + target selects", selects === 2, "selects=" + selects);
    await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var s=h.shadowRoot.querySelectorAll('select.kyumi-lang'); if(s[0]){ s[0].value='en'; s[0].dispatchEvent(new Event('change')); } })()`);
    await sleep(300);
    await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var s=h.shadowRoot.querySelectorAll('select.kyumi-lang'); if(s[1]){ s[1].value='de'; s[1].dispatchEvent(new Event('change')); } })()`);
    await sleep(300);
    const st = await sw.send("Runtime.evaluate", { expression: `chrome.storage.sync.get(["sourceLang","targetLang"])`, returnByValue: true, awaitPromise: true });
    const sv = st.result.result.value || {};
    check("source/target language persisted", sv.sourceLang === "en" && sv.targetLang === "de", JSON.stringify(sv));
    await translateViaButton();
    await L.waitFor(async () => String(await inPage(`document.querySelector('h1').textContent`)).indexOf("RU[de]") === 0, 9000, 150);
    check("translation used target de", (await inPage(`document.querySelector('h1').textContent`)) === "RU[de]Hello world", await inPage(`document.querySelector('h1').textContent`));

    // --- A: translate selection (context-menu message + bubble) ------------
    await setSync({ sourceLang: "auto", targetLang: "ru" });
    await page.send("Page.navigate", { url: url("?sel=1") });
    await sleep(2200);
    await inPage(`(function(){ var r=document.createRange(); r.selectNodeContents(document.querySelector('h1')); var s=getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
    await sleep(150);
    const tab2 = await L.findWebTabId(sw, SITE_PORT);
    await sw.send("Runtime.evaluate", { expression: `relayToTab(${tab2}, { type: "translateSelection" })`, returnByValue: true, awaitPromise: true });
    await L.waitFor(async () => /^RU\[ru\]/.test(String(await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var t=h&&h.shadowRoot.querySelector('.kyumi-bubble-text'); return t?t.textContent:'';})()`))), 9000, 150);
    const bubbleText = await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); var t=h&&h.shadowRoot.querySelector('.kyumi-bubble-text'); return t?t.textContent:'';})()`);
    check("selection bubble shows translation", bubbleText === "RU[ru]Hello world", bubbleText);
    check("selection bubble visible", (await inExt(`document.getElementById('kyumi-bar-host').shadowRoot.querySelector('.kyumi-bubble').classList.contains('kyumi-bubble-visible')`)) === true);
    await page.send("Runtime.evaluate", { expression: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`, returnByValue: true });
    await sleep(150);
    check("selection bubble hides on Escape", (await inExt(`document.getElementById('kyumi-bar-host').shadowRoot.querySelector('.kyumi-bubble').classList.contains('kyumi-bubble-visible')`)) === false);

    // --- C: hover tooltip with the original text (real mouse move) ---------
    await setSync({ sourceLang: "auto", targetLang: "ru" });
    await page.send("Page.navigate", { url: url("?tip=1") });
    await sleep(2500);
    await translateViaButton();
    let pTranslated = false;
    await L.waitFor(async () => {
      const h1 = String(await inPage(`document.querySelector('h1').textContent`));
      const t = String(await inPage(`document.querySelectorAll('p')[0].textContent`));
      pTranslated = h1 !== "Hello world" && /^RU\[ru\]/.test(t);
      return pTranslated;
    }, 25000, 200);
    check("page translated before tooltip check", pTranslated);
    await inPage(`window.scrollTo(0, 0)`);
    const pt = JSON.parse(await inPage(`(function(){var p=document.querySelectorAll('p')[0]; var r=p.getBoundingClientRect(); return JSON.stringify({x:Math.round(r.left+20), y:Math.round(r.top+r.height/2)});})()`));
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y });
    await sleep(700);
    const tipText = await inExt(`(function(){var h=document.getElementById('kyumi-bar-host'); return h ? h.shadowRoot.querySelector('.kyumi-tip').textContent : '';})()`);
    check("tooltip shows original text", /This page is written in English/.test(tipText), String(tipText).slice(0, 60));
    check("tooltip visible on hover", (await inExt(`document.getElementById('kyumi-bar-host').shadowRoot.querySelector('.kyumi-tip').classList.contains('kyumi-tip-visible')`)) === true);
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 3, y: 3 });
    await sleep(400);
    check("tooltip hides when the mouse leaves", (await inExt(`document.getElementById('kyumi-bar-host').shadowRoot.querySelector('.kyumi-tip').classList.contains('kyumi-tip-visible')`)) === false);

    check.summary();
  } finally {
    try { sw && sw.close(); } catch (e) {}
    try { page && page.close(); } catch (e) {}
    try { browser.kill("SIGKILL"); } catch (e) {}
    try { site.kill("SIGKILL"); } catch (e) {}
  }
}

main().catch((e) => { console.error("mock test error:", e.message || e); process.exit(1); });
