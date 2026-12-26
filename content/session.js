// KYUMI Page Translator — page translation state.
// One session object per page (active / busy / languages / progress), the
// monotonic pass counter that discards stale async responses after a
// restore/restart, the persistent node sets (translated / known / originals)
// and the per-session "offer was already shown" marks for siteMode "once".

var KyumiSession = (function () {
  "use strict";

  var SESSION_KEY = "kyumiOfferedSites"; // chrome.storage.session: array of hosts

  function create() {
    var state = {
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

    // Nodes the extension has already translated (persistent WeakSets instead of
    // rebuilding them from session.records on every mutation).
    var ownNodes = new WeakSet();
    var knownNodes = new WeakSet();

    // node -> original text, used by the hover tooltip ("show original").
    var originalByNode = new WeakMap();

    // siteMode "once": the offer is shown at most once per browser session for
    // this host. The host is remembered in chrome.storage.session (in-memory,
    // cleared when the browser exits), so opening the site again in the same
    // session does not nag; "Спросить снова" in the popup clears the entry.
    var offeredThisSession = false;
    var sessionHosts = null; // cached Set for this content-script instance

    function bumpPass() {
      return ++passId;
    }

    function currentPass() {
      return passId;
    }

    // Was the response for `myPass` superseded by a restore or a new pass?
    function isStale(myPass) {
      return myPass !== passId;
    }

    // Remember a translated record (node + original + translation).
    function record(rec) {
      ownNodes.add(rec.node);
      knownNodes.add(rec.node);
      originalByNode.set(rec.node, rec.original);
    }

    function recordAll(records) {
      records.forEach(record);
    }

    // Stop tracking a node: drop it from the persistent sets and forget its
    // original text.
    function forget(node) {
      ownNodes.delete(node);
      knownNodes.delete(node);
      originalByNode.delete(node);
    }

    function isOwnNode(node) {
      return ownNodes.has(node);
    }

    function isKnownNode(node) {
      return knownNodes.has(node);
    }

    // ---- siteMode "once" (chrome.storage.session) ---------------------------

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

    function markOfferedThisSession(host, siteMode) {
      if (siteMode !== "once") return;
      offeredThisSession = true;
      if (!host) return;
      loadSessionHosts().then(function (set) {
        if (set.has(host)) return;
        set.add(host);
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
    function wasOfferedThisSession(host) {
      return loadSessionHosts().then(function (set) { return set.has(host); });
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

    return {
      state: state,
      bumpPass: bumpPass,
      currentPass: currentPass,
      isStale: isStale,
      record: record,
      recordAll: recordAll,
      forget: forget,
      isOwnNode: isOwnNode,
      isKnownNode: isKnownNode,
      originalByNode: originalByNode,
      isOfferedThisSession: function () { return offeredThisSession; },
      setOfferedThisSession: function (v) { offeredThisSession = !!v; },
      markOfferedThisSession: markOfferedThisSession,
      wasOfferedThisSession: wasOfferedThisSession,
      clearSessionHost: clearSessionHost
    };
  }

  return { create: create };
})();

if (typeof self !== "undefined") self.KyumiSession = KyumiSession;
