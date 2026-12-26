// KYUMI Page Translator — the page translation pass and dynamic content.
//
// Owns the two-wave translation flow (visible nodes first, the rest right
// after), chunk -> request mapping and applying translations back to the DOM,
// plus the MutationObserver that keeps translating dynamic content.
// The session state lives in content/session.js; the UI (bar messages) comes
// in through deps so this module stays DOM/translation only.

var KyumiPass = (function () {
  "use strict";

  var D = self.KyumiDom;

  // deps: {
  //   session (KyumiSession instance),
  //   settings(),          // current settings object
  //   sendRuntime(msg),    // chrome.runtime.sendMessage wrapper -> Promise
  //   reportState(state),  // tabState to the background
  //   nodeLimit(), chunkLimit(),
  //   effectiveSource(), targetLang(),
  //   t(key, subs),
  //   onShowTranslating(), onShowTranslated(from),
  //   onShowError(err), onShowPartialError(err), onUnsupported(),
  //   onRestored()
  // }
  function create(deps) {
    var session = deps.session;
    var state = session.state;

    var observer = null;
    var observedRoot = null;
    var pendingObserver = false;

    // ----- translation pass --------------------------------------------------

    function restoreOriginal() {
      session.bumpPass();
      state.records.forEach(function (rec) {
        rec.node.nodeValue = rec.original;
        session.forget(rec.node);
      });
      // Safety net for records that were dropped from state.records (e.g. by
      // a failed second wave): restore every node we ever touched.
      state.records = [];
      state.active = false;
      state.busy = false;
      stopObserver();
      pendingObserver = false;
      deps.reportState("idle");
      deps.onRestored();
    }

    function startTranslation(opts) {
      if (state.busy) return;
      opts = opts || {};
      var from = opts.from || deps.effectiveSource();
      var to = opts.to || deps.targetLang();
      var myPass = session.bumpPass();
      state.busy = true;
      state.from = from;
      state.to = to;
      state.progress = { done: 0, total: 0 };

      deps.onShowTranslating();
      deps.reportState("translating");

      // If a previous translation is on the page, restore first so we always
      // translate from the original text. Restored nodes were in the
      // persistent sets from the previous pass; drop them so the new pass
      // re-translates them (they are the same nodes, still in the DOM).
      if (state.records.length) {
        state.records.forEach(function (rec) {
          rec.node.nodeValue = rec.original;
          session.forget(rec.node);
        });
        state.records = [];
      }

      var settings = deps.settings();
      var nodes = D.collectAll(document.body || document.documentElement, deps.nodeLimit(), { attributes: settings.translateAttributes === true });
      // Put nodes on screen first so the visible text gets translated before
      // the rest of a long page.
      nodes = prioritizeVisible(nodes);
      var chunks = D.buildChunks(nodes, deps.chunkLimit());
      if (!chunks.length) {
        state.busy = false;
        state.active = false;
        deps.reportState("idle");
        deps.onUnsupported();
        return;
      }

      // Split into the part that is on screen now (translated first) and the
      // rest of the page (translated right after, in the background). On big
      // pages this makes the visible text appear several times faster.
      var split = Math.max(1, Math.round(chunks.length * 0.35));
      var firstChunks = chunks.slice(0, split);
      var restChunks = chunks.slice(split);
      state.progress.total = chunks.length;

      translateChunks(firstChunks, from, to).then(function (first) {
        if (session.isStale(myPass)) return; // restored / restarted meanwhile
        if (!first.ok) {
          state.busy = false;
          state.active = false;
          deps.reportState("idle");
          deps.onShowError(first.error);
          return;
        }
        var newRecords = applyChunkTranslations(firstChunks, first.translations, first.fallbackNodes, first.fallbackTranslations);
        state.progress.done = firstChunks.length;
        finishPass(newRecords, from, to);

        if (!restChunks.length) { state.progress = null; return; }
        return translateChunks(restChunks, from, to).then(function (rest) {
          if (session.isStale(myPass)) return; // page was restored while rest was in flight
          if (!rest.ok) {
            // The first wave is already translated and visible; tell the user
            // the tail could not be translated instead of failing silently.
            deps.onShowPartialError(rest.error);
            return;
          }
          var more = applyChunkTranslations(restChunks, rest.translations, rest.fallbackNodes, rest.fallbackTranslations);
          if (more.length) {
            session.recordAll(more);
            state.records = state.records.concat(more);
          }
          state.progress = null;
        });
      }).catch(function (err) {
        // Never leave state.busy stuck on an unexpected exception.
        if (session.isStale(myPass)) return;
        state.busy = false;
        state.progress = null;
        deps.reportState(state.active ? "translated" : "idle");
        deps.onShowError(err || { code: "api" });
      });
    }

    // Put the nodes that are on screen first. Layout is read once per parent
    // element (many text nodes share a parent in lists/paragraphs), instead of
    // calling getBoundingClientRect() for every single text node.
    function prioritizeVisible(nodes) {
      var vh = window.innerHeight || 800;
      var rectCache = new Map(); // parentElement -> { top, bottom }
      var visible = [];
      var rest = [];
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        var el = node.parentElement;
        if (!el) { rest.push(node); continue; }
        var r = rectCache.get(el);
        if (r === undefined) {
          var b = el.getBoundingClientRect();
          r = { top: b.top, bottom: b.bottom };
          rectCache.set(el, r);
        }
        if (r.bottom >= 0 && r.top <= vh) visible.push(node);
        else rest.push(node);
      }
      // Keep document order among visible nodes for predictable mapping.
      return visible.concat(rest);
    }

    // Translate a set of chunks. Multi-node chunks whose line count did not
    // line up get translated node-by-node as one combined request.
    function translateChunks(chunks, from, to) {
      // Flatten chunks into q strings: regular chunk -> one joined string,
      // oversized chunk -> one q per part. Keep a map back to chunk+part.
      var payload = [];
      var sources = []; // parallel to payload: { chunkIndex, partIndex (-1 = regular) }
      chunks.forEach(function (c, cIdx) {
        var p = D.chunkPayload(c);
        if (p.parts) {
          p.parts.forEach(function (part, i) {
            payload.push(part);
            sources.push({ chunkIndex: cIdx, partIndex: i });
          });
        } else {
          payload.push(p.text);
          sources.push({ chunkIndex: cIdx, partIndex: -1 });
        }
      });

      return deps.sendRuntime({
        __kyumi: true,
        type: "translate",
        chunks: payload,
        from: from,
        to: to
      }).then(function (resp) {
        if (!resp || resp.__kyumiError) {
          return { ok: false, error: resp || { code: "network" } };
        }
        var translations = resp.translations || [];
        // Map per-q answers back onto chunks: regular chunks get a single
        // string; oversized chunks collect their part translations.
        var chunkTranslations = new Array(chunks.length);
        var chunkParts = new Array(chunks.length);
        sources.forEach(function (src, qIdx) {
          var t = translations[qIdx];
          if (t === undefined || t === null) return;
          if (src.partIndex >= 0) {
            if (!chunkParts[src.chunkIndex]) chunkParts[src.chunkIndex] = new Array(chunks[src.chunkIndex].parts.length);
            chunkParts[src.chunkIndex][src.partIndex] = String(t);
          } else {
            chunkTranslations[src.chunkIndex] = String(t);
          }
        });
        chunks.forEach(function (chunk, i) {
          if (chunk.parts) {
            var arr = chunkParts[i] || [];
            // Join translated parts with a space (splitOversized kept word
            // boundaries); skip empty/missing parts.
            chunkTranslations[i] = arr.filter(function (x) { return x !== undefined && x !== ""; }).join(" ");
          }
        });
        var fallbackNodes = [];
        chunks.forEach(function (chunk, idx) {
          var translated = chunkTranslations[idx];
          if (translated === undefined || translated === null) return;
          if (chunk.nodes.length <= 1) return;
          var parts = String(translated).split("\n");
          if (parts.length !== chunk.nodes.length) {
            chunk.nodes.forEach(function (node) {
              fallbackNodes.push({ node: node, original: node.nodeValue });
            });
          }
        });
        if (!fallbackNodes.length) {
          return { ok: true, translations: chunkTranslations, fallbackNodes: [] };
        }
        return deps.sendRuntime({
          __kyumi: true,
          type: "translate",
          chunks: fallbackNodes.map(function (f) { return f.original; }),
          from: from,
          to: to
        }).then(function (resp2) {
          return {
            ok: true,
            translations: chunkTranslations,
            fallbackNodes: fallbackNodes,
            fallbackTranslations: (resp2 && !resp2.__kyumiError && resp2.translations) || null
          };
        });
      });
    }

    function applyChunkTranslations(chunks, translations, fallbackNodes, fallbackTranslations) {
      var records = [];
      chunks.forEach(function (chunk, idx) {
        var translated = translations[idx];
        if (translated === undefined || translated === null) return;
        if (chunk.nodes.length === 1) {
          var node = chunk.nodes[0];
          var original = node.nodeValue;
          var text = preserveWhitespace(original, String(translated).trim());
          if (text === original) return;
          records.push({ node: node, original: original, translated: text });
          node.nodeValue = text;
          return;
        }
        var parts = String(translated).split("\n");
        if (parts.length !== chunk.nodes.length) return;
        chunk.nodes.forEach(function (node, i) {
          var original2 = node.nodeValue;
          var text2 = preserveWhitespace(original2, parts[i].trim());
          if (text2 === original2) return;
          records.push({ node: node, original: original2, translated: text2 });
          node.nodeValue = text2;
        });
      });
      if (fallbackNodes && fallbackTranslations) {
        fallbackNodes.forEach(function (f, i) {
          var text3 = preserveWhitespace(f.original, String(fallbackTranslations[i] || "").trim());
          if (!text3 || text3 === f.original) return;
          f.node._kyumiTranslated = true;
          records.push({ node: f.node, original: f.original, translated: text3 });
          f.node.nodeValue = text3;
        });
      }
      return records;
    }

    function preserveWhitespace(original, text) {
      if (!original || !text) return text;
      var lead = (original.match(/^\s*/) || [""])[0];
      var trail = (original.match(/\s*$/) || [""])[0];
      return lead + text.replace(/^\s+|\s+$/g, "") + trail;
    }

    function finishPass(records, from, to) {
      session.recordAll(records);
      state.records = records;
      state.active = records.length > 0;
      state.busy = false;
      deps.reportState(state.active ? "translated" : "idle");
      if (!state.active) {
        deps.onUnsupported();
        return;
      }
      deps.onShowTranslated(from);
      startObserver();
    }

    // ----- dynamic content ---------------------------------------------------

    function startObserver() {
      stopObserver();
      observedRoot = document.body || document.documentElement;
      observer = new MutationObserver(function (mutations) {
        handlePendingMutations(mutations);
      });
      observer.observe(observedRoot, { childList: true, subtree: true, characterData: true });
    }

    function stopObserver() {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
    }

    function translateNewContent(roots) {
      if (!state.records.length || !roots || !roots.length) return;
      var seen = new WeakSet();
      var nodes = [];
      roots.forEach(function (root) {
        if (!root || !root.isConnected || seen.has(root) || root.nodeType !== 1) return;
        seen.add(root);
        var settings = deps.settings();
        D.collectAll(root, deps.nodeLimit(), { attributes: settings.translateAttributes === true }).forEach(function (node) {
          if (!session.isKnownNode(node) && !session.isOwnNode(node)) nodes.push(node);
        });
      });
      if (!nodes.length) return;
      var myPass = session.currentPass();
      var chunks = D.buildChunks(nodes, deps.chunkLimit());
      if (!chunks.length) return;
      var payload = chunks.map(function (c) { return D.chunkText(c); });
      var from = state.from;
      var to = state.to;

      state.busy = true;
      deps.sendRuntime({
        __kyumi: true,
        type: "translate",
        chunks: payload,
        from: from,
        to: to
      }).then(function (resp) {
        if (session.isStale(myPass)) { // restored while this was in flight
          state.busy = false;
          return;
        }
        state.busy = false;
        if (resp && !resp.__kyumiError && resp.translations) {
          var records = applyChunkTranslations(chunks, resp.translations, null, null);
          session.recordAll(records);
          if (records.length) state.records = state.records.concat(records);
        }
        // Mutations that arrived while we were busy: run them next.
        if (pendingObserver) {
          pendingObserver = false;
          var pending = observer ? observer.takeRecords() : [];
          if (pending.length) handlePendingMutations(pending);
        }
      }).catch(function () {
        if (!session.isStale(myPass)) state.busy = false;
      });
    }

    function handlePendingMutations(mutations) {
      if (state.busy) {
        pendingObserver = true;
        return;
      }
      var roots = [];
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === "characterData") {
          if (session.isOwnNode(m.target) || !m.target.parentElement) continue;
          roots.push(m.target.parentElement);
        } else if (m.type === "childList" && m.addedNodes && m.addedNodes.length) {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var added = m.addedNodes[j];
            if (added.nodeType === 1) roots.push(added);
            else if (added.nodeType === 3 && added.parentElement) roots.push(added.parentElement);
          }
        }
      }
      if (roots.length) translateNewContent(roots);
    }

    return {
      startTranslation: startTranslation,
      restoreOriginal: restoreOriginal,
      stopObserver: stopObserver
    };
  }

  return { create: create };
})();

if (typeof self !== "undefined") self.KyumiPass = KyumiPass;
