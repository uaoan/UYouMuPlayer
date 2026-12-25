/* UYouMu UI V3 — new overlay, menu, dropdown, dialog system + resilient poster loading.
 * Loaded after pages.js/layout-editor.js so it replaces global component constructors. */
(function () {
  "use strict";

  function closeSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  }

  function nextZ(root) {
    var maxZ = 200;
    Array.from(root.children).forEach(function (n) {
      var z = Number(n.style.zIndex || 0);
      if (z > maxZ) maxZ = z;
    });
    return maxZ + 2;
  }

  function openYmv3(opts) {
    opts = opts || {};
    var root = document.getElementById("overlay-root") || document.body;
    var isMob = !isDesktop();
    var modeClass = "mode-center";
    if (opts.wide) modeClass = "mode-wide";
    else if (opts.center) modeClass = "mode-center";
    else if (isMob) modeClass = "mode-sheet";
    else {
      var mw = Number(opts.menuWidth || 0);
      modeClass = (mw > 0 && mw < 330) ? "mode-compact" : "mode-center";
    }
    if (opts.compact) modeClass = "mode-compact";
    var fsNow = !!(document.body && document.body.classList.contains("fullscreen-player"));
    if (!opts.allowCenterModal && (opts.forceRight || opts.right || fsNow)) modeClass = "mode-right";

    var mask = el('<div class="ymv3-backdrop"></div>');
    var panel = el('<div class="ymv3-panel ' + modeClass + '" role="dialog" aria-modal="true">' +
      (modeClass === "mode-sheet" ? '<div class="ymv3-grip" aria-label="下拉关闭"><i></i></div>' : "") +
      (opts.title || opts.hidClose ? '<div class="ymv3-head"><span class="ymv3-title">' + esc(opts.title || "") + '</span><button type="button" class="ymv3-x" data-v3-close aria-label="关闭">' + closeSvg() + '</button></div>' : "") +
      '<div class="ymv3-body"></div></div>');

    var z = nextZ(root);
    mask.style.zIndex = String(z);
    panel.style.zIndex = String(z + 1);
    root.appendChild(mask);
    root.appendChild(panel);

    var body = panel.querySelector(".ymv3-body");
    if (typeof opts.body === "string") body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);

        // Pin "完成筛选" action bar to bottom of dialog so it is always fully visible (supports async-filled bodies).
    var footPin = null, pinObs = null;
    function pinDoneNow() {
      if (!panel.isConnected) { if (pinObs) { try { pinObs.disconnect(); } catch (_) {} } return true; }
      var doneBtn = null;
      Array.from(body.querySelectorAll("button")).forEach(function (b) { if (!doneBtn && !b.closest(".ymv3-foot-pin") && /完成筛选/.test(b.textContent || "")) doneBtn = b; });
      if (doneBtn) {
        if (!footPin) { footPin = el('<div class="ymv3-foot-pin"></div>'); panel.appendChild(footPin); }
        footPin.appendChild(doneBtn);
        if (pinObs) { try { pinObs.disconnect(); } catch (_) {} pinObs = null; }
        return true;
      }
      return false;
    }
    if (!pinDoneNow() && window.MutationObserver) {
      pinObs = new MutationObserver(function () { pinDoneNow(); });
      pinObs.observe(body, { childList: true, subtree: true });
      setTimeout(function () { if (pinObs) { try { pinObs.disconnect(); } catch (_) {} pinObs = null; } }, 6000);
    }

    window.__ymv3Active = window.__ymv3Active || new Set();
    window.__ymv3Active.add(panel);
    var closed = false;
    function close() {
      try { window.__ymv3Active.delete(panel); } catch (_) {}
      if (closed) return;
      closed = true;
      Overlays = Overlays.filter(function (f) { return f !== close; });
      window.removeEventListener("resize", onResize);
      mask.classList.remove("ymv3-open");
      panel.classList.remove("ymv3-open");
      setTimeout(function () { if (mask.parentNode) mask.remove(); if (panel.parentNode) panel.remove(); }, 210);
      if (typeof opts.onClose === "function") { try { opts.onClose(); } catch (_) {} }
    }
    close.onBack = opts.onBack;
    Overlays.push(close);

    function onResize() {
      if (!closed) { mask.style.zIndex = String(nextZ(root) - 2); panel.style.zIndex = mask.style.zIndex + 1; }
    }
    window.addEventListener("resize", onResize);

    mask.addEventListener("click", function () { close(); });
    var xb = panel.querySelector("[data-v3-close]");
    if (xb) xb.onclick = function (e) { e.stopPropagation(); close(); };

    // Bottom-sheet drag-to-dismiss on grip
    var grip = panel.querySelector(".ymv3-grip");
    if (grip) {
      var drag = null;
      grip.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) return;
        drag = { id: e.pointerId, y: e.clientY, dy: 0, t: performance.now() };
        try { grip.setPointerCapture(e.pointerId); } catch (_) {}
      });
      grip.addEventListener("pointermove", function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        drag.dy = Math.max(0, e.clientY - drag.y);
        panel.style.transition = "none";
        panel.style.transform = "translateY(" + drag.dy + "px)";
        mask.style.opacity = String(Math.max(0.2, 1 - drag.dy / 320));
      });
      function endDrag(e, cancel) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag; drag = null;
        panel.style.transition = "";
        mask.style.opacity = "";
        if (!cancel && (d.dy > 110 || (d.dy > 38 && d.dy / Math.max(1, performance.now() - d.t) > 0.65))) close();
        else panel.style.transform = "";
      }
      grip.addEventListener("pointerup", function (e) { endDrag(e, false); });
      grip.addEventListener("pointercancel", function (e) { endDrag(e, true); });
      grip.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); close(); } });
    }

    requestAnimationFrame(function () {
      if (closed) return;
      mask.classList.add("ymv3-open");
      panel.classList.add("ymv3-open");
    });
    window.closeAllYmv3ForRoute = function () {
      try {
        var arr = Array.from(window.__ymv3Active || []);
        arr.forEach(function (p) {
          if (!p || !p.isConnected) { try { window.__ymv3Active.delete(p); } catch (_) {} }
        });
        // Use Overlays close callbacks to preserve onClose semantics (skip back-preview/route-internal sheets not present)
        var fns = (typeof Overlays !== "undefined" && Array.isArray(Overlays)) ? Overlays.slice() : [];
        fns.forEach(function (fn) { try { if (typeof fn === "function") fn(); } catch (_) {} });
      } catch (_) {}
    };
    return { close: close, body: body, root: panel };
  }

  // Replace global legacy sheet/confirm/input/choose implementations.
  sheet = openYmv3;
  window.sheet = openYmv3;

  confirmDlg = function (opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var body = el('<div><div class="ymv3-confirm-text">' + (opts.html || esc(opts.body || "")) + '</div><div class="ymv3-actions">' +
        '<button type="button" class="ymv3-btn ghost" data-a="cancel">' + esc(opts.cancelText || "取消") + '</button>' +
        '<button type="button" class="ymv3-btn ' + (opts.danger ? "danger" : "solid") + '" data-a="ok">' + esc(opts.okText || "确定") + '</button></div></div>');
      var settled = false, rawClose;
      function done(v) {
        if (settled) return;
        settled = true;
        rawClose();
        resolve(v);
      }
      var sh = openYmv3({ title: opts.title || "提示", body: body, compact: true, center: true, allowCenterModal: true, onClose: function () { done(false); } });
      rawClose = sh.close;
      body.querySelector('[data-a="cancel"]').onclick = function () { done(false); };
      body.querySelector('[data-a="ok"]').onclick = function () { done(true); };
    });
  };
  window.confirmDlg = confirmDlg;

  inputDlg = function (opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var body = el('<div><input class="ymv3-input" type="text" value="' + esc(opts.value || "") + '" placeholder="' + esc(opts.placeholder || "") + '" autocomplete="off">' +
        '<div class="ymv3-actions"><button type="button" class="ymv3-btn ghost" data-a="cancel">取消</button><button type="button" class="ymv3-btn solid" data-a="ok">确定</button></div></div>');
      var settled = false, rawClose = null;
      function done(v) {
        if (settled) return;
        settled = true;
        if (rawClose) rawClose();
        resolve(v);
      }
      var sh = openYmv3({ title: opts.title || "输入", body: body, compact: true, center: true, allowCenterModal: true, onClose: function () { done(null); } });
      rawClose = sh.close;
      var input = body.querySelector("input");
      body.querySelector('[data-a="cancel"]').onclick = function () { done(null); };
      body.querySelector('[data-a="ok"]').onclick = function () { done(input.value); };
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); done(input.value); } });
      setTimeout(function () { try { input.focus(); } catch (_) {} }, 120);
    });
  };
  window.inputDlg = inputDlg;

  chooseSheet = function (title, options, current, onPick) {
    var box = el('<div class="ymv3-choice-list"></div>');
    (options || []).forEach(function (o) {
      var chosen = String(o.v) === String(current);
      var row = el('<button type="button" class="choice-option set-item clickable' + (chosen ? " chosen" : "") + '">' +
        '<span style="flex:1 1 auto;min-width:0"><span class="set-label" style="display:block">' + esc(o.label) + '</span>' +
        (o.sub ? '<span class="set-sub" style="display:block">' + esc(o.sub) + '</span>' : "") + '</span>' +
        (chosen ? '<span class="ymv3-check">' + icon("check", "set-icon") + '</span>' : "") + '</button>');
      row.onclick = function () { sh.close(); if (typeof onPick === "function") onPick(o.v); };
      box.appendChild(row);
    });
    var sh = openYmv3({ title: title, body: box, center: true });
    return sh;
  };
  window.chooseSheet = chooseSheet;

  // Resilient poster loading: attach original URL & retry on hang, add direct no-referrer candidate.
  var origCoverImg = window.coverImg;
  coverImg = function (url, ref, title) {
    var html = origCoverImg(url, ref, title);
    var tmp = document.createElement("div");
    tmp.innerHTML = html;
    var img = tmp.querySelector("img");
    if (img) {
      img.setAttribute("referrerpolicy", "no-referrer");
      var norm = normalizeImage(url, ref);
      if (norm) img.setAttribute("data-orig", norm);
    }
    return tmp.innerHTML;
  };
  window.coverImg = coverImg;

  imageFailed = function (img) {
    var retry = img.getAttribute("data-retry"), queue = [];
    if (retry) {
      try { queue = JSON.parse(retry); if (!Array.isArray(queue)) queue = [retry]; } catch (_) { queue = [retry]; }
    }
    var next = queue.shift();
    if (next) {
      img.setAttribute("data-retry", JSON.stringify(queue));
      img.style.display = "";
      img.src = next;
      return;
    }
    var orig = img.getAttribute("data-orig");
    if (orig && !img.__triedDirect) {
      img.__triedDirect = "1";
      img.style.display = "";
      img.referrerPolicy = "no-referrer";
      img.src = orig;
      return;
    }
    img.removeAttribute("data-retry");
    img.style.display = "none";
    var placeholder = img.parentElement && img.parentElement.querySelector(".no-cover");
    if (placeholder) placeholder.hidden = false;
  };
  window.imageFailed = imageFailed;

  // Watch for newly inserted cover images to enforce no-referrer and detect hung image requests.
  function watchImages(scope) {
    if (!scope || !scope.querySelectorAll) return;
    Array.from(scope.querySelectorAll("img[data-retry], .card-cover img, .hero-art img, .v3-hero-pic img")).forEach(function (im) {
      if (im.__ymTimed) return;
      im.__ymTimed = true;
      im.referrerPolicy = "no-referrer";
      var src0 = im.currentSrc || im.src;
      setTimeout(function () {
        if (im.isConnected && im.src && !im.complete) {
          try { imageFailed(im); } catch (_) {}
        }
      }, 11000);
    });
  }
  if (window.MutationObserver) {
    var mo = new MutationObserver(function (records) {
      records.forEach(function (r) {
        Array.from(r.addedNodes || []).forEach(function (n) {
          if (n.nodeType !== 1) return;
          if (n.tagName === "IMG" && n.hasAttribute("data-retry")) watchImages(n.parentNode || document);
          else watchImages(n);
        });
      });
    });
    if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    else document.addEventListener("DOMContentLoaded", function () { mo.observe(document.body, { childList: true, subtree: true }); });
  }
})();
