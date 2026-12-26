// KYUMI Page Translator — unit tests for shared/util.js (node, no dependencies).
// Run: node tests/util.test.js

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const sandbox = { self: null, URL };   // Node's URL is needed by hostOf()
sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "shared/util.js"), "utf8"), sandbox);
const U = sandbox.KyumiUtil;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok  " + name); }
  catch (err) { console.error("  FAIL " + name + "\n       " + (err && err.message)); process.exitCode = 1; }
}

test("normalizeLang strips region and maps legacy codes", () => {
  assert.strictEqual(U.normalizeLang("en-US"), "en");
  assert.strictEqual(U.normalizeLang("pt_BR"), "pt");
  assert.strictEqual(U.normalizeLang("zh-CN"), "zh");
  assert.strictEqual(U.normalizeLang("iw"), "he");
  assert.strictEqual(U.normalizeLang("in"), "id");
});

test("langName returns native and English names", () => {
  assert.strictEqual(U.langName("ru"), "Русский");
  assert.strictEqual(U.langName("de", "en"), "German");
  assert.strictEqual(U.langName("auto"), "");
});

test("isSupportedLang covers built-ins only", () => {
  assert.strictEqual(U.isSupportedLang("en"), true);
  assert.strictEqual(U.isSupportedLang("ru-RU"), true);
  assert.strictEqual(U.isSupportedLang("vi"), false); // filled from Google catalog in content
});

test("guessLang: English, Russian, Ukrainian, German", () => {
  assert.strictEqual(U.guessLang("The quick brown fox jumps over the lazy dog and this is a test of the language with that from they will for are not"), "en");
  assert.strictEqual(U.guessLang("Привет, это тестовый текст на русском языке. Я думаю, что всё получится, и вы тоже так считаете."), "ru");
  assert.strictEqual(U.guessLang("Привіт, це тестовий текст українською мовою. Я думаю, що все вийде, і ви також так вважаєте."), "uk");
  assert.strictEqual(U.guessLang("Der schnelle braune Fuchs springt über den faulen Hund und das ist ein Test der Sprache mit dem und die"), "de");
});

test("guessLang: non-Latin scripts by script", () => {
  assert.strictEqual(U.guessLang("これは日本語のテスト文です。ページの言語を判定するための文章です。"), "ja");
  assert.strictEqual(U.guessLang("한국어로 작성된 테스트 문장입니다. 페이지의 언어를判断하기 위한 글입니다."), "ko");
  assert.strictEqual(U.guessLang("这是一段用于测试页面语言识别的中文文本，内容足够长。"), "zh");
});

test("guessLang: Persian is not mislabeled as Arabic", () => {
  assert.strictEqual(U.guessLang("این یک جمله نمونه در زبان فارسی است برای تشخیص زبان صفحه و آزمایش آن."), "fa");
  assert.strictEqual(U.guessLang("هذه جملة تجريبية باللغة العربية لتحديد لغة الصفحة واختبارها بشكل صحيح."), "ar");
});

test("guessLang: newly added stop-word languages", () => {
  assert.strictEqual(U.guessLang("Ini adalah contoh kalimat dalam bahasa Indonesia yang cukup panjang untuk menentukan bahasa halaman ini."), "id");
  assert.strictEqual(U.guessLang("Dit is een voorbeeldzin in het Nederlands om de taal van deze pagina te bepalen en te testen."), "nl");
  assert.strictEqual(U.guessLang("Xin chào thế giới. Đây là một đoạn văn tiếng Việt để kiểm tra việc phát hiện ngôn ngữ của trang."), "vi");
});

test("hostOf strips www and isBlocked matches subdomains", () => {
  assert.strictEqual(U.hostOf("https://www.example.com/a?b=1"), "example.com");
  assert.strictEqual(U.isBlocked("sub.example.com", ["example.com"]), true);
  assert.strictEqual(U.isBlocked("notexample.com", ["example.com"]), false);
});

test("isBlocked accepts *.domain, scheme, path, port and www", () => {
  assert.strictEqual(U.normalizeSite("*.Example.com"), "example.com");
  assert.strictEqual(U.normalizeSite("https://www.example.com/path?q=1"), "example.com");
  assert.strictEqual(U.normalizeSite(".example.com:8080"), "example.com");
  assert.strictEqual(U.normalizeSite("  "), "");
  assert.strictEqual(U.isBlocked("a.example.com", ["*.example.com"]), true);
  assert.strictEqual(U.isBlocked("example.com", ["*.example.com"]), true);
  assert.strictEqual(U.isBlocked("sub.example.com", ["https://www.example.com/x"]), true);
  assert.strictEqual(U.isBlocked("example.org", ["example.com"]), false);
});

if (process.exitCode) console.error("\n" + passed + " passed, some failed");
else console.log("\n" + passed + " passed");
