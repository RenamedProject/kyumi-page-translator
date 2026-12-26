// KYUMI Page Translator — page overlay: compact offer bar pinned to the top-right.
// Rendered inside a closed-off shadow root so the host page cannot style or
// break it (and vice versa).

(function () {
  "use strict";

  // Omarchy-style pill (variant C): flat dark surface, no shadow, thin border,
  // round orange "K" badge, pill buttons. Palette stays the same as before:
  // wet-asphalt grays, orange #ff8c1a, text #f2f3f5.
  // Icon variant M (the same SVG shipped as icons/icon.svg): rounded asphalt
  // square with a thin geometric orange "K". Inlined so it can live inside the
  // shadow root without chrome-extension:// image URLs (CSP-safe).
  var ICON_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">' +
    '<rect x="4" y="4" width="120" height="120" rx="28" fill="#1E2126"/>' +
    '<rect x="4" y="4" width="120" height="120" rx="28" fill="none" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="2"/>' +
    '<path d="M38 30 H50 V56 L78 30 H94 L68 62 L96 98 H80 L50 70 V98 H38 Z" fill="none" stroke="#FF8C1A" stroke-width="5" stroke-linejoin="round"/>' +
    '<path d="M38 30 H50 V98 H38 Z" fill="#FF8C1A"/>' +
    '<path d="M78 30 H94 L68 62" fill="#FF8C1A"/>' +
    '<path d="M68 62 L96 98 H80 L50 70" fill="none" stroke="#FF8C1A" stroke-width="5" stroke-linejoin="round"/>' +
    '</svg>';

  var STYLES = [
    ":host { all: initial; }",
    ".kyumi-bar {",
    "  position: fixed; top: 14px; right: 14px; z-index: 2147483647;",
    "  display: flex; flex-direction: row; flex-wrap: nowrap; align-items: center; gap: 6px;",
    "  width: max-content; max-width: min(760px, calc(100vw - 28px));",
    "  padding: 6px 6px 6px 8px; border-radius: 999px; min-height: 38px;",
    "  background: #23262b;",
    "  border: 1px solid rgba(255, 255, 255, 0.10);",
    "  color: #f2f3f5;",
    "  box-shadow: none;",
    "  font: 12.5px/1.35 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;",
    "  text-align: left; direction: ltr;",
    "  opacity: 0; transform: translateY(-6px); pointer-events: none;",
    "  transition: opacity 0.18s ease, transform 0.18s ease;",
    "  box-sizing: border-box;",
    "}",
    ".kyumi-bar.kyumi-visible { opacity: 1; transform: translateY(0); pointer-events: auto; }",
    ".kyumi-bar * { box-sizing: border-box; font-family: inherit; }",
    ".kyumi-icon {",
    "  flex: 0 0 auto; width: 24px; height: 24px; border-radius: 6px; display: block; overflow: hidden;",
    "}",
    ".kyumi-icon svg { display: block; width: 100%; height: 100%; }",
    ".kyumi-text { flex: 0 1 auto; display: block; min-width: 100px; max-width: 200px; }",
    ".kyumi-msg { display: inline; white-space: normal; overflow-wrap: anywhere; word-break: normal; }",
    ".kyumi-sub { display: block; margin-top: 1px; font-size: 11px; color: #b9bec7; white-space: normal; }",
    ".kyumi-actions { flex: 0 0 auto; display: flex; flex-direction: row; flex-wrap: nowrap; align-items: center; gap: 4px; }",
    ".kyumi-bar button {",
    "  appearance: none; border: 0; cursor: pointer; border-radius: 999px; font: inherit; line-height: 1.35;",
    "  color: inherit; white-space: nowrap; margin: 0; text-transform: none; letter-spacing: normal;",
    "}",
    ".kyumi-btn-primary { padding: 5px 12px; background: #ff8c1a; color: #1b1e23; font-weight: 700; }",
    ".kyumi-btn-primary:hover { background: #ffa23d; }",
    ".kyumi-btn-primary:disabled { opacity: 0.6; cursor: default; }",
    ".kyumi-btn-ghost { padding: 5px 8px; background: rgba(255, 255, 255, 0.05); color: #d7dbe2; font-size: 12px; }",
    ".kyumi-btn-ghost:hover { background: rgba(255, 255, 255, 0.10); color: #ffffff; }",
    ".kyumi-btn-icon { width: 24px; height: 24px; padding: 0; border-radius: 50%; background: transparent; color: #cfd3da; font-size: 16px; line-height: 1; }",
    ".kyumi-btn-icon:hover { background: rgba(255, 255, 255, 0.08); color: #ffffff; }",
    ".kyumi-lang { flex: 0 0 auto; appearance: none; border: 1px solid rgba(255,255,255,0.10); border-radius: 999px; background: #2a2e34; color: #f2f3f5; font: inherit; font-size: 12px; padding: 4px 6px; cursor: pointer; outline: none; max-width: 96px; }",
    ".kyumi-lang:hover { background: #333841; }",
    ".kyumi-lang:focus-visible { outline: 2px solid #ff8c1a; outline-offset: 1px; }",
    ".kyumi-bar.kyumi-error .kyumi-sub { color: #ffb4a8; }",
    "@media (prefers-reduced-motion: reduce) { .kyumi-bar { transition: none; } }",
    "/* selection translation bubble */",
    ".kyumi-bubble {",
    "  position: fixed; z-index: 2147483647; display: block; max-width: min(380px, calc(100vw - 24px));",
    "  padding: 10px 12px; border-radius: 12px; background: #23262b; color: #f2f3f5;",
    "  border: 1px solid rgba(255,255,255,0.10); box-shadow: 0 8px 28px rgba(0,0,0,0.45);",
    "  font: 13px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;",
    "  box-sizing: border-box; opacity: 0; transform: translateY(-4px);",
    "  transition: opacity 0.14s ease, transform 0.14s ease;",
    "}",
    ".kyumi-bubble.kyumi-bubble-visible { opacity: 1; transform: translateY(0); }",
    ".kyumi-bubble.kyumi-bubble-error { color: #ffb4a8; }",
    ".kyumi-bubble.kyumi-bubble-loading { color: #b9bec7; }",
    ".kyumi-bubble .kyumi-bubble-text { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }",
    ".kyumi-bubble .kyumi-bubble-close { position: absolute; top: 4px; right: 4px; width: 22px; height: 22px; border: 0; border-radius: 50%; background: transparent; color: #cfd3da; font: 15px/1 sans-serif; cursor: pointer; padding: 0; }",
    ".kyumi-bubble .kyumi-bubble-close:hover { background: rgba(255,255,255,0.08); color: #fff; }",
    "/* hover tooltip with the original text */",
    ".kyumi-tip {",
    "  position: fixed; z-index: 2147483647; display: block; max-width: min(420px, calc(100vw - 16px));",
    "  padding: 7px 10px; border-radius: 9px; background: #1E2126; color: #e8eaed;",
    "  border: 1px solid rgba(255,255,255,0.10); box-shadow: 0 6px 18px rgba(0,0,0,0.4);",
    "  font: 12px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;",
    "  white-space: pre-wrap; overflow-wrap: anywhere; pointer-events: none;",
    "  opacity: 0; transform: translateY(-3px); transition: opacity 0.12s ease, transform 0.12s ease;",
    "}",
    ".kyumi-tip.kyumi-tip-visible { opacity: 1; transform: translateY(0); }",
    "/* dictionary card opened by clicking a translated paragraph */",
    ".kyumi-card {",
    "  position: fixed; z-index: 2147483647; display: block; width: min(380px, calc(100vw - 24px));",
    "  padding: 12px 14px; border-radius: 14px; background: #23262b; color: #f2f3f5;",
    "  border: 1px solid rgba(255,255,255,0.12); box-shadow: 0 12px 34px rgba(0,0,0,0.5);",
    "  font: 13px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;",
    "  box-sizing: border-box; opacity: 0; transform: translateY(-4px); pointer-events: none;",
    "  transition: opacity 0.14s ease, transform 0.14s ease;",
    "}",
    ".kyumi-card.kyumi-card-visible { opacity: 1; transform: translateY(0); pointer-events: auto; }",
    ".kyumi-card-close { position: absolute; top: 6px; right: 6px; width: 24px; height: 24px; border: 0; border-radius: 50%; background: transparent; color: #cfd3da; font: 16px/1 sans-serif; cursor: pointer; padding: 0; }",
    ".kyumi-card-close:hover { background: rgba(255,255,255,0.08); color: #fff; }",
    ".kyumi-card-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; color: #9ea5af; margin: 0 0 3px; }",
    ".kyumi-card-block { margin: 0 0 10px; padding-right: 18px; white-space: pre-wrap; overflow-wrap: anywhere; }",
    ".kyumi-card-original { color: #b9bec7; }",
    ".kyumi-card-translated { color: #f2f3f5; font-weight: 600; }",
    ".kyumi-card-actions { display: flex; gap: 6px; }",
    ".kyumi-card-btn { appearance: none; border: 0; cursor: pointer; border-radius: 999px; padding: 5px 12px; font: inherit; font-size: 12px; line-height: 1.35; }",
    ".kyumi-card-copy { background: #ff8c1a; color: #1b1e23; font-weight: 700; }",
    ".kyumi-card-copy:hover { background: #ffa23d; }",
    ".kyumi-card-done { background: rgba(155, 226, 155, 0.18); color: #9be29b; }"
  ].join("\n");

  function createWidget(opts) {
    opts = opts || {};
    var ui = {
      original: opts.labelOriginal || "Original",
      translation: opts.labelTranslation || "Translation",
      copy: opts.labelCopy || "Copy",
      copied: opts.labelCopied || "Copied"
    };
    var host = document.createElement("div");
    host.id = "kyumi-bar-host";
    host.style.cssText = "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;";

    var shadow = host.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = STYLES;
    shadow.appendChild(style);

    var bar = document.createElement("div");
    bar.className = "kyumi-bar";
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");

    bar.innerHTML =
      '<span class="kyumi-icon" aria-hidden="true">' + ICON_SVG + '</span>' +
      '<span class="kyumi-text"><span class="kyumi-msg"></span><span class="kyumi-sub" style="display:none"></span></span>' +
      '<span class="kyumi-actions"></span>';
    shadow.appendChild(bar);

    var bubble = document.createElement("div");
    bubble.className = "kyumi-bubble";
    bubble.setAttribute("role", "status");
    bubble.setAttribute("aria-live", "polite");
    bubble.innerHTML = '<button type="button" class="kyumi-bubble-close" aria-label="×">×</button><span class="kyumi-bubble-text"></span>';
    shadow.appendChild(bubble);
    var tip = document.createElement("div");
    tip.className = "kyumi-tip";
    tip.setAttribute("role", "tooltip");
    shadow.appendChild(tip);

    var card = document.createElement("div");
    card.className = "kyumi-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "original");
    card.innerHTML =
      '<button type="button" class="kyumi-card-close" aria-label="×">×</button>' +
      '<div class="kyumi-card-label kyumi-card-label-original"></div>' +
      '<p class="kyumi-card-block kyumi-card-original"></p>' +
      '<div class="kyumi-card-label kyumi-card-label-translated"></div>' +
      '<p class="kyumi-card-block kyumi-card-translated"></p>' +
      '<div class="kyumi-card-actions"><button type="button" class="kyumi-card-btn kyumi-card-copy"></button></div>';
    shadow.appendChild(card);

    var bubbleText = bubble.querySelector(".kyumi-bubble-text");
    bubble.querySelector(".kyumi-bubble-close").addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      hideBubble();
    });

    var msgEl = bar.querySelector(".kyumi-msg");
    var subEl = bar.querySelector(".kyumi-sub");
    var actionsEl = bar.querySelector(".kyumi-actions");

    function ensureMounted() {
      if (host.parentNode) return;
      (document.body || document.documentElement).appendChild(host);
    }

    function clearActions() {
      actionsEl.innerHTML = "";
    }

    function btn(label, cls, onClick, title) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.textContent = label;
      if (title) b.title = title;
      b.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        onClick(ev);
      });
      return b;
    }

    function select(options, current, onChange, title) {
      var sel = document.createElement("select");
      sel.className = "kyumi-lang";
      if (title) sel.title = title;
      options.forEach(function (o) {
        var opt = document.createElement("option");
        opt.value = o.code;
        opt.textContent = o.name || o.code;
        sel.appendChild(opt);
      });
      sel.value = current || "";
      sel.addEventListener("change", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        onChange(sel.value);
      });
      return sel;
    }

    function setVisible(v) {
      if (v) {
        ensureMounted();
        bar.classList.add("kyumi-visible");
      } else {
        bar.classList.remove("kyumi-visible");
      }
    }

    function setMessage(msg, sub, isError) {
      msgEl.textContent = msg || "";
      subEl.textContent = sub || "";
      subEl.style.display = sub ? "" : "none";
      bar.classList.toggle("kyumi-error", !!isError);
      ensureMounted();
    }

    function setActions(buttons) {
      clearActions();
      buttons.forEach(function (b) { actionsEl.appendChild(b); });
    }

    function updateSelect(sel, options, current) {
      if (!sel) return;
      sel.innerHTML = "";
      options.forEach(function (o) {
        var opt = document.createElement("option");
        opt.value = o.code;
        opt.textContent = o.name || o.code;
        sel.appendChild(opt);
      });
      sel.value = current || "";
    }

    function hide() {
      setVisible(false);
    }

    function showBubble(text, pos, loading, isError) {
      ensureMounted();
      bubbleText.textContent = text || "";
      bubble.classList.remove("kyumi-bubble-error", "kyumi-bubble-loading");
      if (loading) bubble.classList.add("kyumi-bubble-loading");
      if (isError) bubble.classList.add("kyumi-bubble-error");
      // Place near the selection; fall back to the top-right corner.
      var x = pos && typeof pos.x === "number" ? pos.x : 16;
      var y = pos && typeof pos.y === "number" ? pos.y : 16;
      bubble.style.left = x + "px";
      bubble.style.top = y + "px";
      bubble.classList.add("kyumi-bubble-visible");
    }

    function hideBubble() {
      bubble.classList.remove("kyumi-bubble-visible");
    }

    // Hover tooltip: original text anchored above the hovered element.
    function showTip(text, anchor) {
      if (!text) { hideTip(); return; }
      ensureMounted();
      tip.textContent = text;
      var x = 12, y = 12;
      if (anchor) {
        try {
          var r = anchor.getBoundingClientRect();
          // Above the element; clamp into the viewport.
          x = Math.max(8, Math.min(r.left, (window.innerWidth || 800) - 420));
          y = Math.max(8, r.top - 36);
        } catch (e) { /* ignore */ }
      }
      tip.style.left = Math.round(x) + "px";
      tip.style.top = Math.round(y) + "px";
      tip.classList.add("kyumi-tip-visible");
    }

    function hideTip() {
      tip.classList.remove("kyumi-tip-visible");
    }

    // Dictionary card: original + translation + copy button. The card is
    // opened by clicking a translated paragraph (or the tooltip).
    var cardOriginal = card.querySelector(".kyumi-card-original");
    var cardTranslated = card.querySelector(".kyumi-card-translated");
    var cardCopy = card.querySelector(".kyumi-card-copy");
    var cardState = { original: "", translation: "" };

    card.querySelector(".kyumi-card-close").addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      hideCard();
    });
    cardCopy.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      copyCard();
    });

    function copyCard() {
      var text = cardState.translation || cardState.original || "";
      if (!text) return;
      var done = function () {
        cardCopy.textContent = ui.copied;
        cardCopy.classList.add("kyumi-card-done");
        setTimeout(function () {
          cardCopy.textContent = ui.copy;
          cardCopy.classList.remove("kyumi-card-done");
        }, 1400);
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
          return;
        }
      } catch (e) { /* fall through */ }
      fallbackCopy(text, done);
    }

    function fallbackCopy(text, done) {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        done();
      } catch (e) { /* ignore */ }
    }

    function showCard(info) {
      if (!info) return;
      ensureMounted();
      cardState.original = info.original || "";
      cardState.translation = info.translation || "";
      card.querySelector(".kyumi-card-label-original").textContent = ui.original;
      card.querySelector(".kyumi-card-label-translated").textContent = ui.translation;
      cardOriginal.textContent = cardState.original;
      cardTranslated.textContent = cardState.translation;
      cardCopy.textContent = ui.copy;
      cardCopy.classList.remove("kyumi-card-done");
      cardCopy.style.display = info.canCopy === false ? "none" : "";
      // Anchor near the element that was clicked (left-top, clamped).
      var x = 16, y = 16;
      if (info.anchor && info.anchor.getBoundingClientRect) {
        try {
          var r = info.anchor.getBoundingClientRect();
          x = Math.max(8, Math.min(r.left, (window.innerWidth || 800) - 380));
          y = Math.max(8, Math.min(r.bottom + 8, (window.innerHeight || 600) - 200));
        } catch (e) { /* ignore */ }
      }
      card.style.left = Math.round(x) + "px";
      card.style.top = Math.round(y) + "px";
      card.classList.add("kyumi-card-visible");
    }

    function hideCard() {
      card.classList.remove("kyumi-card-visible");
    }

    // Clicking anywhere outside the bubble closes it.
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("pointerdown", function (ev) {
        if (!bubble.classList.contains("kyumi-bubble-visible")) return;
        if (host.contains(ev.target)) return; // inside our shadow host
        hideBubble();
      }, true);
      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape") { hideBubble(); hideCard(); hideTip(); }
      }, true);
      // Clicking outside the card closes it (clicks on a translated paragraph
      // are handled by the tooltip module before this listener sees them).
      document.addEventListener("pointerdown", function (ev) {
        if (!card.classList.contains("kyumi-card-visible")) return;
        if (host.contains(ev.target)) return;
        hideCard();
      }, true);
    }

    function destroy() {
      if (host.parentNode) host.parentNode.removeChild(host);
    }

    return {
      el: bar,
      host: host,
      shadow: shadow,
      ensureMounted: ensureMounted,
      setVisible: setVisible,
      setMessage: setMessage,
      setActions: setActions,
      clearActions: clearActions,
      btn: btn,
      select: select,
      updateSelect: updateSelect,
      hide: hide,
      showBubble: showBubble,
      hideBubble: hideBubble,
      showTip: showTip,
      hideTip: hideTip,
      showCard: showCard,
      hideCard: hideCard,
      destroy: destroy
    };
  }

  self.KyumiWidget = { create: createWidget };
})();
