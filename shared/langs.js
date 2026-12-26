// KYUMI Page Translator — language catalogs: built-in fallback list (shared/util.js)
// plus the full Google Translate language list, cached in chrome.storage.local.
//
// Google endpoint: https://translate.googleapis.com/translate_a/l?client=gtx&hl=<ui>
// returns { sl: {code: name}, tl: {code: name} } for ~250 languages in the
// requested UI language. We fetch it once, cache it (24h), and merge it with
// the built-in 16 languages so the UI keeps working offline / when the
// request fails.

var KyumiLangs = (function () {
  "use strict";

  var CACHE_KEY = "kyumiLanguagesCache";
  var FAIL_KEY = "kyumiLanguagesFail";
  var CACHE_TTL = 24 * 60 * 60 * 1000; // 24h
  var FAIL_TTL = 5 * 60 * 1000; // 5 min cooldown after a failed fetch

  // UI languages we ever request the catalog in. Google accepts the same
  // two-letter codes as our _locales (en/ru/de/uk); anything else falls back
  // to English.
  function apiHl(uiLocale) {
    switch (uiLocale) {
      case "ru": return "ru";
      case "de": return "de";
      case "uk": return "uk";
      default: return "en";
    }
  }

  function storageGet(key) {
    return new Promise(function (resolve) {
      try {
        chrome.storage.local.get([key], function (res) {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(res && res[key] ? res[key] : null);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  function storageSet(key, value) {
    try {
      chrome.storage.local.set({ [key]: value }, function () {
        void chrome.runtime.lastError;
      });
    } catch (e) { /* ignore */ }
  }

  function fetchCatalog(hl) {
    var url = "https://translate.googleapis.com/translate_a/l?client=gtx&hl=" + encodeURIComponent(hl);
    return fetch(url, { method: "GET", credentials: "omit" }).then(function (resp) {
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      return resp.json();
    }).then(function (data) {
      var tl = data && data.tl;
      if (!tl || typeof tl !== "object") throw new Error("bad catalog");
      return tl;
    });
  }

  // Returns a Promise<{ key: displayName }> for the given interface locale
  // (merged: API catalog for that UI language when fresh, else fallback).
  function getCatalog(uiLocale) {
    var hl = apiHl(uiLocale);
    return Promise.all([storageGet(CACHE_KEY), storageGet(FAIL_KEY)]).then(function (res) {
      var cached = res[0];
      var failed = res[1];
      if (cached && cached.hl === hl && cached.tl && Date.now() - cached.ts < CACHE_TTL) {
        return cached.tl;
      }
      // Negative cache: a failed fetch shouldn't be retried on every popup /
      // options open. After the cooldown we try again.
      if (failed && failed.hl === hl && Date.now() - failed.ts < FAIL_TTL) {
        return cached && cached.tl ? cached.tl : null;
      }
      return fetchCatalog(hl).then(function (tl) {
        storageSet(CACHE_KEY, { hl: hl, tl: tl, ts: Date.now() });
        return tl;
      }).catch(function () {
        storageSet(FAIL_KEY, { hl: hl, ts: Date.now() });
        // Offline / blocked: fall back to whatever was cached, or the
        // built-in list (caller merges).
        return cached && cached.tl ? cached.tl : null;
      });
    });
  }

  // Build { code, name } lists for selects. `builtin` is KyumiUtil.LANGS.
  // Order: built-in languages first (kept stable + friendly), then the rest of
  // the Google catalog alphabetically by display name.
  function buildLists(catalog, uiLocale, builtin) {
    var names = {};
    builtin.forEach(function (l) {
      names[l.code] = (uiLocale === "en" ? l.en : l.native) || l.code;
    });
    if (catalog) {
      Object.keys(catalog).forEach(function (code) {
        if (!names[code] && catalog[code]) names[code] = catalog[code];
      });
    }
    var seen = {};
    var target = [];
    Object.keys(names).forEach(function (code) {
      if (seen[code]) return;
      seen[code] = true;
      target.push({ code: code, name: names[code] });
    });
    var source = [{ code: "auto", name: null }].concat(target);
    return { target: target, source: source };
  }

  return {
    getCatalog: getCatalog,
    buildLists: buildLists,
    apiHl: apiHl
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = KyumiLangs;
if (typeof self !== "undefined") self.KyumiLangs = KyumiLangs;
