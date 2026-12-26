// KYUMI Page Translator — content script.
// Detects the page language, offers translation with a compact bar and wires
// the page-side modules together: content/session.js (state), content/pass.js
// (translation pass + dynamic content), content/selection.js (translate
// selection), content/tooltip.js (hover tooltip + dictionary card).

(function () {
  "use strict";

  var U = self.KyumiUtil;
  var S = self.KyumiSettings;
  var D = self.KyumiDom;
  var W = self.KyumiWidget;
  var Session = self.KyumiSession;
  var Pass = self.KyumiPass;

  var t = function (key) { return key; }; // replaced after settings load
  var widget = null;
  var settings = S.defaults();
  var langCatalog = null; // Google language list (via KyumiLangs), loaded once
  var langListCache = null; // { key, list } — sorted list is rebuilt only when the catalog or UI locale changes

  var session = Session.create();
  var sessionState = session.state;

  var offerBlockedForPage = false;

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

  function shouldOffer() {
    if (offerBlockedForPage) return false;
    if (settings.offerMode === "never") return false;
    if (settings.siteMode === "never") return false;
    var h = host();
    if (U.isBlocked(h, settings.blockedSites)) return false;
    if (sessionState.active || sessionState.busy) return false;
    if (settings.siteMode === "once" && session.isOfferedThisSession()) return false;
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
    if (settings.siteMode === "once" && !session.isOfferedThisSession()) {
      session.markOfferedThisSession(host(), settings.siteMode);
    }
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
      startTranslation({ from: sessionState.from || "auto", to: sessionState.to || targetLang() });
    }));
    actions.push(widgetBtn("×", "kyumi-btn-icon", function () {
      widget.hide();
    }, t("btnClose")));
    writeWidget(msg, sub, actions, true);
  }

  function showUnsupported() {
    writeWidget(t("barUnsupported"), "", [], false);
  }

  // Second wave failed: the visible part is translated, the tail is not.
  function showPartialError(err) {
    var sub = err && err.code === "rate" ? t("errorRate") : t("errorApi");
    var retryBtn = widgetBtn(t("btnRetry"), "kyumi-btn-ghost", function () {
      if (!sessionState.records.length) return;
      startTranslation({ from: sessionState.from || "auto", to: sessionState.to || targetLang() });
    });
    var closeBtn = widgetBtn("×", "kyumi-btn-icon", function () {
      widget.hide();
    }, t("btnClose"));
    writeWidget(t("barError"), sub, [retryBtn, closeBtn], true);
  }

  function showRestored() {
    writeWidget(t("barRestored"), "", [], false);
    setTimeout(function () {
      if (widget) widget.hide();
    }, 1800);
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

  // ----- translation pass (content/pass.js) --------------------------------

  var pass = Pass.create({
    session: session,
    settings: function () { return settings; },
    sendRuntime: sendRuntime,
    reportState: reportState,
    nodeLimit: nodeLimit,
    chunkLimit: chunkLimit,
    effectiveSource: effectiveSource,
    targetLang: targetLang,
    onShowTranslating: showTranslating,
    onShowTranslated: showTranslated,
    onShowError: showError,
    onShowPartialError: showPartialError,
    onUnsupported: showUnsupported,
    onRestored: showRestored
  });

  function startTranslation(opts) {
    ensureWidget();
    pass.startTranslation(opts);
  }

  function restoreOriginal() {
    pass.restoreOriginal();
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

  // ----- hover tooltip + dictionary card (content/tooltip.js) -------------

  var tooltip = self.KyumiTooltip.create({
    originalByNode: session.originalByNode,
    isActive: function () { return sessionState.active && settings.showTooltip !== false; },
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
        active: sessionState.active,
        busy: sessionState.busy,
        from: sessionState.from,
        to: sessionState.to,
        progress: sessionState.progress,
        pageLang: detectPageLang(),
        host: h,
        blocked: U.isBlocked(h, settings.blockedSites),
        siteMode: settings.siteMode,
        offeredThisSession: session.isOfferedThisSession()
      });
      return;
    }

    if (msg.type === "resetSiteSession") {
      // "Спросить снова" (popup) / "Разрешить на этом сайте": forget that the
      // offer was already shown this session and offer again right away.
      session.clearSessionHost(host()).then(function () {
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
      if (sessionState.active || sessionState.busy) return; // don't disturb an active translation
      if (changedKeys.indexOf("blockedSites") !== -1 && !U.isBlocked(host(), settings.blockedSites)) {
        // The host was just unblocked: forget the per-session mark and offer.
        session.clearSessionHost(host()).then(function () {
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
          if (sessionState.active || sessionState.busy) return;
          startTranslation({ from: "auto", to: targetLang() });
        }, delayMs);
      } else if (shouldOffer()) {
        setTimeout(function () {
          if (!shouldOffer()) return;
          if (settings.siteMode === "once") {
            session.wasOfferedThisSession(host()).then(function (already) {
              if (already) { session.setOfferedThisSession(true); return; }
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
