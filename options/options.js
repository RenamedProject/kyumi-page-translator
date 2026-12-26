// KYUMI Page Translator — options page controller.

(function () {
  "use strict";

  var U = self.KyumiUtil;
  var S = self.KyumiSettings;
  var L = self.KyumiLangs;
  var langLists = null;
  var t = function (key) { return key; };
  var settings = S.defaults();

  var REPO = "https://github.com/RenamedProject/kyumi-page-translator";

  var $ = function (id) { return document.getElementById(id); };

  // ---- language lists -----------------------------------------------------

  function fallbackTargetList(loc) {
    return U.TARGET_LANGS.map(function (l) { return { code: l.code, name: U.langName(l.code, loc) }; });
  }

  function renderLangs(loc) {
    var targetSel = $("targetLang");
    var sourceSel = $("sourceLang");

    targetSel.innerHTML = "";
    (langLists ? langLists.target : fallbackTargetList(loc)).forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.code;
      o.textContent = l.name || U.langName(l.code, loc);
      targetSel.appendChild(o);
    });

    sourceSel.innerHTML = "";
    var auto = document.createElement("option");
    auto.value = "auto";
    auto.textContent = t("langAuto");
    sourceSel.appendChild(auto);
    (langLists ? langLists.target : fallbackTargetList(loc)).forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.code;
      o.textContent = l.name || U.langName(l.code, loc);
      sourceSel.appendChild(o);
    });
  }

  function ensureLanguages() {
    if (!L) return Promise.resolve(null);
    var loc = S.resolveLocale(settings.interfaceLang);
    return L.getCatalog(loc).then(function (catalog) {
      langLists = L.buildLists(catalog, loc, U.LANGS);
      return langLists;
    }).catch(function () { return null; });
  }

  // ---- blocked sites chips -------------------------------------------------

  function blockedListFromTextarea() {
    return ($("blockedSites").value || "").split(/[\n,]+/)
      .map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
  }

  function writeBlockedList(list) {
    $("blockedSites").value = list.join("\n");
    renderBlockedChips();
  }

  // Blocked sites as removable chips (kept in sync with the textarea).
  function renderBlockedChips() {
    var wrap = $("blocked-chips");
    if (!wrap) return;
    wrap.innerHTML = "";
    var list = blockedListFromTextarea();
    if (!list.length) {
      var empty = document.createElement("span");
      empty.className = "hint";
      empty.textContent = t("settingBlockedEmpty");
      wrap.appendChild(empty);
      return;
    }
    list.forEach(function (site) {
      var chip = document.createElement("span");
      chip.className = "chip";
      var txt = document.createElement("span");
      txt.textContent = site;
      var rm = document.createElement("button");
      rm.type = "button";
      rm.className = "chip-remove";
      rm.textContent = "×";
      rm.title = t("settingBlockedRemove");
      rm.addEventListener("click", function () {
        writeBlockedList(list.filter(function (x) { return x !== site; }));
      });
      chip.appendChild(txt);
      chip.appendChild(rm);
      wrap.appendChild(chip);
    });
    if ($("unblock-all-btn")) {
      $("unblock-all-btn").hidden = false;
      $("blocked-count").textContent = t("settingBlockedCount", [list.length]);
    }
  }

  // ---- texts ---------------------------------------------------------------

  function renderTexts() {
    var loc = S.resolveLocale(settings.interfaceLang);
    document.documentElement.lang = loc;
    $("title").textContent = t("optionsTitle");
    $("version").textContent = t("version");

    $("h-translation").textContent = t("sectionTranslation");
    $("l-source").textContent = t("settingSourceLang");
    $("l-target").textContent = t("settingTargetLang");
    $("l-offer").textContent = t("offerMode");
    $("opt-offer-ask").textContent = t("offerAsk");
    $("opt-offer-always").textContent = t("offerAlways");
    $("opt-offer-never").textContent = t("offerNever");
    $("l-auto-delay").textContent = t("settingAutoDelay");
    $("auto-delay-hint").textContent = t("settingAutoDelayHint");
    $("l-site-mode").textContent = t("siteMode");
    $("opt-site-ask").textContent = t("siteModeAsk");
    $("opt-site-once").textContent = t("siteModeOnce");
    $("opt-site-never").textContent = t("siteModeNever");
    $("site-mode-hint").textContent = t("settingSiteModeHint");

    $("h-pages").textContent = t("sectionPages");
    $("l-show-tooltip").textContent = t("settingShowTooltip");
    $("l-translate-selection").textContent = t("settingTranslateSelection");
    $("l-translate-attributes").textContent = t("settingTranslateAttributes");
    $("l-max-nodes").textContent = t("settingMaxNodes");
    $("max-nodes-hint").textContent = t("settingMaxNodesHint");
    $("l-max-chunk").textContent = t("settingMaxChunk");
    $("max-chunk-hint").textContent = t("settingMaxChunkHint");

    $("h-blocked").textContent = t("settingBlockedSites");
    $("l-blocked").textContent = t("settingBlockedSites");
    $("blocked-hint").textContent = t("settingBlockedSitesHint");
    if ($("unblock-all-btn")) $("unblock-all-btn").textContent = t("settingUnblockAll");

    $("h-interface").textContent = t("sectionInterface");
    $("l-interface-lang").textContent = t("settingInterfaceLang");
    $("opt-iface-auto").textContent = t("settingInterfaceLangAuto");
    $("opt-iface-ru").textContent = "Русский";
    $("opt-iface-en").textContent = "English";
    $("opt-iface-de").textContent = "Deutsch";
    $("opt-iface-uk").textContent = "Українська";
    $("interface-lang-note").textContent = t("settingInterfaceLangNote");
    $("shortcuts-btn").textContent = t("settingShortcutBtn");
    $("shortcuts-hint").textContent = t("settingShortcutHint");

    $("h-about").textContent = t("sectionAbout");
    $("test-btn").textContent = t("settingTestBtn");
    $("open-ext-btn").textContent = t("settingOpenExtension");
    $("about-links").textContent = t("settingLinks");

    $("save-btn").textContent = t("settingSave");
    $("reset-btn").textContent = t("settingReset");

    renderLangs(loc);
    renderBlockedChips();
  }

  // ---- values --------------------------------------------------------------

  function fillValues(values) {
    var v = values || settings;
    $("sourceLang").value = v.sourceLang || "auto";
    $("targetLang").value = v.targetLang || "ru";
    $("offerMode").value = v.offerMode || "ask";
    $("autoTranslateDelaySec").value = v.autoTranslateDelaySec === undefined ? 0.35 : v.autoTranslateDelaySec;
    $("siteMode").value = v.siteMode || "ask";
    $("showTooltip").checked = v.showTooltip !== false;
    $("translateSelection").checked = v.translateSelection !== false;
    $("translateAttributes").checked = v.translateAttributes === true;
    $("maxNodes").value = v.maxNodes === undefined ? 0 : v.maxNodes;
    $("maxChunkChars").value = v.maxChunkChars === undefined ? 0 : v.maxChunkChars;
    $("blockedSites").value = (v.blockedSites || []).join("\n");
    $("interfaceLang").value = v.interfaceLang || "auto";
  }

  function collect() {
    return {
      sourceLang: $("sourceLang").value,
      targetLang: $("targetLang").value,
      offerMode: $("offerMode").value,
      siteMode: $("siteMode").value,
      autoTranslateDelaySec: Math.max(0, Math.min(10, parseFloat($("autoTranslateDelaySec").value) || 0)),
      showTooltip: $("showTooltip").checked,
      translateSelection: $("translateSelection").checked,
      translateAttributes: $("translateAttributes").checked,
      maxNodes: Math.max(0, parseInt($("maxNodes").value, 10) || 0),
      maxChunkChars: Math.max(0, parseInt($("maxChunkChars").value, 10) || 0),
      blockedSites: blockedListFromTextarea(),
      interfaceLang: $("interfaceLang").value
    };
  }

  function flashSaved(text) {
    var el = $("saved");
    el.textContent = text;
    setTimeout(function () {
      if (el.textContent === text) el.textContent = "";
    }, 1600);
  }

  function reloadTexts() {
    return S.tFor(settings.interfaceLang).then(function (fn) {
      t = fn;
      return ensureLanguages();
    }).then(function () {
      var current = collect();
      renderTexts();
      // the language lists were rebuilt; restore the unsaved selections
      $("sourceLang").value = current.sourceLang;
      $("targetLang").value = current.targetLang;
    });
  }

  // ---- "test translation" button -------------------------------------------

  function runTest() {
    var out = $("test-result");
    out.textContent = "…";
    out.className = "hint";
    var from = $("sourceLang").value === "auto" ? "en" : $("sourceLang").value;
    var to = $("targetLang").value || "ru";
    chrome.runtime.sendMessage({ __kyumi: true, type: "translate", chunks: ["Hello"], from: from, to: to }, function (resp) {
      if (chrome.runtime.lastError) {
        out.textContent = t("settingTestErr", ["runtime error"]);
        out.className = "hint warn";
        return;
      }
      if (resp && resp.ok && resp.translations && resp.translations[0]) {
        out.textContent = t("settingTestOk", [resp.translations[0]]);
        out.className = "hint ok";
      } else {
        var code = (resp && resp.code) || "api";
        out.textContent = t("settingTestErr", [code]);
        out.className = "hint warn";
      }
    });
  }

  // ---- binding ---------------------------------------------------------------

  function bind() {
    $("blockedSites").addEventListener("input", renderBlockedChips);

    $("interfaceLang").addEventListener("change", function () {
      settings.interfaceLang = $("interfaceLang").value;
      reloadTexts();
    });

    $("shortcuts-btn").addEventListener("click", function () {
      // The shortcut editor is a browser page. chromium / chrome / helium all
      // expose it at chrome://extensions/shortcuts.
      chrome.runtime.sendMessage({ __kyumi: true, type: "openShortcuts" }, function () { void chrome.runtime.lastError; });
    });

    $("test-btn").addEventListener("click", runTest);

    $("open-ext-btn").addEventListener("click", function () {
      chrome.tabs.create({ url: REPO });
    });

    $("unblock-all-btn").addEventListener("click", function () {
      writeBlockedList([]);
    });

    $("form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var patch = collect();
      S.save(patch).then(function () {
        Object.keys(patch).forEach(function (k) { settings[k] = patch[k]; });
        flashSaved(t("settingSaved"));
      });
    });

    $("reset-btn").addEventListener("click", function () {
      S.reset().then(S.getAll).then(function (st) {
        settings = st;
        reloadTexts().then(function () {
          fillValues();
          flashSaved(t("settingResetDone"));
        });
      });
    });
  }

  function init() {
    S.getAll().then(function (st) {
      settings = st;
      return S.tFor(settings.interfaceLang);
    }).then(function (fn) {
      t = fn;
      return ensureLanguages();
    }).then(function () {
      renderTexts();
      fillValues();
      bind();
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== "sync") return;
        if (!changes.interfaceLang) return;
        settings.interfaceLang = changes.interfaceLang.newValue;
        reloadTexts();
      });
    });
  }

  init();
})();
