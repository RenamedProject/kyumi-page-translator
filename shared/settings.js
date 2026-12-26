// KYUMI Page Translator — settings persistence (chrome.storage.sync) and i18n helpers.

var KyumiSettings = (function () {
  "use strict";

  // Interface languages shipped in _locales/. "auto" follows the browser
  // UI language; an unknown system language falls back to English.
  var UI_LOCALES = ["en", "ru", "de", "uk"];

  var DEFAULTS = {
    targetLang: "ru",
    sourceLang: "auto",
    offerMode: "ask", // "ask" | "always" | "never"
    // Per-site behaviour: "ask" offers the bar, "once" offers it once per
    // browser session (the bar can be brought back from the popup), "never"
    // hides it for good.
    siteMode: "ask", // "ask" | "once" | "never"
    blockedSites: [], // domains where translation is never offered
    interfaceLang: "auto", // "auto" | one of UI_LOCALES
    // Behaviour toggles (settings page)
    showTooltip: true, // hover tooltip with the original text
    translateSelection: true, // context-menu "translate selection" + bubble
    translateAttributes: false, // title / alt / placeholder / aria-label
    autoTranslateDelaySec: 0.35, // delay before translating a fresh page (offerMode "always")
    // Limits
    maxNodes: 8000, // max text nodes per pass
    maxChunkChars: 3000 // max chars per request chunk (long nodes are split)
  };

  function get(key) {
    return new Promise(function (resolve) {
      var keys = key ? [key] : Object.keys(DEFAULTS);
      try {
        chrome.storage.sync.get(keys, function (res) {
          if (chrome.runtime.lastError) return resolve({});
          resolve(res || {});
        });
      } catch (e) {
        resolve({});
      }
    });
  }

  function getAll() {
    return get(null).then(function (res) {
      var out = {};
      Object.keys(DEFAULTS).forEach(function (k) {
        out[k] = res[k] === undefined ? DEFAULTS[k] : res[k];
      });
      return out;
    });
  }

  function save(patch) {
    return new Promise(function (resolve, reject) {
      chrome.storage.sync.set(patch, function () {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve();
      });
    });
  }

  function reset() {
    return new Promise(function (resolve) {
      chrome.storage.sync.remove(Object.keys(DEFAULTS), function () {
        chrome.storage.sync.set(DEFAULTS, function () {
          resolve();
        });
      });
    });
  }

  function defaults() {
    return Object.assign({}, DEFAULTS);
  }

  // Pick the UI locale from a system language tag ("uk-UA" -> "uk"); English
  // when the browser UI is in a language we do not ship.
  function detectSystemLocale(sys) {
    var tag = String(sys || "").toLowerCase();
    for (var i = 0; i < UI_LOCALES.length; i++) {
      var code = UI_LOCALES[i];
      if (tag === code || tag.indexOf(code + "-") === 0 || tag.indexOf(code + "_") === 0) return code;
    }
    return "en";
  }

  // Interface language follows the system (browser UI) locale by default.
  function resolveLocale(interfaceLang) {
    if (UI_LOCALES.indexOf(interfaceLang) !== -1) return interfaceLang;
    var sys = "";
    try {
      sys = chrome.i18n.getUILanguage() || navigator.language || "en";
    } catch (e) {
      sys = navigator.language || "en";
    }
    return detectSystemLocale(sys);
  }

  var overrides = {};

  // Load the catalog for the chosen interface language when it differs from
  // the system locale. Returns null when the system catalog is used.
  function loadOverrideCatalog(locale) {
    var sysLocale = resolveLocale("auto");
    if (locale === sysLocale) return Promise.resolve(null);
    if (overrides[locale]) return Promise.resolve(overrides[locale]);
    return fetch(chrome.runtime.getURL("_locales/" + locale + "/messages.json"))
      .then(function (r) {
        return r.json();
      })
      .then(function (json) {
        overrides[locale] = json;
        learnPlaceholderOrder(json);
        return json;
      })
      .catch(function () {
        return null;
      });
  }

  // Fill {name} placeholders left in a translated message (some Chromium
  // builds return templates with placeholders intact). Substitutions are a
  // positional array; names are derived from the message itself only when
  // available, so pass explicit names when the template uses {name}.
  function fillSubs(msg, subs, names) {
    msg = String(msg);
    if (!subs || !subs.length) return msg;
    var list = Array.isArray(subs) ? subs : [subs];
    var i = 0;
    return msg.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, function (m, name) {
      if (names && names.length) {
        var idx = names.indexOf(name);
        if (idx >= 0 && idx < list.length) return String(list[idx]);
        return m;
      }
      return i < list.length ? String(list[i++]) : m;
    });
  }

  // Replace placeholders in a message template. Handles both the Chrome
  // convention ($1, $2) and the {name} form Helium/Chromium builds return for
  // named placeholder messages.
  function substitute(raw, subs, names) {
    if (subs === undefined || subs === null) return raw;
    var list = Array.isArray(subs) ? subs : [subs];
    var parts = String(raw).split(/\$(\d+)|\{([A-Za-z_][A-Za-z0-9_]*)\}/);
    // split() with two capture groups yields: literal, num, name, literal, num, name, ...
    var out = parts[0];
    for (var i = 1; i + 2 < parts.length; i += 3) {
      var num = parts[i];
      var name = parts[i + 1];
      var replacement = null;
      if (num !== undefined && num !== "") {
        var idx = parseInt(num, 10) - 1;
        if (idx >= 0 && idx < list.length) replacement = String(list[idx]);
      } else if (name !== undefined && name !== "") {
        var nameIdx = names ? names.indexOf(name) : -1;
        if (nameIdx >= 0 && nameIdx < list.length) replacement = String(list[nameIdx]);
      }
      out += replacement === null ? (num !== undefined ? "$" + num : "{" + name + "}") : replacement;
      out += parts[i + 2];
    }
    return out;
  }

  function entryNamesFor(entry) {
    if (!entry || !entry.placeholders) return null;
    return Object.keys(entry.placeholders).sort(function (a, b) {
      var ca = entry.placeholders[a].content && String(entry.placeholders[a].content).replace(/[^0-9]/g, "");
      var cb = entry.placeholders[b].content && String(entry.placeholders[b].content).replace(/[^0-9]/g, "");
      return (parseInt(ca, 10) || 0) - (parseInt(cb, 10) || 0);
    });
  }

  // Placeholder names in substitution order are derived from the loaded
  // catalog entries themselves (entry.placeholders / fileName content), e.g.
  // "barOffer": { "from": { "content": "$1" }, "to": { "content": "$2" } }
  // -> ["from", "to"]. The hardcoded map below is only a fallback for builds
  // where chrome.i18n returns a template but we have no catalog entry.
  var PLACEHOLDER_ORDER = {
    barOffer: ["from", "to"],
    barDone: ["from"],
    barOfferSame: ["to"],
    siteDetected: ["lang"],
    settingTestOk: ["out"],
    settingTestErr: ["err"],
    settingBlockedCount: ["n"]
  };

  // Merge placeholder orders discovered in a locale catalog (names sorted by
  // their numeric content, e.g. $1/$2) into PLACEHOLDER_ORDER, so adding a new
  // {name}-placeholder message needs no hardcoded entry.
  function learnPlaceholderOrder(catalog) {
    if (!catalog) return;
    Object.keys(catalog).forEach(function (key) {
      var entry = catalog[key];
      if (!entry || !entry.placeholders) return;
      var names = Object.keys(entry.placeholders).sort(function (a, b) {
        var ca = String(entry.placeholders[a].content || "").replace(/[^0-9]/g, "");
        var cb = String(entry.placeholders[b].content || "").replace(/[^0-9]/g, "");
        return (parseInt(ca, 10) || 0) - (parseInt(cb, 10) || 0);
      });
      if (names.length) PLACEHOLDER_ORDER[key] = names;
    });
  }

  // Returns t(key, substitutions) bound to the interface language.
  function makeT(locale, catalog) {
    learnPlaceholderOrder(catalog);
    return function (key, substitutions) {
      var raw = catalog && catalog[key] && catalog[key].message;
      var entry = catalog && catalog[key];
      var entryNames = entryNamesFor(entry) || PLACEHOLDER_ORDER[key] || null;
      if (raw) return substitute(raw, substitutions, entryNames);
      // An override catalog that predates a key falls back to the catalog
      // passed for the interface language — never to the raw key when the
      // system catalog can answer.
      if (catalog) {
        try {
          var sysMsg = chrome.i18n.getMessage(key, Array.isArray(substitutions) ? substitutions : (substitutions === undefined ? undefined : [substitutions]));
          if (sysMsg) return substitute(sysMsg, substitutions, entryNames);
        } catch (e) { /* ignore */ }
      }
      try {
        // Helium returns the localized template with placeholders intact;
        // expand them ourselves so placeholders always get filled in.
        var subs = Array.isArray(substitutions)
          ? substitutions
          : substitutions === undefined
            ? undefined
            : [substitutions];
        var m = chrome.i18n.getMessage(key, subs);
        if (m) {
          // Our _locales catalogs carry the placeholder order in fileName form
          // (e.g. "barOffer": {from, to}); look it up so {name} templates fill in.
          var names = entryNames || PLACEHOLDER_ORDER[key] || null;
          return substitute(m, subs, names);
        }
      } catch (e) {
        // ignore
      }
      return key;
    };
  }

  // Convenience: build t() for the configured interface language.
  function tFor(interfaceLang) {
    var locale = resolveLocale(interfaceLang);
    return loadOverrideCatalog(locale).then(function (catalog) {
      return makeT(locale, catalog);
    });
  }

  return {
    DEFAULTS: DEFAULTS,
    UI_LOCALES: UI_LOCALES,
    detectSystemLocale: detectSystemLocale,
    get: get,
    getAll: getAll,
    save: save,
    reset: reset,
    defaults: defaults,
    resolveLocale: resolveLocale,
    loadOverrideCatalog: loadOverrideCatalog,
    makeT: makeT,
    tFor: tFor,
    substitute: substitute,
    fillSubs: fillSubs
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = KyumiSettings;
