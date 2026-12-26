// KYUMI Page Translator — content script.
// Detects the page language, offers translation with a compact bar, translates
// the page node-by-node and can restore the original text.

(function () {
  "use strict";

  var U = self.KyumiUtil;
  var S = self.KyumiSettings;
  var D = self.KyumiDom;
  var W = self.KyumiWidget;

  var t = function (key) { return key; }; // replaced after settings load
  var widget = null;
  var settings = S.defaults();
  var langCatalog = null; // Google language list (via KyumiLangs), loaded once
  var langListCache = null; // { key, list } — sorted list is rebuilt only when the catalog or UI locale changes

  function langList() {
    var locale = S.resolveLocale(settings.interfaceLang);
    var key = (langCatalog ? Object.keys(langCatalog).length : 0) + "|" + locale;
    if (langListCache && langListCache.key === key) return langListCache.list;

    var list;
    if (langCatalog) {
      list = U.TARGET_LANGS.map(function (l) {
        var n = langCatalog[l.code] || null;
        return { code: l.code, name: n || U.langName(l.code) };
      }).concat(Object.keys(langCatalog).filter(function (c) {
        return !U.isSupportedLang(c);
      }).sort(function (a, b) {
        return String(langCatalog[a]).localeCompare(String(langCatalog[b]), locale);
      }).map(function (c) {
        return { code: c, name: langCatalog[c] };
      }));
    } else {
      list = U.TARGET_LANGS.map(function (l) { return { code: l.code, name: U.langName(l.code) }; });
    }
    langListCache = { key: key, list: list };
    return list;
  }

  function langDisplayName(code) {
    if (!code || code === "auto") return "";
    // Built-in languages keep their friendly display name (Русский, English);
    // everything else uses the Google catalog name in the UI language.
    if (U.isSupportedLang(code)) return U.langName(code, S.resolveLocale(settings.interfaceLang));
    if (langCatalog && langCatalog[code]) return langCatalog[code];
    return U.langName(code, S.resolveLocale(settings.interfaceLang));
  }

  function refreshLangCatalog() {
    var L = self.KyumiLangs;
    if (!L) return Promise.resolve();
    return L.getCatalog(S.resolveLocale(settings.interfaceLang)).then(function (cat) {
      if (cat) { langCatalog = cat; langListCache = null; }
    }).catch(function () {});
  }

  // Translation session state.
  var session = {
    active: false, // translated (or partially) on the page
    busy: false, // a translation pass is running
    from: "auto",
    to: "",
    progress: null, // { done, total } while busy, null otherwise
    records: [] // { node, original, translated }
  };

  // Monotonic pass counter: bumped on every restore/start so late async
  // responses from an older pass (e.g. the second wave arriving after the
  // user pressed "Оригинал") are simply discarded.
  var passId = 0;

  var observer = null;
  var observedRoot = null;
  var offerBlockedForPage = false;
  // siteMode "once": the offer is shown at most once per browser session for
  // this host. The host is remembered in chrome.storage.session (in-memory,
  // cleared when the browser exits), so opening the site again in the same
  // session does not nag; "Спросить снова" in the popup clears the entry.
  var offeredThisSession = false;
  var pendingObserver = false;

  // Nodes the extension has already translated (persistent WeakSets instead of
  // rebuilding them from session.records on every mutation).
  var ownNodes = new WeakSet();
  var knownNodes = new WeakSet();

  // node -> original text, used by the hover tooltip ("show original").
  var originalByNode = new WeakMap();


  function sendRuntime(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (resp) {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(resp);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  function reportState(state) {
    sendRuntime({ __kyumi: true, type: "tabState", state: state });
  }

  function refreshT() {
    return S.tFor(settings.interfaceLang).then(function (fn) {
      t = fn;
    });
  }

  function invalidateLangCache() {
    langListCache = null;
  }

  var detectedLangCache = null;

  // A code is "supported" if it's one of the built-in 16 OR present in the
  // Google language catalog (keeps the offer working for rare languages like
  // vi/nl/fa which used to be dropped by the 16-language check).
  function isKnownLang(code) {
    var norm = U.normalizeLang(code);
    if (!norm) return false;
    if (U.isSupportedLang(norm)) return true;
    return !!(langCatalog && langCatalog[norm]);
  }

  function detectPageLang() {
    if (detectedLangCache) return detectedLangCache;
    var declared = (document.documentElement && document.documentElement.lang) || "";
    var norm = U.normalizeLang(declared);
    // Trust a supported declared language unless the page is clearly in another
    // script/language (some sites hardcode lang="en" on translated content).
    var sample = "";
    if (document.body) {
      sample = (document.body.innerText || document.body.textContent || "").slice(0, 4000);
    }
    var guessed = U.guessLang(sample);
    if (norm && isKnownLang(norm)) {
      // If the declared language disagrees with an obvious script mismatch,
      // prefer the guess.
      if (guessed && guessed !== norm && declaredLooksWrong(norm, sample, guessed)) {
        detectedLangCache = guessed;
        return guessed;
      }
      detectedLangCache = norm;
      return norm;
    }
    if (guessed) {
      detectedLangCache = guessed;
      return guessed;
    }
    detectedLangCache = norm || "";
    return detectedLangCache;
  }

  function declaredLooksWrong(declared, sample, guessed) {
    // Only override when the declared language uses a different script than the
    // page text: e.g. lang="en" but Cyrillic text.
    var scripts = {
      ru: "cyr", uk: "cyr", be: "cyr", kk: "cyr", de: "lat", fr: "lat", es: "lat",
      it: "lat", pt: "lat", pl: "lat", tr: "lat", en: "lat", zh: "han", ja: "kana",
      ko: "hangul", ar: "arab"
    };
    var want = scripts[U.normalizeLang(declared)];
    var got = scripts[guessed];
    if (!want || !got || want === got) return false;
    var cyr = 0, lat = 0, han = 0, kana = 0, hangul = 0, arab = 0;
    for (var i = 0; i < sample.length; i++) {
      var c = sample.charCodeAt(i);
      if (c >= 0x0400 && c <= 0x04ff) cyr++;
      else if ((c >= 0x41 && c <= 0x7a)) lat++;
      else if (c >= 0x4e00 && c <= 0x9fff) han++;
      else if (c >= 0x3040 && c <= 0x30ff) kana++;
      else if (c >= 0xac00 && c <= 0xd7af) hangul++;
      else if (c >= 0x600 && c <= 0x6ff) arab++;
    }
    var total = cyr + lat + han + kana + hangul + arab || 1;
    var gotCount = { cyr: cyr, lat: lat, han: han, kana: kana, hangul: hangul, arab: arab }[got] || 0;
    return gotCount / total > 0.5;
  }

  function targetLang() {
    return settings.targetLang || "ru";
  }

  function effectiveSource() {
    if (settings.sourceLang && settings.sourceLang !== "auto") return settings.sourceLang;
    return "auto";
  }

  function host() {
    return U.hostOf(location.href);
  }

  var SESSION_KEY = "kyumiOfferedSites"; // chrome.storage.session: host -> true
  var sessionHosts = null; // cached Set for this content-script instance

  // Always re-read from chrome.storage.session: a previous page may have
  // written the mark just as this page was starting to load.
  function loadSessionHosts() {
    return new Promise(function (resolve) {
      try {
        if (chrome.storage.session) {
          chrome.storage.session.get([SESSION_KEY], function (res) {
            if (chrome.runtime.lastError) { sessionHosts = new Set(); resolve(sessionHosts); return; }
            var list = (res && res[SESSION_KEY]) || [];
            sessionHosts = new Set(Array.isArray(list) ? list : []);
            resolve(sessionHosts);
          });
          return;
        }
      } catch (e) { /* storage.session unavailable */ }
      sessionHosts = new Set();
      resolve(sessionHosts);
    });
  }

  function markOfferedThisSession() {
    if (settings.siteMode !== "once") return;
    offeredThisSession = true;
    var h = host();
    if (!h) return;
    loadSessionHosts().then(function (set) {
      if (set.has(h)) return;
      set.add(h);
      try {
        if (chrome.storage.session) {
          var done = function () { void chrome.runtime.lastError; };
          var p = chrome.storage.session.set({ [SESSION_KEY]: Array.from(set) }, done);
          if (p && typeof p.catch === "function") p.catch(function () {});
        }
      } catch (e) { /* ignore */ }
    });
  }

  // Same check without writing: was this host already offered this session?
  function wasOfferedThisSession() {
    return loadSessionHosts().then(function (set) { return set.has(host()); });
  }

  // Cleared from the popup ("Спросить снова") and on siteMode/blocklist change
  // in a way that brings the offer back.
  function clearSessionHost(hostname) {
    return loadSessionHosts().then(function (set) {
      if (hostname) set.delete(hostname); else set.clear();
      offeredThisSession = false;
      try {
        if (chrome.storage.session) chrome.storage.session.set({ [SESSION_KEY]: Array.from(set) });
      } catch (e) { /* ignore */ }
      return true;
    });
  }

  function shouldOffer() {
    if (offerBlockedForPage) return false;
    if (settings.offerMode === "never") return false;
    if (settings.siteMode === "never") return false;
    var h = host();
    if (U.isBlocked(h, settings.blockedSites)) return false;
    if (session.active || session.busy) return false;
    if (settings.siteMode === "once" && offeredThisSession) return false;
    var pageLang = detectPageLang();
    if (!pageLang) return false;
    if (pageLang === targetLang()) return false;
    return true;
  }

  // ----- widget views ------------------------------------------------------

  function writeWidget(msg, sub, actions, isError) {
    ensureWidget();
    widget.setMessage(msg, sub, isError);
    widget.setActions(actions || []);
    widget.setVisible(true);
  }

  function showOffer() {
    if (settings.siteMode === "once" && !offeredThisSession) markOfferedThisSession();
    var pageLang = detectPageLang();
    var to = targetLang();
    var from = effectiveSource();
    if (pageLang === to || from === to) { // nothing to translate (same language)
      if (widget) widget.hide();
      return;
    }
    var msg;
    // Some Chromium builds return the localized template with {to}-style
    // placeholders intact; make sure the offer always reads naturally.
    if (pageLang && isKnownLang(pageLang)) {
      msg = t("barOffer", [langDisplayName(pageLang), langDisplayName(to)]);
    } else {
      msg = t("barOfferSame", [langDisplayName(to)]);
    }
    // Helium's chrome.i18n may hand back the raw template with placeholders
    // left in place — fill them in literally if that happens.
    msg = fillPlaceholders(msg, { from: langDisplayName(pageLang), to: langDisplayName(to) });

    ensureWidget();
    // Source language picker ("auto" + the full list): persisted as
    // settings.sourceLang so the same choice is used by the popup and the
    // next pages.
    var sourceSelect = widget.select(
      [{ code: "auto", name: t("langAuto") }].concat(langList()),
      from,
      function (code) {
        if (!code || code === from) return;
        settings.sourceLang = code;
        S.save({ sourceLang: code });
        showOffer();
      },
      t("barChooseSource")
    );

    // Target language picker right in the bar: changing it persists the
    // setting and re-renders the offer with the new target language.
    var langSelect = widget.select(
      langList(),
      to,
      function (code) {
        if (!code || code === to) return;
        settings.targetLang = code;
        S.save({ targetLang: code });
        showOffer();
      },
      t("barChooseLang")
    );

    var translateBtn = widget.btn(t("btnTranslate"), "kyumi-btn-primary", function () {
      startTranslation({ from: effectiveSource(), to: to });
    });

    var neverBtn = widget.btn(t("btnNever"), "kyumi-btn-ghost", function () {
      addBlockedSite();
    });

    var closeBtn = widget.btn("×", "kyumi-btn-icon", function () {
      dismissOffer();
    }, t("btnClose"));

    writeWidget(msg, "", [sourceSelect, langSelect, translateBtn, neverBtn, closeBtn], false);
  }

  function fillPlaceholders(msg, map) {
    return String(msg).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, function (m, name) {
      return map[name] !== undefined ? map[name] : m;
    });
  }

  function nodeLimit() {
    var n = Number(settings.maxNodes);
    return n > 0 ? Math.min(50000, Math.floor(n)) : D.MAX_NODES;
  }

  function chunkLimit() {
    var n = Number(settings.maxChunkChars);
    return n > 0 ? Math.min(10000, Math.floor(n)) : D.MAX_CHUNK;
  }

  function widgetLabels() {
    return {
      labelOriginal: t("cardOriginal"),
      labelTranslation: t("cardTranslation"),
      labelCopy: t("btnCopy"),
      labelCopied: t("btnCopied")
    };
  }

  function ensureWidget() {
    if (!widget) widget = W.create(widgetLabels());
    return widget;
  }

  function widgetBtn(label, cls, onClick, title) {
    ensureWidget();
    return widget.btn(label, cls, onClick, title);
  }

  function showTranslating() {
    ensureWidget();
    widget.setMessage(t("barTranslating"), t("barTranslating"), false);
    widget.clearActions();
    widget.setVisible(true);
  }

  function showTranslated(from) {
    var sub = from && isKnownLang(from)
      ? t("barDone", [langDisplayName(from)])
      : t("barDoneGeneric");
    var originalBtn = widgetBtn(t("btnRestore"), "kyumi-btn-ghost", function () {
      restoreOriginal();
    });
    var closeBtn = widgetBtn("×", "kyumi-btn-icon", function () {
      widget.hide();
    }, t("btnClose"));
    writeWidget("", sub, [originalBtn, closeBtn], false);
  }

  function showError(err) {
    var code = (err && err.code) || "api";
    var msg = t("barError");
    var sub = "";
    var actions = [];
    if (code === "network") {
      sub = t("errorNetwork");
    } else if (code === "rate") {
      sub = t("errorRate");
    } else if (code === "no_content_script") {
      msg = t("errorNoContentScript");
    } else {
      sub = t("errorApi");
    }
    actions.push(widgetBtn(t("btnRetry"), "kyumi-btn-ghost", function () {
      startTranslation({ from: session.from || "auto", to: session.to || targetLang() });
    }));
    actions.push(widgetBtn("×", "kyumi-btn-icon", function () {
      widget.hide();
    }, t("btnClose")));
    writeWidget(msg, sub, actions, true);
  }

  function dismissOffer() {
    offerBlockedForPage = true;
    if (widget) widget.hide();
  }

  function addBlockedSite() {
    var h = host();
    if (!h) return dismissOffer();
    var list = (settings.blockedSites || []).slice();
    if (list.indexOf(h) === -1) list.push(h);
    settings.blockedSites = list;
    S.save({ blockedSites: list });
    dismissOffer();
  }

  // ----- translation pass --------------------------------------------------

  function restoreOriginal() {
    passId++;
    session.records.forEach(function (rec) {
      rec.node.nodeValue = rec.original;
      ownNodes.delete(rec.node);
      knownNodes.delete(rec.node);
      originalByNode.delete(rec.node);
    });
    // Safety net for records that were dropped from session.records (e.g. by
    // a failed second wave): restore every node we ever touched.
    session.records = [];
    session.active = false;
    session.busy = false;
    stopObserver();
    pendingObserver = false;
    reportState("idle");
    writeWidget(t("barRestored"), "", [], false);
    setTimeout(function () {
      if (widget) widget.hide();
    }, 1800);
  }

  function startTranslation(opts) {
    if (session.busy) return;
    opts = opts || {};
    var from = opts.from || effectiveSource();
    var to = opts.to || targetLang();
    var myPass = ++passId;
    session.busy = true;
    session.from = from;
    session.to = to;
    session.progress = { done: 0, total: 0 };

    ensureWidget();
    showTranslating();
    reportState("translating");

    // If a previous translation is on the page, restore first so we always
    // translate from the original text. Restored nodes were in ownNodes /
    // knownNodes from the previous pass; drop those sets so the new pass
    // re-translates them (they are the same nodes, still in the DOM).
    if (session.records.length) {
      session.records.forEach(function (rec) {
        rec.node.nodeValue = rec.original;
        ownNodes.delete(rec.node);
        knownNodes.delete(rec.node);
        originalByNode.delete(rec.node);
      });
      session.records = [];
    }

    var nodes = D.collectAll(document.body || document.documentElement, nodeLimit(), { attributes: settings.translateAttributes === true });
    // Put nodes on screen first so the visible text gets translated before
    // the rest of a long page.
    nodes = prioritizeVisible(nodes);
    var chunks = D.buildChunks(nodes, chunkLimit());
    if (!chunks.length) {
      session.busy = false;
      session.active = false;
      reportState("idle");
      writeWidget(t("barUnsupported"), "", [], false);
      return;
    }

    // Split into the part that is on screen now (translated first) and the
    // rest of the page (translated right after, in the background). On big
    // pages this makes the visible text appear several times faster.
    var split = Math.max(1, Math.round(chunks.length * 0.35));
    var firstChunks = chunks.slice(0, split);
    var restChunks = chunks.slice(split);
    session.progress.total = chunks.length;

    translateChunks(firstChunks, from, to).then(function (first) {
      if (myPass !== passId) return; // restored / restarted meanwhile
      if (!first.ok) {
        session.busy = false;
        session.active = false;
        reportState("idle");
        showError(first.error);
        return;
      }
      var newRecords = applyChunkTranslations(firstChunks, first.translations, first.fallbackNodes, first.fallbackTranslations);
      session.progress.done = firstChunks.length;
      finishPass(newRecords, from, to);

      if (!restChunks.length) { session.progress = null; return; }
      return translateChunks(restChunks, from, to).then(function (rest) {
        if (myPass !== passId) return; // page was restored while rest was in flight
        if (!rest.ok) {
          // The first wave is already translated and visible; tell the user the
          // tail could not be translated instead of failing silently.
          showPartialError(rest.error);
          return;
        }
        var more = applyChunkTranslations(restChunks, rest.translations, rest.fallbackNodes, rest.fallbackTranslations);
        if (more.length) {
          more.forEach(function (rec) {
            ownNodes.add(rec.node);
            knownNodes.add(rec.node);
            originalByNode.set(rec.node, rec.original);
          });
          session.records = session.records.concat(more);
        }
        session.progress = null;
      });
    }).catch(function (err) {
      // Never leave session.busy stuck on an unexpected exception.
      if (myPass !== passId) return;
      session.busy = false;
      session.progress = null;
      reportState(session.active ? "translated" : "idle");
      showError(err || { code: "api" });
    });
  }

  // Second wave failed: the visible part is translated, the tail is not.
  function showPartialError(err) {
    var sub = err && err.code === "rate" ? t("errorRate") : t("errorApi");
    var retryBtn = widgetBtn(t("btnRetry"), "kyumi-btn-ghost", function () {
      if (!session.records.length) return;
      startTranslation({ from: session.from || "auto", to: session.to || targetLang() });
    });
    var closeBtn = widgetBtn("×", "kyumi-btn-icon", function () {
      widget.hide();
    }, t("btnClose"));
    writeWidget(t("barError"), sub, [retryBtn, closeBtn], true);
  }

  // Put the nodes that are on screen first. Layout is read once per parent
  // element (many text nodes share a parent in lists/paragraphs), instead of
  // calling getBoundingClientRect() for every single text node.
  function prioritizeVisible(nodes) {
    var vh = window.innerHeight || 800;
    var rectCache = new Map(); // parentElement -> { top, bottom }
    var visible = [];
    var rest = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var el = node.parentElement;
      if (!el) { rest.push(node); continue; }
      var r = rectCache.get(el);
      if (r === undefined) {
        var b = el.getBoundingClientRect();
        r = { top: b.top, bottom: b.bottom };
        rectCache.set(el, r);
      }
      if (r.bottom >= 0 && r.top <= vh) visible.push(node);
      else rest.push(node);
    }
    // Keep document order among visible nodes for predictable mapping.
    return visible.concat(rest);
  }

  // Translate a set of chunks. Multi-node chunks whose line count did not
  // line up get translated node-by-node as one combined request.
  function translateChunks(chunks, from, to) {
    // Flatten chunks into q strings: regular chunk -> one joined string,
    // oversized chunk -> one q per part. Keep a map back to chunk+part.
    var payload = [];
    var sources = []; // parallel to payload: { chunkIndex, partIndex (-1 = regular) }
    chunks.forEach(function (c, cIdx) {
      var p = D.chunkPayload(c);
      if (p.parts) {
        p.parts.forEach(function (part, i) {
          payload.push(part);
          sources.push({ chunkIndex: cIdx, partIndex: i });
        });
      } else {
        payload.push(p.text);
        sources.push({ chunkIndex: cIdx, partIndex: -1 });
      }
    });

    return sendRuntime({
      __kyumi: true,
      type: "translate",
      chunks: payload,
      from: from,
      to: to
    }).then(function (resp) {
      if (!resp || resp.__kyumiError) {
        return { ok: false, error: resp || { code: "network" } };
      }
      var translations = resp.translations || [];
      // Map per-q answers back onto chunks: regular chunks get a single
      // string; oversized chunks collect their part translations.
      var chunkTranslations = new Array(chunks.length);
      var chunkParts = new Array(chunks.length);
      sources.forEach(function (src, qIdx) {
        var t = translations[qIdx];
        if (t === undefined || t === null) return;
        if (src.partIndex >= 0) {
          if (!chunkParts[src.chunkIndex]) chunkParts[src.chunkIndex] = new Array(chunks[src.chunkIndex].parts.length);
          chunkParts[src.chunkIndex][src.partIndex] = String(t);
        } else {
          chunkTranslations[src.chunkIndex] = String(t);
        }
      });
      chunks.forEach(function (chunk, i) {
        if (chunk.parts) {
          var arr = chunkParts[i] || [];
          // Join translated parts with a space (splitOversized kept word
          // boundaries); skip empty/missing parts.
          chunkTranslations[i] = arr.filter(function (x) { return x !== undefined && x !== ""; }).join(" ");
        }
      });
      var fallbackNodes = [];
      chunks.forEach(function (chunk, idx) {
        var translated = chunkTranslations[idx];
        if (translated === undefined || translated === null) return;
        if (chunk.nodes.length <= 1) return;
        var parts = String(translated).split("\n");
        if (parts.length !== chunk.nodes.length) {
          chunk.nodes.forEach(function (node) {
            fallbackNodes.push({ node: node, original: node.nodeValue });
          });
        }
      });
      if (!fallbackNodes.length) {
        return { ok: true, translations: chunkTranslations, fallbackNodes: [] };
      }
      return sendRuntime({
        __kyumi: true,
        type: "translate",
        chunks: fallbackNodes.map(function (f) { return f.original; }),
        from: from,
        to: to
      }).then(function (resp2) {
        return {
          ok: true,
          translations: chunkTranslations,
          fallbackNodes: fallbackNodes,
          fallbackTranslations: (resp2 && !resp2.__kyumiError && resp2.translations) || null
        };
      });
    });
  }

  function applyChunkTranslations(chunks, translations, fallbackNodes, fallbackTranslations) {
    var records = [];
    chunks.forEach(function (chunk, idx) {
      var translated = translations[idx];
      if (translated === undefined || translated === null) return;
      if (chunk.nodes.length === 1) {
        var node = chunk.nodes[0];
        var original = node.nodeValue;
        var text = preserveWhitespace(original, String(translated).trim());
        if (text === original) return;
        records.push({ node: node, original: original, translated: text });
        node.nodeValue = text;
        return;
      }
      var parts = String(translated).split("\n");
      if (parts.length !== chunk.nodes.length) return;
      chunk.nodes.forEach(function (node, i) {
        var original2 = node.nodeValue;
        var text2 = preserveWhitespace(original2, parts[i].trim());
        if (text2 === original2) return;
        records.push({ node: node, original: original2, translated: text2 });
        node.nodeValue = text2;
      });
    });
    if (fallbackNodes && fallbackTranslations) {
      fallbackNodes.forEach(function (f, i) {
        var text3 = preserveWhitespace(f.original, String(fallbackTranslations[i] || "").trim());
        if (!text3 || text3 === f.original) return;
        f.node._kyumiTranslated = true;
        records.push({ node: f.node, original: f.original, translated: text3 });
        f.node.nodeValue = text3;
      });
    }
    return records;
  }

  function preserveWhitespace(original, text) {
    if (!original || !text) return text;
    var lead = (original.match(/^\s*/) || [""])[0];
    var trail = (original.match(/\s*$/) || [""])[0];
    return lead + text.replace(/^\s+|\s+$/g, "") + trail;
  }

  function finishPass(records, from, to) {
    records.forEach(function (rec) {
      ownNodes.add(rec.node);
      knownNodes.add(rec.node);
      originalByNode.set(rec.node, rec.original);
    });
    session.records = records;
    session.active = records.length > 0;
    session.busy = false;
    reportState(session.active ? "translated" : "idle");
    if (!session.active) {
      writeWidget(t("barUnsupported"), "", [], false);
      return;
    }
    showTranslated(from);
    startObserver();
  }

  // ----- dynamic content ---------------------------------------------------

  function startObserver() {
    stopObserver();
    observedRoot = document.body || document.documentElement;
    observer = new MutationObserver(function (mutations) {
      handlePendingMutations(mutations);
    });
    observer.observe(observedRoot, { childList: true, subtree: true, characterData: true });
  }

  function isOwnNode(node) {
    return ownNodes.has(node);
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function translateNewContent(roots) {
    if (!session.records.length || !roots || !roots.length) return;
    var seen = new WeakSet();
    var nodes = [];
    roots.forEach(function (root) {
      if (!root || !root.isConnected || seen.has(root) || root.nodeType !== 1) return;
      seen.add(root);
      D.collectAll(root, nodeLimit(), { attributes: settings.translateAttributes === true }).forEach(function (node) {
        if (!knownNodes.has(node) && !ownNodes.has(node)) nodes.push(node);
      });
    });
    if (!nodes.length) return;
    var myPass = passId;
    var chunks = D.buildChunks(nodes, chunkLimit());
    if (!chunks.length) return;
    var payload = chunks.map(function (c) { return D.chunkText(c); });
    var from = session.from;
    var to = session.to;

    session.busy = true;
    sendRuntime({
      __kyumi: true,
      type: "translate",
      chunks: payload,
      from: from,
      to: to
    }).then(function (resp) {
      if (myPass !== passId) { // restored while this was in flight
        session.busy = false;
        return;
      }
      session.busy = false;
      if (resp && !resp.__kyumiError && resp.translations) {
        var records = applyChunkTranslations(chunks, resp.translations, null, null);
        records.forEach(function (rec) {
          ownNodes.add(rec.node);
          knownNodes.add(rec.node);
          originalByNode.set(rec.node, rec.original);
        });
        if (records.length) session.records = session.records.concat(records);
      }
      // Mutations that arrived while we were busy: run them next.
      if (pendingObserver) {
        pendingObserver = false;
        var pending = observer ? observer.takeRecords() : [];
        if (pending.length) handlePendingMutations(pending);
      }
    }).catch(function () {
      if (myPass === passId) session.busy = false;
    });
  }

  function handlePendingMutations(mutations) {
    if (session.busy) {
      pendingObserver = true;
      return;
    }
    var roots = [];
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (m.type === "characterData") {
        if (isOwnNode(m.target) || !m.target.parentElement) continue;
        roots.push(m.target.parentElement);
      } else if (m.type === "childList" && m.addedNodes && m.addedNodes.length) {
        for (var j = 0; j < m.addedNodes.length; j++) {
          var added = m.addedNodes[j];
          if (added.nodeType === 1) roots.push(added);
          else if (added.nodeType === 3 && added.parentElement) roots.push(added.parentElement);
        }
      }
    }
    if (roots.length) translateNewContent(roots);
  }

  // ----- translate selection (content/selection.js) -----------------------

  var selection = self.KyumiSelection.create({
    t: function (key) { return t(key); },
    effectiveSource: effectiveSource,
    targetLang: targetLang,
    sendRuntime: sendRuntime,
    ensureWidget: ensureWidget,
    widget: function () { return widget; }
  });

  function translateSelection() {
    selection.translateSelection();
  }

  // ----- hover tooltip (content/tooltip.js) -------------------------------

  var tooltip = self.KyumiTooltip.create({
    originalByNode: originalByNode,
    isActive: function () { return session.active && settings.showTooltip !== false; },
    ensureWidget: ensureWidget,
    getWidget: function () { return widget; },
    t: function (key, subs) { return t(key, subs); }
  });

  // ----- messages from background / popup ----------------------------------

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !msg.__kyumi) return;

    if (msg.type === "translatePage") {
      offerBlockedForPage = true;
      startTranslation({ from: msg.from || effectiveSource(), to: msg.to || targetLang() });
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "restorePage") {
      restoreOriginal();
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "blockSite") {
      addBlockedSite();
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "translateSelection") {
      if (settings.translateSelection !== false) translateSelection();
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "getStatus") {
      var h = host();
      sendResponse({
        ok: true,
        active: session.active,
        busy: session.busy,
        from: session.from,
        to: session.to,
        progress: session.progress,
        pageLang: detectPageLang(),
        host: h,
        blocked: U.isBlocked(h, settings.blockedSites),
        siteMode: settings.siteMode,
        offeredThisSession: offeredThisSession
      });
      return;
    }

    if (msg.type === "resetSiteSession") {
      // "Спросить снова" (popup) / "Разрешить на этом сайте": forget that the
      // offer was already shown this session and offer again right away.
      clearSessionHost(host()).then(function () {
        offerBlockedForPage = false;
        // re-evaluate after settings may have changed (e.g. blockedSites)
        return S.getAll();
      }).then(function (fresh) {
        Object.keys(fresh).forEach(function (k) { settings[k] = fresh[k]; });
        if (shouldOffer()) showOffer();
        sendResponse({ ok: true });
      });
      return;
    }

    if (msg.type === "ping") {
      sendResponse({ ok: true });
      return;
    }
  });

  // ----- settings changes --------------------------------------------------

  // Settings that affect what the offer bar shows. Other keys (sourceLang,
  // etc.) must not trigger a full re-render of the bar.
  var OFFER_SETTING_KEYS = ["targetLang", "sourceLang", "offerMode", "siteMode", "blockedSites", "interfaceLang", "translateAttributes"];

  function applySettings(changedKeys) {
    var relevant = changedKeys.some(function (k) { return OFFER_SETTING_KEYS.indexOf(k) !== -1; });
    if (!relevant) return;
    if (changedKeys.indexOf("interfaceLang") !== -1) {
      invalidateLangCache();
      // The widget's static labels (dictionary card) are captured at creation.
      if (widget) { widget.destroy(); widget = null; }
    }
    refreshT().then(function () {
      if (session.active || session.busy) return; // don't disturb an active translation
      if (changedKeys.indexOf("blockedSites") !== -1 && !U.isBlocked(host(), settings.blockedSites)) {
        // The host was just unblocked: forget the per-session mark and offer.
        clearSessionHost(host()).then(function () {
          if (shouldOffer()) showOffer();
        });
        return;
      }
      if (shouldOffer()) showOffer();
      else if (widget) widget.hide();
    });
  }

  // SPA sites sometimes change <html lang> without a reload; drop the cached
  // detection so the offer logic re-evaluates on the next pass.
  if (typeof MutationObserver !== "undefined" && document.documentElement) {
    var langObserver = new MutationObserver(function () {
      detectedLangCache = null;
    });
    langObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }

  // History navigation in SPAs can swap the content language without touching
  // <html lang>; forget the cached detection on pushState/replaceState/popstate.
  try {
    ["pushState", "replaceState"].forEach(function (m) {
      var orig = history[m];
      if (typeof orig === "function") {
        history[m] = function () {
          detectedLangCache = null;
          return orig.apply(this, arguments);
        };
      }
    });
    window.addEventListener("popstate", function () { detectedLangCache = null; });
  } catch (e) { /* sandboxed page: ignore */ }

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "sync") return;
    var changed = Object.keys(changes);
    changed.forEach(function (k) {
      settings[k] = changes[k].newValue;
    });
    applySettings(changed);
  });

  // ----- boot --------------------------------------------------------------

  function boot() {
    S.getAll().then(function (st) {
      settings = st;
      return S.tFor(settings.interfaceLang);
    }).then(function (fn) {
      t = fn;
      return refreshLangCatalog();
    }).then(function () {
      var pageLang = detectPageLang();
      if (settings.offerMode === "always" && pageLang && pageLang !== targetLang() &&
          !U.isBlocked(host(), settings.blockedSites)) {
        offerBlockedForPage = true;
        var delayMs = Math.max(0, Math.min(10, Number(settings.autoTranslateDelaySec) || 0)) * 1000;
        setTimeout(function () {
          if (session.active || session.busy) return;
          startTranslation({ from: "auto", to: targetLang() });
        }, delayMs);
      } else if (shouldOffer()) {
        setTimeout(function () {
          if (!shouldOffer()) return;
          if (settings.siteMode === "once") {
            wasOfferedThisSession().then(function (already) {
              if (already) { offeredThisSession = true; return; }
              if (shouldOffer()) showOffer();
            });
            return;
          }
          if (shouldOffer()) showOffer();
        }, 350);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
