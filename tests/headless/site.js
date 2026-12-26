// KYUMI Page Translator — test page server for the headless smoke test.
// Usage: node tests/headless/site.js [port]
// Serves / (English page with bilingual content) and /ru (Russian page).

"use strict";

const http = require("http");

const PORT = parseInt(process.argv[2] || "8765", 10);

const PAGE_EN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>KYUMI test</title></head><body>
<h1>Hello world</h1>
<p>This page is written in English. The quick brown fox jumps over the lazy dog.</p>
<p>Another paragraph with <a href="#">a link</a> and <b>bold text</b>.</p>
<pre class="highlight"><code>git clone https://github.com/example/repo.git
cd repo
pnpm install</code></pre>
<button id="add" title="Add a paragraph">Add dynamic paragraph</button>
<img id="pic" alt="An orange square" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="1" height="1">
<input id="search" placeholder="Search this page">
<script>
document.getElementById("add").addEventListener("click", function () {
  var p = document.createElement("p");
  p.textContent = "This paragraph was added dynamically after page load.";
  document.body.appendChild(p);
});
</script>
</body></html>`;

const PAGE_RU = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>RU</title></head><body>
<h1>Привет, мир</h1>
<p>Эта страница написана на русском языке, и переводить её не нужно.</p>
</body></html>`;

http.createServer(function (req, res) {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(req.url.startsWith("/ru") ? PAGE_RU : PAGE_EN);
}).listen(PORT, "127.0.0.1", function () {
  console.log("KYUMI test site: http://127.0.0.1:" + PORT + " (EN), /ru (RU)");
  if (process.argv.includes("--no-wait")) process.exit(0);
});
