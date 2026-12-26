// KYUMI Page Translator — hover tooltip with the original text.
// When the page is translated and the pointer enters a translated element, a
// small tooltip shows the node's original text (anchored above the element).

var KyumiTooltip = (function () {
  "use strict";

  // Walk the element's subtree (depth-first) for a text node that was
  // translated in this pass. Text can sit deeper than the first child
  // (e.g. <p>Title <a href="#">link</a></p> — both nodes are translated).
  function translatedNodeFor(el, originalByNode) {
    if (!el || el.nodeType !== 1) return null;
    var stack = [el];
    while (stack.length) {
      var cur = stack.pop();
      for (var n = cur.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) {
          if (originalByNode.has(n)) return n;
        } else if (n.nodeType === 1) {
          stack.push(n);
        }
      }
    }
    return null;
  }

  // deps: { originalByNode, isActive(), ensureWidget() -> widget, getWidget() }
  function create(deps) {
    var hoverNode = null;
    var tipTimer = null;

    function onMouseOver(ev) {
      if (!deps.isActive()) return;
      var t = ev.target;
      if (!t || t.nodeType !== 1) return;
      // Interactive elements get native tooltips/behaviour; skip them.
      var tag = t.tagName;
      if (tag === "A" || tag === "BUTTON" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      var node = translatedNodeFor(t, deps.originalByNode);
      if (!node) return;
      if (ev.relatedTarget && t.contains(ev.relatedTarget)) return;
      var original = deps.originalByNode.get(node);
      if (!original) return;
      if (tipTimer) clearTimeout(tipTimer);
      hoverNode = t;
      tipTimer = setTimeout(function () {
        tipTimer = null;
        if (hoverNode !== t) return;
        var w = deps.ensureWidget();
        if (w && w.showTip) w.showTip(original, t);
      }, 250);
    }

    function onMouseOut(ev) {
      var t = ev.target;
      if (!t || t.nodeType !== 1) return;
      if (ev.relatedTarget && t.contains(ev.relatedTarget)) return; // moving within the same element
      if (hoverNode === t) {
        hoverNode = null;
        if (tipTimer) { clearTimeout(tipTimer); tipTimer = null; }
        var w = deps.getWidget();
        if (w && w.hideTip) w.hideTip();
      }
    }

    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("mouseover", onMouseOver, true);
      document.addEventListener("mouseout", onMouseOut, true);
      window.addEventListener("scroll", function () {
        var w = deps.getWidget();
        if (w && w.hideTip) w.hideTip();
        hoverNode = null;
      }, { passive: true, capture: true });
    }

    return { onMouseOver: onMouseOver, onMouseOut: onMouseOut };
  }

  return { create: create, translatedNodeFor: translatedNodeFor };
})();

if (typeof self !== "undefined") self.KyumiTooltip = KyumiTooltip;
