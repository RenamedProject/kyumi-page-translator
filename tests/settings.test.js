// KYUMI Page Translator — unit tests for shared/settings.js (placeholders, i18n).
// Run: node tests/settings.test.js

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "shared/settings.js"), "utf8");
// Emulate Helium: chrome.i18n.getMessage returns the raw {name} template
// without expanding placeholders.
const sandbox = {
  self: {},
  chrome: {
    i18n: {
      getUILanguage: () => "ru",
      getMessage: (key) => {
        const cat = JSON.parse(fs.readFileSync(path.join(root, "_locales/ru/messages.json"), "utf8"));
        return cat[key] ? cat[key].message : "";
      }
    },
    storage: { sync: { get: (k, cb) => cb({}), set: (v, cb) => cb && cb(), remove: (k, cb) => cb && cb() } }
  },
  Map,
  Promise
};
sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const S = sandbox.KyumiSettings;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok  " + name); }
  catch (err) { console.error("  FAIL " + name + "\n       " + (err && err.message)); process.exitCode = 1; }
}

test("substitute expands $n and {name} placeholders", () => {
  assert.strictEqual(S.substitute("a $1 b $2", ["X", "Y"]), "a X b Y");
  assert.strictEqual(S.substitute("a {from} b {to}", ["X", "Y"], ["from", "to"]), "a X b Y");
  assert.strictEqual(S.substitute("no placeholders", ["X"]), "no placeholders");
});

test("makeT with catalog fills {from}/{to} from _locales", () => {
  const cat = JSON.parse(fs.readFileSync(path.join(root, "_locales/ru/messages.json"), "utf8"));
  const t = S.makeT("ru", cat);
  assert.strictEqual(t("barOffer", ["English", "Русский"]), "Перевести с English на Русский?");
  assert.strictEqual(t("siteDetected", ["Английский"]), "Определён язык: Английский");
});

test("makeT without catalog expands Helium-style raw templates", () => {
  const t = S.makeT("ru", null);
  assert.strictEqual(t("barOffer", ["English", "Русский"]), "Перевести с English на Русский?");
  assert.strictEqual(t("barDone", ["English"]), "Переведено с English");
});

test("default settings keep targetLang=ru and interfaceLang=auto", () => {
  const d = S.defaults();
  assert.strictEqual(d.targetLang, "ru");
  assert.strictEqual(d.interfaceLang, "auto");
  assert.strictEqual(d.offerMode, "ask");
  assert.strictEqual(JSON.stringify(d.blockedSites), "[]");
});

test("resolveLocale follows system (ru) when auto", () => {
  assert.strictEqual(S.resolveLocale("auto"), "ru");
  assert.strictEqual(S.resolveLocale("en"), "en");
});

test("new defaults: siteMode=ask, translateAttributes=false, 4 UI locales", () => {
  const d = S.defaults();
  assert.strictEqual(d.siteMode, "ask");
  assert.strictEqual(d.translateAttributes, false);
  assert.strictEqual(Array.from(S.UI_LOCALES).join(","), "en,ru,de,uk");
  assert.strictEqual(S.resolveLocale("de"), "de");
  assert.strictEqual(S.resolveLocale("uk"), "uk");
});

test("detectSystemLocale picks the shipped locale or falls back to en", () => {
  assert.strictEqual(S.detectSystemLocale("uk-UA"), "uk");
  assert.strictEqual(S.detectSystemLocale("de-DE"), "de");
  assert.strictEqual(S.detectSystemLocale("ru"), "ru");
  assert.strictEqual(S.detectSystemLocale("en-GB"), "en");
  assert.strictEqual(S.detectSystemLocale("fr-FR"), "en");
  assert.strictEqual(S.detectSystemLocale(""), "en");
});

if (process.exitCode) console.error("\n" + passed + " passed, some failed");
else console.log("\n" + passed + " passed");
