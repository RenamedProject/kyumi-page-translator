// KYUMI Page Translator — translate the selected text.
// Exposes KyumiSelection.create(deps): reads the selection, sends the text to
// the background translator and shows a small bubble near the selection.
// The bubble element lives in the shared page widget (KyumiWidget).

var KyumiSelection = (function () {
  "use strict";

  // Normalize the current selection text: collapse whitespace, trim. Returns
  // "" when there is nothing meaningful selected.
  function currentSelectionText() {
    var sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return "";
    return String(sel.toString() || "").replace(/\s+/g, " ").trim();
  }

  // Where to anchor the bubble: the selection's bounding rect (top-center),
  // clamped into the viewport.
  function selectionAnchor() {
    var sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0) return null;
    try {
      var r = sel.getRangeAt(0).getBoundingClientRect();
      if (r && (r.width || r.height)) {
        return {
          left: Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - 320)),
          top: Math.max(8, r.top - 10),
          below: r.bottom + 10
        };
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  // deps: {
  //   t(key), effectiveSource(), targetLang(), sendRuntime(msg) -> Promise,
  //   ensureWidget() -> widget, hideSoon callback used for selectionchange
  // }
  function create(deps) {
    var busy = false;
    var timer = null;

    function hideSoon() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        if (deps.widget() && deps.widget().hideBubble) deps.widget().hideBubble();
      }, 100);
    }

    function translateSelection() {
      var text = currentSelectionText();
      if (!text || busy) return;
      if (text.length > 2000) text = text.slice(0, 2000);
      var from = deps.effectiveSource();
      var to = deps.targetLang();
      var anchor = selectionAnchor();
      var w = deps.ensureWidget();
      busy = true;
      w.showBubble("…", { x: anchor ? anchor.left : 16, y: anchor ? anchor.top : 16 }, true);

      deps.sendRuntime({ __kyumi: true, type: "translate", chunks: [text], from: from, to: to }).then(function (resp) {
        busy = false;
        if (!resp || resp.__kyumiError || !resp.translations || !resp.translations[0]) {
          deps.ensureWidget().showBubble(deps.t("selError"), { x: anchor ? anchor.left : 16, y: anchor ? anchor.top : 16 }, false, true);
          return;
        }
        deps.ensureWidget().showBubble(String(resp.translations[0]).trim(), { x: anchor ? anchor.left : 16, y: anchor ? anchor.top : 16 }, false);
      });
    }

    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("selectionchange", hideSoon);
    }

    return { translateSelection: translateSelection, currentSelectionText: currentSelectionText };
  }

  return { create: create, currentSelectionText: currentSelectionText, selectionAnchor: selectionAnchor };
})();

if (typeof self !== "undefined") self.KyumiSelection = KyumiSelection;
