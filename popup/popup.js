// KYUMI Page Translator — toolbar popup controller.

(function () {
  "use strict";

  var U = self.KyumiUtil;
  var S = self.KyumiSettings;
  var L = self.KyumiLangs;
  var langLists = null; // { target: [{code,name}], source: [{code,name}] } loaded lazily
  var t = function (key) { return key; };
  var settings = S.defaults();
  var tabId = null;
  var status = { ok: false, active: false, busy: false, pageLang: "", host: "", blocked: false, siteMode: "ask", offeredThisSession: false };
  var renderedLocale = "";
  var pollTimer = null;

  var $ = function (id) { return document.getElementById(id); };

  function send(msg) {
    return new Promise(function (resolve) {
      msg = Object.assign({ __kyumi: true, tabId: tabId }, msg);
      try {
        chrome.runtime.sendMessage(msg, function (resp) {
          if (chrome.runtime.lastError) resolve({ ok: false, code: "no_content_script" });
          else resolve(resp || { ok: true });
        });
      } catch (e) {
        resolve({ ok: false, code: "no_content_script" });
      }
    });
  }

  function renderLangs(loc) {
    var srcSel = $("source-lang");
    var tgtSel = $("target-lang");
    var lists = langLists;

    srcSel.innerHTML = "";
    tgtSel.innerHTML = "";
    var sourceList = lists ? lists.source : U.SOURCE_LANGS.map(function (l) {
      return { code: l.code, name: l.code === "auto" ? null : U.langName(l.code, loc) };
    });
    var targetList = lists ? lists.target : U.TARGET_LANGS.map(function (l) {
      return { code: l.code, name: U.langName(l.code, loc) };
    });

    sourceList.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.code;
      o.textContent = l.code === "auto" ? t("langAuto") : (l.name || U.langName(l.code, loc));
      srcSel.appendChild(o);
    });
    targetList.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.code;
      o.textContent = l.name || U.langName(l.code, loc);
      tgtSel.appendChild(o);
    });

    srcSel.value = settings.sourceLang || "auto";
    tgtSel.value = settings.targetLang || "ru";
  }

  function ensureLanguages() {
    if (!L) return Promise.resolve(null);
    var loc = S.resolveLocale(settings.interfaceLang);
    return L.getCatalog(loc).then(function (catalog) {
      langLists = L.buildLists(catalog, loc, U.LANGS);
      return langLists;
    }).catch(function () { return null; });
  }

  function renderTexts() {
    document.documentElement.lang = S.resolveLocale(settings.interfaceLang);
    $("version").textContent = t("version");
    $("translate-btn").textContent = t("btnTranslate");
    $("restore-btn").textContent = t("btnRestore");
    $("selection-btn").textContent = t("btnTranslateSelection");
    $("original-btn").textContent = t("btnShowOriginal");
    $("options-btn").textContent = t("btnSettings");
    if ($("notice-btn")) $("notice-btn").textContent = t("btnAskAgain");
  }

  function renderSite() {
    var host = status.host || "";
    $("site-host").textContent = host || "—";
    var loc = S.resolveLocale(settings.interfaceLang);
    var langEl = $("site-lang");
    if (langEl) langEl.textContent = status.pageLang && U.isSupportedLang(status.pageLang)
      ? S.fillSubs(t("siteDetected"), [U.langName(status.pageLang, loc)])
      : "";
  }

  function renderStatus() {
    var el = $("status");
    if (!status.ok) el.textContent = t("errorNoContentScript");
    else if (status.busy) {
      var pr = status.progress;
      if (pr && pr.total) {
        el.textContent = t("statusProgress", [pr.done, pr.total]);
      } else {
        el.textContent = t("statusTranslating");
      }
    }
    else if (status.active) el.textContent = t("statusTranslated");
    else if (status.blocked) el.textContent = t("statusBlocked");
    else el.textContent = t("statusIdle");
    el.classList.toggle("ok", status.ok && status.active && !status.busy);

    $("translate-btn").disabled = !status.ok || !!status.busy;
    $("restore-btn").disabled = !status.ok || !!status.busy || !status.active;
    // "Translate selection" works even on a not-yet-translated page (any page
    // with a content script); it needs a content script and a live tab.
    $("selection-btn").disabled = !status.ok || !!status.busy;
    // "Show original" is a page-wide restore: only meaningful while translated.
    $("original-btn").disabled = !status.ok || !!status.active || !!status.busy;

    // Notice row: blocked site -> "Allow on this site"; siteMode "once" and the
    // offer was already shown this session -> "Ask again".
    var notice = $("notice");
    if (notice) {
      if (status.ok && status.blocked) {
        notice.hidden = false;
        $("notice-text").textContent = t("statusBlocked");
        $("notice-btn").textContent = t("btnUnblockSite");
        $("notice-btn").dataset.action = "unblock";
      } else if (status.ok && status.siteMode === "once" && status.offeredThisSession) {
        notice.hidden = false;
        $("notice-text").textContent = t("statusIdle");
        $("notice-btn").textContent = t("btnAskAgain");
        $("notice-btn").dataset.action = "askAgain";
      } else {
        notice.hidden = true;
        $("notice-btn").dataset.action = "";
      }
    }
  }

  function render() {
    // Rebuild option lists only when the interface language changes, so a
    // settings re-render never resets the user's in-progress choice.
    if (!tabId) {
      // The tab is gone (closed while the popup was opening): nothing to offer.
      $("translate-btn").disabled = true;
      $("restore-btn").disabled = true;
      return;
    }
    var loc = S.resolveLocale(settings.interfaceLang);
    if (loc !== renderedLocale) {
      renderedLocale = loc;
      renderLangs(loc);
    }
    renderTexts();
    renderSite();
    renderStatus();
  }

  function applyTabHost(tab) {
    if (tab && tab.url) {
      try {
        status.host = new URL(tab.url).hostname.replace(/^www\./, "");
      } catch (e) { /* internal page */ }
    }
    renderSite();
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  // While a translation pass is running, poll the content script so the
  // "Переводим… X/Y" counter in the popup stays current. Self-stops when the
  // pass ends; capped so it can never run forever if a tab dies.
  function startPolling() {
    if (pollTimer) return;
    var ticks = 0;
    pollTimer = setInterval(function () {
      ticks++;
      if (!tabId || ticks > 120) { stopPolling(); return; }
      send({ type: "getTabStatus" }).then(function (resp) {
        if (resp && resp.ok) {
          status.ok = true;
          status.active = !!resp.active;
          status.busy = !!resp.busy;
          status.progress = resp.progress || null;
          status.pageLang = resp.pageLang || status.pageLang;
          status.host = resp.host || status.host;
          status.blocked = !!resp.blocked;
          status.siteMode = resp.siteMode || status.siteMode;
          status.offeredThisSession = !!resp.offeredThisSession;
        } else {
          status.busy = false;
        }
        if (!status.busy) stopPolling();
        renderStatus();
      });
    }, 350);
  }

  function refreshStatus() {
    return send({ type: "getTabStatus" }).then(function (resp) {
      if (resp && resp.ok) {
        status = {
          ok: true,
          active: !!resp.active,
          busy: !!resp.busy,
          progress: resp.progress || null,
          pageLang: resp.pageLang || "",
          host: resp.host || "",
          blocked: !!resp.blocked,
          siteMode: resp.siteMode || "ask",
          offeredThisSession: !!resp.offeredThisSession
        };
      } else {
        status = { ok: false, active: false, busy: false, pageLang: "", host: "" };
        // The tab may have been closed while the popup was opening — a
        // rejected chrome.tabs.get must not surface as an uncaught rejection.
        try {
          var got = chrome.tabs.get(tabId, function (tab) {
            if (chrome.runtime.lastError) return;
            applyTabHost(tab);
          });
          // Promise-only builds: attach a handler without duplicating the
          // callback path (a build supports one style or the other).
          if (got && typeof got.then === "function") {
            got.then(applyTabHost, function () { /* tab is gone */ });
          }
        } catch (e) { /* ignore */ }
      }
    });
  }

  function persist(patch) {
    Object.keys(patch).forEach(function (k) { settings[k] = patch[k]; });
    S.save(patch);
  }

  function openOptions() {
    chrome.runtime.openOptionsPage();
    window.close();
  }

  function bind() {
    $("source-lang").addEventListener("change", function (ev) {
      persist({ sourceLang: ev.target.value });
    });

    $("target-lang").addEventListener("change", function (ev) {
      persist({ targetLang: ev.target.value });
    });

    $("translate-btn").addEventListener("click", function () {
      var from = $("source-lang").value || "auto";
      var to = $("target-lang").value || "ru";
      status.busy = true;
      renderStatus();
      send({ type: "translatePage", from: from, to: to }).then(function (resp) {
        if (!resp || !resp.ok) {
          status.ok = false;
          status.busy = false;
          renderStatus();
          return;
        }
        startPolling();
      });
    });

    $("restore-btn").addEventListener("click", function () {
      stopPolling();
      send({ type: "restorePage" }).then(function () {
        setTimeout(function () {
          refreshStatus().then(renderStatus);
        }, 200);
      });
    });

    $("selection-btn").addEventListener("click", function () {
      // "Перевести выделенное" from the popup: the content script reads its
      // own selection (same path as the context-menu item) and shows a bubble.
      send({ type: "translateSelection" }).then(function () { window.close(); });
    });

    $("original-btn").addEventListener("click", function () {
      stopPolling();
      send({ type: "restorePage" }).then(function () {
        setTimeout(function () { refreshStatus().then(renderStatus); }, 200);
      });
    });

    $("notice-btn").addEventListener("click", function () {
      var action = $("notice-btn").dataset.action;
      if (action === "unblock") {
        send({ type: "unblockSite", host: status.host }).then(function () {
          refreshStatus().then(renderStatus);
        });
      } else if (action === "askAgain") {
        send({ type: "askAgain" }).then(function () {
          refreshStatus().then(renderStatus);
          window.close();
        });
      }
    });

    $("options-btn").addEventListener("click", openOptions);
  }

  function init() {
    // chrome.tabs.query supports both callback and promise styles; use the
    // promise form and fall back to the callback one for older builds.
    var query;
    try {
      query = chrome.tabs.query({ active: true, currentWindow: true });
      if (!query || typeof query.then !== "function") throw new Error("no promise");
    } catch (e) {
      query = new Promise(function (resolve) {
        try {
          chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
            resolve(tabs || []);
          });
        } catch (err) {
          resolve([]);
        }
      });
    }
    Promise.resolve(query).then(function (tabs) {
      var tab = tabs && tabs[0];
      tabId = tab ? tab.id : null;
    }).catch(function () {}).then(function () {
      return S.getAll();
    }).then(function (st) {
      settings = st;
      return S.tFor(settings.interfaceLang);
    }).then(function (fn) {
      t = fn;
      return ensureLanguages();
    }).then(function () {
      return refreshStatus();
    }).then(function () {
      render();
      bind();
    });
  }

  window.addEventListener("beforeunload", stopPolling);

  init();
})();
