// KYUMI Page Translator — options page controller.

(function () {
  "use strict";

  var U = self.KyumiUtil;
  var S = self.KyumiSettings;
  var L = self.KyumiLangs;
  var langLists = null;
  var t = function (key) { return key; };
  var settings = S.defaults();

  var $ = function (id) { return document.getElementById(id); };

  function renderLangs(loc) {
    var sel = $("targetLang");
    sel.innerHTML = "";
    var targetList = langLists
      ? langLists.target
      : U.TARGET_LANGS.map(function (l) { return { code: l.code, name: U.langName(l.code, loc) }; });
    targetList.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.code;
      o.textContent = l.name || U.langName(l.code, loc);
      sel.appendChild(o);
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

  // Blocked sites as removable chips (kept in sync with the textarea).
  function renderBlockedChips() {
    var wrap = $("blocked-chips");
    if (!wrap) return;
    wrap.innerHTML = "";
    var list = ($("blockedSites").value || "").split(/[\n,]+/)
      .map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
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
        var left = list.filter(function (x) { return x !== site; });
        $("blockedSites").value = left.join("\n");
        renderBlockedChips();
      });
      chip.appendChild(txt);
      chip.appendChild(rm);
      wrap.appendChild(chip);
    });
  }

  function renderTexts() {
    var loc = S.resolveLocale(settings.interfaceLang);
    document.documentElement.lang = loc;
    $("title").textContent = t("optionsTitle");
    $("version").textContent = t("version");

    $("h-behavior").textContent = t("settingOfferMode");
    $("l-target").textContent = t("settingTargetLang");
    $("l-offer").textContent = t("offerMode");
    $("opt-offer-ask").textContent = t("offerAsk");
    $("opt-offer-always").textContent = t("offerAlways");
    $("opt-offer-never").textContent = t("offerNever");

    $("h-blocked").textContent = t("settingBlockedSites");
    $("l-blocked").textContent = t("settingBlockedSites");
    $("blocked-hint").textContent = t("settingBlockedSitesHint");

    $("h-interface").textContent = t("settingInterfaceLang");
    $("l-interface-lang").textContent = t("settingInterfaceLang");
    $("opt-iface-auto").textContent = t("settingInterfaceLangAuto");
    $("opt-iface-ru").textContent = "Русский";
    $("opt-iface-en").textContent = "English";

    $("save-btn").textContent = t("settingSave");
    $("reset-btn").textContent = t("settingReset");
    var sc = $("shortcuts-hint");
    if (sc) sc.textContent = t("settingShortcutsHint");

    renderLangs(loc);
    renderBlockedChips();
  }

  // Single place that applies stored values to the controls (targetLang
  // selection lives here, not in renderLangs, so the list builder has no
  // hidden side effects).
  function fillValues(values) {
    var v = values || settings;
    $("targetLang").value = v.targetLang || "ru";
    $("offerMode").value = v.offerMode || "ask";
    $("blockedSites").value = (v.blockedSites || []).join("\n");
    $("interfaceLang").value = v.interfaceLang || "auto";
  }

  function flashSaved(text) {
    var el = $("saved");
    el.textContent = text;
    setTimeout(function () {
      if (el.textContent === text) el.textContent = "";
    }, 1600);
  }

  function collect() {
    var blocked = $("blockedSites").value
      .split(/[\n,]+/)
      .map(function (s) { return s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""); })
      .filter(Boolean);
    return {
      targetLang: $("targetLang").value,
      offerMode: $("offerMode").value,
      blockedSites: blocked,
      interfaceLang: $("interfaceLang").value
    };
  }

  function reloadTexts() {
    return S.tFor(settings.interfaceLang).then(function (fn) {
      t = fn;
      return ensureLanguages();
    }).then(function () {
      var current = collect();
      renderTexts();
      // renderTexts() rebuilt the language list; restore the unsaved selection.
      $("targetLang").value = current.targetLang;
    });
  }

  function bind() {
    $("blockedSites").addEventListener("input", renderBlockedChips);

    $("interfaceLang").addEventListener("change", function () {
      settings.interfaceLang = $("interfaceLang").value;
      reloadTexts();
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
