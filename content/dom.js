// KYUMI Page Translator — page DOM walking, node collection and chunking.
// Pure page-side code; no chrome APIs here.

var KyumiDom = (function () {
  "use strict";

  // Inline code is translation noise and must never be touched; block code
  // (pre, code blocks) is handled separately by isInsidePre().
  var SKIP_TAGS = {
    SCRIPT: true, STYLE: true, NOSCRIPT: true, KBD: true, SAMP: true, VAR: true,
    TEXTAREA: true, INPUT: true, SELECT: true, OPTION: true,
    IMG: true, SVG: true, CANVAS: true, VIDEO: true, AUDIO: true, IFRAME: true,
    OBJECT: true, EMBED: true, MAP: true, MATH: true, RUBY: true
  };

  // Code blocks (<pre>, <pre><code>, fenced on GitHub, tables/divs with
  // `code`/`highlight` classes) are never translated: they are code to copy,
  // not prose. Inline <code> is skipped too.
  var BLOCK_CODE_TAGS = { KBD: true, SAMP: true, VAR: true };

  var MAX_CHUNK = 3000;
  var MIN_TEXT_LEN = 1;
  var MAX_NODES = 8000;

  // GitHub renders fenced code as <pre class="highlight"><code>...</code></pre>;
  // some wikis/Docs use nested <div class="highlight"><pre><span>...</span></pre>;
  // some sites use <table class="code">, <div class="code-block">, <div class="sourceCode">
  // or <pre class="..."> (a pre tag without a class list still counts).
  function isInsidePre(el) {
    var p = el;
    for (var i = 0; i < 6 && p; i++) {
      if (p.tagName === "PRE") return true;
      if (p.classList) {
        if (p.classList.contains("highlight") || p.classList.contains("code") ||
            p.classList.contains("code-block") || p.classList.contains("sourceCode")) return true;
      }
      p = p.parentElement;
    }
    return false;
  }

  function isSkippedElement(el) {
    if (!el || el.nodeType !== 1) return false;
    // Anything inside a code container (pre, .highlight, .code, .sourceCode)
    // is skipped as a whole — this catches classes that live on an ancestor
    // rather than on the immediate parent of a text node.
    if (isInsidePre(el)) return true;
    if (SKIP_TAGS[el.tagName]) return true;
    if (el.isContentEditable) return true;
    if (el.classList) {
      if (el.classList.contains("kyumi-no-translate")) return true;
      if (el.classList.contains("notranslate")) return true;
    }
    var attr = el.getAttribute("translate");
    if (attr !== null && attr.toLowerCase() === "no") return true;
    // Standalone inline <code> (identifiers, function names) is never translated.
    if (el.tagName === "CODE") return true;
    if (BLOCK_CODE_TAGS[el.tagName]) return true;
    return false;
  }

  function isVisible(el) {
    // Fast path: offsetParent is non-null for normal laid-out elements.
    if (!el) return false;
    if (el.offsetParent !== null) return true;
    // `offsetParent === null` happens for display:none AND for position:fixed
    // (a fixed box has no offset parent). Only the latter should be translated,
    // so do the (more expensive) layout check here — this path is rare.
    var p = el;
    for (var i = 0; i < 3 && p; i++) {
      if (p.hidden) return false;
      p = p.parentElement;
    }
    var rects = el.getClientRects ? el.getClientRects() : null;
    return !!(rects && rects.length);
  }

  function textNodesIn(root, maxNodes) {
    var out = [];
    var limit = (typeof maxNodes === "number" && maxNodes > 0) ? maxNodes : MAX_NODES;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (isSkippedElement(parent)) return NodeFilter.FILTER_REJECT;
        var value = node.nodeValue || "";
        if (value.trim().length < MIN_TEXT_LEN) return NodeFilter.FILTER_REJECT;
        if (!isVisible(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode()) && out.length < limit) out.push(n);
    return out;
  }

  function collectFrom(root, maxNodes) {
    return textNodesIn(root || document.documentElement, maxNodes);
  }

  // Attributes whose values are user-visible text (tooltips, icon buttons,
  // placeholders, screen-reader labels). Translated only when the
  // translateAttributes setting is on.
  var TRANSLATE_ATTRS = ["title", "alt", "placeholder", "aria-label"];

  // A fake text node standing for an element attribute: it exposes the same
  // surface the chunking/apply code needs (nodeValue, _kyumiTranslated,
  // tagName for debugging) so attributes travel through the regular pipeline.
  function attrNode(el, attr) {
    return {
      kind: "attr",
      el: el,
      attr: attr,
      tagName: el.tagName || "",
      get nodeValue() { return el.getAttribute(attr) || ""; },
      set nodeValue(v) { el.setAttribute(attr, v === null || v === undefined ? "" : String(v)); }
    };
  }

  // Walk start..limit elements with attributes; used by collectFrom when
  // attributes are enabled (takes an optional `skip` set of elements already
  // handled, so a node added to an existing subtree is not re-queued). Roots may be a document or a freshly added
  // element (dynamic content).
  function attributeNodesIn(root, maxNodes, limit) {
    var out = [];
    var cap = (typeof maxNodes === "number" && maxNodes > 0) ? maxNodes : MAX_NODES;
    var scope = root || document.documentElement;
    var all = [];
    if (scope.nodeType === 1) all.push(scope);
    if (scope.querySelectorAll) {
      var found = scope.querySelectorAll(TRANSLATE_ATTRS.map(function (a) { return "[" + a + "]"; }).join(","));
      for (var i = 0; i < found.length; i++) all.push(found[i]);
    }
    for (var j = 0; j < all.length && (limit === undefined || out.length + limit < cap); j++) {
      var el = all[j];
      if (!el || el.nodeType !== 1) continue;
      // INPUT/IMG/SVG/TEXTAREA are in SKIP_TAGS (their *text* must not be
      // translated), but their own attributes (placeholder, alt, title) are
      // exactly what the user reads. Only skip elements inside code blocks
      // or explicitly marked no-translate.
      if (isInsidePre(el)) continue;
      if (el.isContentEditable) continue;
      if (el.classList && (el.classList.contains("kyumi-no-translate") || el.classList.contains("notranslate"))) continue;
      if (el.getAttribute && el.getAttribute("translate") !== null && el.getAttribute("translate").toLowerCase() === "no") continue;
      if (!isVisible(el)) continue;
      for (var a = 0; a < TRANSLATE_ATTRS.length; a++) {
        var attr = TRANSLATE_ATTRS[a];
        var val = el.getAttribute(attr);
        if (val === null) continue;
        if (val.trim().length < MIN_TEXT_LEN) continue;
        out.push(attrNode(el, attr));
      }
    }
    return out;
  }

  // collectFrom(root, maxNodes, opts) — opts.attributes adds attribute nodes.
  function collectAll(root, maxNodes, opts) {
    var out = textNodesIn(root || document.documentElement, maxNodes);
    if (opts && opts.attributes) {
      out = out.concat(attributeNodesIn(root, maxNodes, out.length));
      if (out.length > maxNodes) out.length = maxNodes;
    }
    return out;
  }

  // Split a long text into <= MAX_CHUNK pieces, preferring sentence/word
  // boundaries so the translated fragments can be glued back together.
  function splitOversized(text, limit) {
    var parts = [];
    var rest = text;
    while (rest.length > limit) {
      var cut = -1;
      // Prefer a sentence end in the second half of the allowed window.
      var slice = rest.slice(0, limit);
      var m = slice.match(/[.!?…][)"'»]?\s+/g);
      if (m && m.length) {
        var last = slice.lastIndexOf(m[m.length - 1]);
        cut = last + m[m.length - 1].length;
      }
      if (cut <= 0) {
        // Word boundary
        var sp = slice.lastIndexOf(" ");
        if (sp > limit * 0.5) cut = sp + 1;
      }
      if (cut <= 0) cut = limit;
      parts.push({ text: rest.slice(0, cut), glue: "" });
      rest = rest.slice(cut);
    }
    if (rest.length) parts.push({ text: rest, glue: "" });
    // Mark pieces after the first with " " glue, unless the previous part
    // already ends with whitespace (keeps original spacing when joining).
    for (var i = 1; i < parts.length; i++) {
      var prev = parts[i - 1].text;
      parts[i].glue = /\s$/.test(prev) ? "" : " ";
    }
    return parts;
  }

  // Build chunks from nodes while keeping node boundaries so the translated
  // text can be mapped back node-by-node. A node longer than MAX_CHUNK is
  // split into `parts`; chunkPayload() returns those parts as separate q
  // entries so no single query can blow past the URL budget.
  function buildChunks(nodes, maxChunk) {
    var chunks = [];
    var current = { nodes: [], length: 0 };
    var sep = "\n";
    var limit = (typeof maxChunk === "number" && maxChunk > 0) ? maxChunk : MAX_CHUNK;

    function flush() {
      if (current.nodes.length) {
        chunks.push(current);
        current = { nodes: [], length: 0 };
      }
    }

    nodes.forEach(function (node) {
      var text = node.nodeValue || "";
      if (text.length > limit) {
        flush();
        var parts = splitOversized(text, limit).map(function (p) { return p.text; });
        chunks.push({ nodes: [node], length: text.length, parts: parts });
        return;
      }
      if (current.length && current.length + text.length + sep.length > limit) {
        flush();
      }
      current.nodes.push(node);
      current.length += text.length + (current.nodes.length > 1 ? sep.length : 0);
    });
    flush();
    return chunks;
  }

  // Payload entry for a chunk: a regular chunk is one q string (nodes joined
  // with "\n"); an oversized chunk is its list of part strings, sent as
  // several q entries and mapped back by the caller.
  function chunkPayload(chunk) {
    if (chunk.parts) return { parts: chunk.parts.slice() };
    return { text: chunk.nodes.map(function (n) { return n.nodeValue || ""; }).join("\n") };
  }

  function chunkText(chunk) {
    return chunk.nodes.map(function (n) { return n.nodeValue || ""; }).join("\n");
  }

  return {
    MAX_CHUNK: MAX_CHUNK,
    MAX_NODES: MAX_NODES,
    collectFrom: collectFrom,
    collectAll: collectAll,
    attributeNodesIn: attributeNodesIn,
    attrNode: attrNode,
    TRANSLATE_ATTRS: TRANSLATE_ATTRS,
    buildChunks: buildChunks,
    chunkPayload: chunkPayload,
    chunkText: chunkText,
    isSkippedElement: isSkippedElement
  };
})();
