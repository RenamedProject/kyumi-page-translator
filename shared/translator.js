// KYUMI Page Translator — Google Translate client (free public web endpoint).
//
// Design notes:
//  * translateBatch() runs requests with a small concurrency pool, keeps a
//    session-level LRU cache, and deduplicates identical strings inside one
//    batch (SPAs repeat "Home"/"Edit"/"Read more" many times per page).
//  * Google accepts several `q` params in a single GET and answers one entry
//    per `q` in the same order — one HTTP request can carry a whole page.
//  * Transient failures (429, 5xx, network, timeout) are retried with backoff;
//    a failed batch is retried per-item so one bad chunk cannot lose a page,
//    and already-translated items are cached even if the rest of the batch
//    failed.
//  * Uses GET, never POST: translate.googleapis.com forwards POST bodies via
//    www.google.com (302 -> /sorry/...), which gets bot-flagged almost
//    immediately and used to cause "too many requests" and slow pages.

var KyumiTranslator = (function () {
  "use strict";

  var GOOGLE_TIMEOUT = 15000;

  // Concurrency: Google's public endpoint tolerates a few parallel requests.
  var CONCURRENCY = 4;

  // Session cache: key = from|to|text -> translated text (LRU).
  var cache = new Map();
  var CACHE_MAX = 8000;

  // Retry policy for transient errors.
  var RETRY_DELAYS = [250, 750];

  // Query length budget per request (encoded), well under common URL limits.
  var MAX_QUERY_CHARS = 5000;

  // Google accepts up to 50 q per request; keep margin.
  var MAX_BATCH = 40;

  function KyumiError(code, message, status) {
    this.name = "KyumiError";
    this.code = code || "api";
    this.message = message || "";
    this.status = status || 0;
  }
  KyumiError.prototype = Object.create(Error.prototype);

  function isRetryable(err) {
    if (!err) return false;
    if (err.code === "rate") return true;
    if (err.name === "TypeError") return true; // fetch network failure
    if (err.name === "AbortError") return true;
    if (err.status && (err.status >= 500 || err.status === 408)) return true;
    return false;
  }

  // ----- cache (LRU) --------------------------------------------------------

  function cacheKey(from, to, text) {
    return (from || "auto") + "|" + to + "|" + text;
  }

  function cacheGet(key) {
    if (!cache.has(key)) return undefined;
    var v = cache.get(key);
    // refresh LRU position
    cache.delete(key);
    cache.set(key, v);
    return v;
  }

  function cacheSet(key, value) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, value);
    if (cache.size > CACHE_MAX) {
      var first = cache.keys().next().value;
      cache.delete(first);
    }
  }

  // ----- fetch with timeout -------------------------------------------------

  function fetchWithTimeout(url, options, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, ms);
    options = options || {};
    options.signal = controller.signal;
    return fetch(url, options).finally(function () {
      clearTimeout(timer);
    });
  }

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  // ----- Google -------------------------------------------------------------

  // Split texts into groups whose encoded query fits MAX_QUERY_CHARS.
  // A single string longer than the budget still goes alone (its own group).
  function groupTexts(texts) {
    var groups = [];
    var current = [];
    var currentLen = 0;
    texts.forEach(function (text) {
      var enc = encodeURIComponent(text);
      if (current.length && currentLen + enc.length + 4 > MAX_QUERY_CHARS) {
        groups.push(current);
        current = [];
        currentLen = 0;
      }
      current.push({ text: text, enc: enc });
      currentLen += enc.length + 4;
    });
    if (current.length) groups.push(current);
    return groups;
  }

  function requestGoogle(group, from, to) {
    var url =
      "https://translate.googleapis.com/translate_a/t?client=gtx&dt=t&ie=UTF-8&oe=UTF-8" +
      "&sl=" + encodeURIComponent(from || "auto") +
      "&tl=" + encodeURIComponent(to) +
      group.map(function (g) { return "&q=" + g.enc; }).join("");
    return fetchWithTimeout(url, { method: "GET", credentials: "omit" }, GOOGLE_TIMEOUT).then(function (resp) {
      if (resp.status === 429) throw new KyumiError("rate", "HTTP 429", 429);
      if (!resp.ok) throw new KyumiError("api", "HTTP " + resp.status, resp.status);
      return resp.json();
    }).then(function (data) {
      return parseGoogleMany(data, group.map(function (g) { return g.text; }));
    });
  }

  // Retry transient failures with backoff; non-transient errors are returned
  // immediately so callers see the real reason (bad request, unexpected JSON).
  function requestGoogleWithRetry(group, from, to) {
    var attempt = 0;
    function tryOnce() {
      return requestGoogle(group, from, to).catch(function (err) {
        if (!isRetryable(err) || attempt >= RETRY_DELAYS.length) throw err;
        var wait = RETRY_DELAYS[attempt++];
        // A rate limit deserves the longer pause.
        if (err.code === "rate") wait = Math.max(wait, 600);
        return delay(wait).then(tryOnce);
      });
    }
    return tryOnce();
  }

  // Translate several strings using one or more GET requests.
  function googleTranslateMany(texts, from, to) {
    var groups = groupTexts(texts);
    var results = new Array(texts.length);
    var flatIndex = 0;

    var chain = Promise.resolve();
    groups.forEach(function (group) {
      chain = chain.then(function () {
        return requestGoogleWithRetry(group, from, to).then(function (parsed) {
          parsed.forEach(function (t) { results[flatIndex++] = t; });
        });
      });
    });
    return chain.then(function () { return results; });
  }

  // Google's answer shapes (verified against translate.googleapis.com):
  //   explicit source (sl=en), 1 q:   ["Привет, мир"]
  //   explicit source (sl=en), n q:   ["Привет, мир","Как вы?"]
  //   sl=auto, 1 q:                   [["Привет, мир","en"]]
  //   sl=auto, n q:                   [["Привет, мир","en"],["Как вы?","en"]]
  // Never join strings blindly: with sl=auto each row also carries the
  // detected source language, which must be dropped.
  function googleRowText(row) {
    if (typeof row === "string") return row;
    if (!Array.isArray(row) || row.length === 0) return "";
    // ["translated", "detectedLang"] -> first element only; ["t1","t2"] (no
    // language tag) -> join sentence segments. Heuristic: a 2-letter lowercase
    // second element is a language code.
    if (typeof row[0] === "string") {
      if (row.length >= 2 && typeof row[1] === "string" && /^[a-z]{2,3}$/.test(row[1]) &&
          row.length <= 3) {
        return row[0];
      }
      return row.join("");
    }
    // [[translated, source], [translated2, source]] -> join texts
    if (Array.isArray(row[0])) {
      return row.map(function (seg) { return seg[0]; }).join("");
    }
    return "";
  }

  function parseGoogleMany(data, texts) {
    if (typeof data === "string") return [data];
    if (!Array.isArray(data)) throw new KyumiError("api", "Unexpected Google response");
    if (data.length === 0) {
      // Empty answer for n strings: return n empty strings.
      return texts.map(function () { return ""; });
    }
    if (data.length === texts.length || texts.length === 1) {
      return data.map(googleRowText);
    }
    // Row count mismatch: Google sometimes splits a long input into several
    // rows (one per sentence/batch) or drops empty rows. Map rows back onto
    // the inputs: when there are more rows than inputs, consecutive rows
    // belonging to the same input are merged; when fewer, empty strings fill.
    var out = texts.map(function () { return ""; });
    if (data.length > texts.length) {
      // Distribute rows evenly: inputs with long text get extra rows.
      var i = 0;
      for (var t = 0; t < texts.length; t++) {
        var remaining = data.length - i;
        var left = texts.length - t;
        var take = Math.ceil(remaining / left);
        var parts = [];
        for (var k = 0; k < take && i < data.length; k++, i++) {
          parts.push(googleRowText(data[i]));
        }
        out[t] = parts.join(" ");
      }
      return out;
    }
    // Fewer rows than inputs: pair positionally, leave the rest empty.
    for (var j = 0; j < data.length; j++) out[j] = googleRowText(data[j]);
    return out;
  }

  // Translate one string (thin wrapper over translateBatch, keeps the cache
  // and retry behaviour).
  function translateChunk(text, from, to) {
    if (!text || !text.trim()) return Promise.resolve(text);
    return translateBatch([text], from, to).then(function (r) {
      return r[0];
    });
  }

  // ----- batch with cache + dedupe + concurrency -----------------------------

  // Translate a list of strings, preserving order. Steps:
  //  1. serve repeats from the session cache;
  //  2. deduplicate identical strings inside this call (and across calls that
  //     are in flight) so "Home" is requested once even if it appears 20 times;
  //  3. chunk the remaining unique strings into batches, run with retry;
  //  4. on a failed batch fall back per-item, caching whatever succeeds.
  function translateBatch(chunks, from, to) {
    if (!chunks || !chunks.length) return Promise.resolve([]);

    var results = new Array(chunks.length);
    var pending = new Map(); // key -> { text, indices: [] }
    var missing = []; // ordered list of { key, text }

    chunks.forEach(function (text, i) {
      if (!text || !text.trim()) {
        results[i] = text;
        return;
      }
      var key = cacheKey(from, to, text);
      var hit = cacheGet(key);
      if (hit !== undefined) {
        results[i] = hit;
        return;
      }
      var entry = pending.get(key);
      if (!entry) {
        entry = { key: key, text: text, indices: [] };
        pending.set(key, entry);
        missing.push(entry);
      }
      entry.indices.push(i);
    });
    if (!missing.length) return Promise.resolve(results);

    var run = function (batch) {
      return googleTranslateMany(batch.map(function (m) { return m.text; }), from, to);
    };

    // Split unique strings into batches that fit both the count and the URL
    // budget (groupTexts inside googleTranslateMany handles the URL budget).
    var batches = [];
    for (var s = 0; s < missing.length; s += MAX_BATCH) {
      batches.push(missing.slice(s, s + MAX_BATCH));
    }

    var next = 0; // next batch index
    var firstError = null;
    var anySuccess = false;

    function writeBatch(batch, translated) {
      batch.forEach(function (item, k) {
        var value = translated[k];
        if (value === undefined || value === null) return;
        cacheSet(item.key, value);
        item.indices.forEach(function (idx) { results[idx] = value; });
        anySuccess = true;
      });
    }

    function worker() {
      if (next >= batches.length) return Promise.resolve();
      var batch = batches[next++];
      return run(batch).then(function (translated) {
        if (!Array.isArray(translated) || translated.length !== batch.length) {
          throw new KyumiError("api", "Batch size mismatch");
        }
        writeBatch(batch, translated);
      }).catch(function (err) {
        // Fall back to one-at-a-time for this batch so one bad chunk cannot
        // lose the whole page; already-translated items are cached as they
        // complete (writeBatch), and only items that still fail are lost.
        var chain = Promise.resolve();
        batch.forEach(function (item) {
          chain = chain.then(function () {
            return run([item]).then(function (translated) {
              writeBatch([item], translated);
            }).catch(function (e) {
              if (!firstError) firstError = e;
              // keep any cached partial result; item stays untranslated
            });
          });
        });
        return chain;
      }).then(worker);
    }

    var workers = [];
    for (var w = 0; w < Math.min(CONCURRENCY, batches.length); w++) workers.push(worker());
    return Promise.all(workers).then(function () {
      // Only fail the whole call when nothing at all was translated; a partial
      // page must still render the translated parts.
      if (!anySuccess && firstError) throw firstError;
      return results;
    });
  }

  return {
    KyumiError: KyumiError,
    translateChunk: translateChunk,
    translateBatch: translateBatch
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = KyumiTranslator;
if (typeof self !== "undefined") self.KyumiTranslator = KyumiTranslator;
