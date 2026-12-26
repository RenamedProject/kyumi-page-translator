// KYUMI Page Translator — MV3 service worker.
// Owns network calls to Google Translate (fetch + host permissions) and
// per-tab translation state. Content scripts do all DOM work.

importScripts("shared/util.js", "shared/langs.js", "shared/settings.js", "shared/translator.js");

var S = self.KyumiSettings;
var T = self.KyumiTranslator;

var tabState = new Map(); // tabId -> "idle" | "translating" | "translated"

// Every chrome.* call that takes a tabId can fail with "No tab with id: N" if
// the tab disappears while a request is in flight (user closed it, navigated,
// extension reloaded). Helium/Chromium surface part of those failures as
// *uncaught* promise rejections even when a callback is supplied, which shows
// up in the extension errors page. These helpers swallow the rejection after
// inspecting chrome.runtime.lastError so nothing bubbles to the console.

function swallowLastError() {
  if (chrome.runtime.lastError) {
    var msg = chrome.runtime.lastError.message;
    return msg || "runtime error";
  }
  return null;
}

// Safe wrapper for chrome.tabs.get / safeSendMessage style calls that return a
// promise in MV3 but reject when the tab is gone.
function getTab(tabId) {
  return new Promise(function (resolve) {
    if (tabId === null || tabId === undefined) return resolve(null);
    try {
      var maybe = chrome.tabs.get(tabId, function (tab) {
        if (swallowLastError()) resolve(null);
        else resolve(tab || null);
      });
      // Older promise-only builds: attach a catch so rejections never bubble.
      if (maybe && typeof maybe.then === "function") {
        maybe.then(function (tab) { resolve(tab || null); }, function () { resolve(null); });
      }
    } catch (e) {
      resolve(null);
    }
  });
}

function safeSendMessage(tabId, message) {
  return new Promise(function (resolve) {
    if (tabId === null || tabId === undefined) return resolve({ ok: false, code: "no_tab" });
    try {
      chrome.tabs.sendMessage(tabId, message, function (resp) {
        var err = swallowLastError();
        if (err) {
          var noTab = /No tab with id/i.test(err);
          resolve({ ok: false, code: noTab ? "no_tab" : "no_content_script", message: err });
        } else {
          resolve(resp || { ok: true });
        }
      });
    } catch (e) {
      resolve({ ok: false, code: "no_tab", message: String((e && e.message) || e) });
    }
  });
}

function safeBadgeBackgroundColor(tabId, color) {
  try {
    var p = chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: color });
    if (p && typeof p.catch === "function") p.catch(function () {});
  } catch (e) { /* tab may be gone */ }
  swallowLastError();
}

function safeBadgeText(tabId, text) {
  try {
    var p = chrome.action.setBadgeText({ tabId: tabId, text: text });
    if (p && typeof p.catch === "function") p.catch(function () {});
  } catch (e) { /* tab may be gone */ }
  swallowLastError();
}

function setTabState(tabId, state) {
  if (tabId === null || tabId === undefined) return;
  tabState.set(tabId, state);
  var badge = state === "translated" ? "K" : state === "translating" ? "…" : "";
  safeBadgeBackgroundColor(tabId, "#FF8C1A");
  safeBadgeText(tabId, badge);
}

// ---------- translator calls (from content scripts, which cannot cross-origin
// fetch outside their permissions) ----------

async function handleTranslate(request) {
  var settings = await S.getAll();
  var from = request.from || "auto";
  var to = request.to || settings.targetLang;

  var chunks = request.chunks || [];
  if (!chunks.length) return { ok: true, translations: [] };

  try {
    var translations = await T.translateBatch(chunks, from, to);
    return { ok: true, translations: translations, from: from, to: to };
  } catch (err) {
    return { __kyumiError: true, code: (err && err.code) || "api", message: (err && err.message) || String(err) };
  }
}

// ---------- popup -> content script relay ----------

function relayToTab(tabId, msg) {
  if (tabId === null || tabId === undefined) {
    return Promise.resolve({ ok: false, code: "no_tab" });
  }
  var full = Object.assign({ __kyumi: true }, msg);
  return getTab(tabId).then(function (tab) {
    if (!tab) return { ok: false, code: "no_tab" };
    return safeSendMessage(tabId, full);
  });
}

// ---------- message router ----------

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || !msg.__kyumi) return;

  if (msg.type === "translate") {
    handleTranslate(msg).then(sendResponse);
    return true;
  }

  if (msg.type === "tabState") {
    var tabId = sender && sender.tab && sender.tab.id;
    if (tabId !== undefined) setTabState(tabId, msg.state);
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === "getTabStatus") {
    var id = msg.tabId;
    relayToTab(id, { type: "getStatus" }).then(function (resp) {
      if (resp && resp.ok) {
        sendResponse(resp);
      } else {
        sendResponse({ ok: false, code: (resp && resp.code) || "no_content_script" });
      }
    });
    return true;
  }

  if (msg.type === "translatePage") {
    relayToTab(msg.tabId, { type: "translatePage", from: msg.from, to: msg.to }).then(sendResponse);
    return true;
  }

  if (msg.type === "restorePage") {
    relayToTab(msg.tabId, { type: "restorePage" }).then(sendResponse);
    return true;
  }

  if (msg.type === "blockSite") {
    relayToTab(msg.tabId, { type: "blockSite" }).then(sendResponse);
    return true;
  }

  if (msg.type === "translateSelection") {
    // popup "Перевести выделенное": the content script reads its own selection
    relayToTab(msg.tabId, { type: "translateSelection" }).then(sendResponse);
    return true;
  }

  if (msg.type === "unblockSite") {
    // "Разрешить на этом сайте": drop the host from blockedSites, forget the
    // per-session "already offered" mark and hide a standing block.
    var blockedHost = msg.host || "";
    if (blockedHost) {
      S.getAll().then(function (st) {
        var list = (st.blockedSites || []).filter(function (x) {
          var b = String(x || "").trim().toLowerCase().replace(/^www\./, "");
          return b !== blockedHost && ("." + b) !== ("." + blockedHost);
        });
        return S.save({ blockedSites: list });
      }).then(function () {
        return relayToTab(msg.tabId, { type: "resetSiteSession" });
      }).then(function () { sendResponse({ ok: true }); });
      return true;
    }
    sendResponse({ ok: false });
    return;
  }

  if (msg.type === "askAgain") {
    // "Спросить снова на этом сайте": clear the session mark, then let the
    // content script re-evaluate the offer (without a page reload).
    relayToTab(msg.tabId, { type: "resetSiteSession" }).then(function () { sendResponse({ ok: true }); });
    return true;
  }

  if (msg.type === "openShortcuts") {
    // The shortcuts page is a browser page; tabs.create is the only way to
    // reach it from an extension. chrome://extensions/shortcuts works for
    // Chromium/Chrome/Helium; the callback also tries the active browser's
    // scheme by messaging the content script is not possible, so use the
    // standard URL.
    try {
      var url = msg.url || "chrome://extensions/shortcuts";
      chrome.tabs.create({ url: url }, function () { void chrome.runtime.lastError; });
      sendResponse({ ok: true });
    } catch (e) { sendResponse({ ok: false }); }
    return;
  }

  if (msg.type === "openOptions") {
    try {
      chrome.runtime.openOptionsPage();
    } catch (e) { /* ignore */ }
    sendResponse({ ok: true });
    return;
  }
});

chrome.tabs.onRemoved.addListener(function (tabId) {
  tabState.delete(tabId);
});

chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
  if (changeInfo.status === "loading") {
    tabState.delete(tabId);
    safeBadgeText(tabId, "");
    return;
  }
  // "complete" on a tab we don't track (e.g. the SW was asleep and lost its
  // in-memory tabState) — ask the content script and restore the badge.
  if (changeInfo.status === "complete" && !tabState.has(tabId)) {
    relayToTab(tabId, { type: "getStatus" }).then(function (status) {
      if (status && status.ok && status.active) setTabState(tabId, "translated");
    });
  }
});

chrome.tabs.onActivated.addListener(function (info) {
  // Switching back to a tab after the SW slept: re-sync the badge from the
  // page's actual state instead of trusting a lost Map entry.
  var tabId = info && info.tabId;
  if (tabId === undefined || tabState.has(tabId)) return;
  relayToTab(tabId, { type: "getStatus" }).then(function (status) {
    if (status && status.ok && status.active) setTabState(tabId, "translated");
  });
});

// ---------- keyboard shortcut + context menu ------------------------------

function activeTab() {
  // Promise style when available (Chromium 88+ / MV3), callback fallback for
  // exotic builds. Never attach both at once: the query would run twice.
  try {
    var q = chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (q && typeof q.then === "function") {
      return q.then(function (tabs) { return tabs && tabs[0] ? tabs[0] : null; }, function () { return null; });
    }
  } catch (e) { /* fall through to the callback form */ }
  return new Promise(function (resolve) {
    try {
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, function (tabs) {
        void chrome.runtime.lastError;
        resolve(tabs && tabs[0] ? tabs[0] : null);
      });
    } catch (e) {
      resolve(null);
    }
  });
}

function toggleTranslation(tabId) {
  return relayToTab(tabId, { type: "getStatus" }).then(function (status) {
    var active = !!(status && status.ok && status.active);
    return relayToTab(tabId, active ? { type: "restorePage" } : { type: "translatePage" });
  });
}

function ensureMenus() {
  try {
    chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: "kyumi-translate",
      title: chrome.i18n.getMessage("menuTranslate") || "Перевести страницу",
      contexts: ["page"]
    });
    chrome.contextMenus.create({
      id: "kyumi-never",
      title: chrome.i18n.getMessage("menuNever") || "Не предлагать на этом сайте",
      contexts: ["page"]
    });
    chrome.contextMenus.create({
      id: "kyumi-translate-selection",
      title: chrome.i18n.getMessage("menuTranslateSelection") || "Перевести выделенное",
      contexts: ["selection"]
    });
  } catch (e) { /* ignore */ }
}

if (chrome.contextMenus) {
  chrome.contextMenus.onClicked.addListener(function (info, tab) {
    if (!tab || tab.id === undefined) return;
    if (info.menuItemId === "kyumi-translate") {
      toggleTranslation(tab.id);
    } else if (info.menuItemId === "kyumi-never") {
      relayToTab(tab.id, { type: "blockSite" });
    } else if (info.menuItemId === "kyumi-translate-selection") {
      // The page keeps the selection range, so the content script reads it
      // (and knows where to place the bubble); the text is a fallback.
      relayToTab(tab.id, { type: "translateSelection", text: info.selectionText || "" });
    }
  });
}

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(function (command) {
    if (command !== "toggle-translate") return;
    activeTab().then(function (tab) {
      if (tab && tab.id !== undefined) return toggleTranslation(tab.id);
    });
  });
}

function allowSessionFromContent() {
  // chrome.storage.session is service-worker-only by default (trusted
  // contexts). The content script stores the per-session "already offered"
  // marks there, so let it in. Everything else stays restricted.
  try {
    if (chrome.storage.session && chrome.storage.session.setAccessLevel) {
      var p = chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });
      if (p && typeof p.catch === "function") p.catch(function () {});
    }
  } catch (e) { /* older builds: fall back to the message relays below */ }
}

chrome.runtime.onInstalled.addListener(function () {
  // Warm up settings defaults so the first popup is fast.
  S.getAll();
  ensureMenus();
  allowSessionFromContent();
});

// Service worker restarts (sleep/wake) do not fire onInstalled; make sure the
// context menu exists again after a restart (and the session storage stays
// readable from content scripts).
chrome.runtime.onStartup.addListener(function () {
  ensureMenus();
  allowSessionFromContent();
});
allowSessionFromContent();
