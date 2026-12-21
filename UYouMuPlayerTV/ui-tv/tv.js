/* =====================================================================
 * 优幕 TV · 遥控器焦点导航引擎 / TV 顶栏 / 菜单键面板 / 播放器方向键
 * ---------------------------------------------------------------------
 * 设计目标：
 *  1. 任意可点击组件（按钮 / 卡片 / 弹窗按钮 / 开关 / 输入框 / 列表行）
 *     都能被遥控器方向键选中，并显示光标 + 发光边框 + 放大特效；
 *  2. 焦点移走时平滑缩小复位；
 *  3. 弹窗（更新 / 公告 / 确认框）与底部面板自动接管焦点，可完整遥控操作；
 *  4. 菜单键打开 TV 快捷菜单；播放器内 左右快进快退、上下调节音量。
 * ===================================================================== */
(function () {
  'use strict';

  var TV = window.TV = {
    started: false, booted: false,
    focus: null, overlay: null, quickMenu: null, returnFocus: null, lastPageFocus: null,
    editing: null, keyMode: 'nav', lastPage: null, userNav: false, fullH: 0, imeOpen: false,
    ring: null, cursor: null, clickFx: null
  };

  var TV_NAV = [
    { id: 'home', label: '首页', icon: 'home' },
    { id: 'category', label: '分类', icon: 'grid' },
    { id: 'live', label: '直播', icon: 'monitor' },
    { id: 'history', label: '历史', icon: 'history' },
    { id: 'favorites', label: '收藏', icon: 'heart' },
    { id: 'settings', label: '设置', icon: 'settings' }
  ];

  function $(id) { return document.getElementById(id); }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function raf(fn) { return (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(fn); }

  /* ---------------- native bridge ---------------- */
  function bridge() { try { return window.nativeBridge ? nativeBridge() : null; } catch (_) { return null; } }
  function callNative(method, params) {
    try { return window.call ? call(method, params || {}) : Promise.reject(new Error('no bridge')); } catch (e) { return Promise.reject(e); }
  }
  function applyKeyMode() {
    var mode = TV.editing ? 'text' : (isPlayerMode() ? 'player' : 'nav');
    if (TV.keyMode === mode) return;
    TV.keyMode = mode;
    document.body.dataset.tvKeyMode = mode;
    var b = bridge();
    try { if (b && typeof b.setKeyMode === 'function') b.setKeyMode(mode); } catch (_) { }
  }
  function isPlayerMode() {
    return !!(window.Router && Router.current && Router.current.page === 'player' && window.Player && Player.active);
  }

  /* ---------------- focus ring / cursor elements ---------------- */
  function ensureChrome() {
    if (TV.ring) return;
    var ring = document.createElement('div');
    ring.id = 'tv-focus-ring'; ring.setAttribute('aria-hidden', 'true');
    ring.innerHTML = '<i class="tv-ring-sheen"></i><i class="tv-ring-dot"></i>';
    var cursor = document.createElement('div');
    cursor.id = 'tv-cursor'; cursor.setAttribute('aria-hidden', 'true');
    cursor.innerHTML = '<svg viewBox="0 0 32 32"><path class="tv-cursor-body" d="M7 3.6 25.4 13c1.4.7 1.3 2.7-.2 3.3l-7.2 2.8-2.9 7.2c-.6 1.5-2.7 1.5-3.3 0L3.6 9.5C3 8 4.4 6.4 5.8 7z"/><circle class="tv-cursor-glint" cx="10.4" cy="10.2" r="2.3"/></svg>';
    var fx = document.createElement('div');
    fx.id = 'tv-click-fx'; fx.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ring);
    document.body.appendChild(cursor);
    document.body.appendChild(fx);
    TV.ring = ring; TV.cursor = cursor; TV.clickFx = fx;
  }
  function hideRing() {
    if (TV.ring) TV.ring.style.opacity = '0';
    if (TV.cursor) TV.cursor.style.opacity = '0';
  }

  function ringTargetRect(el) {
    var target = el;
    if (el.classList && el.classList.contains('card')) {
      var cover = el.querySelector('.card-cover') || el.querySelector('.card-cover-wrap');
      if (cover) target = cover;
    }
    var r = target.getBoundingClientRect();
    var s = parseFloat(el.style.getPropertyValue('--tv-scale')) || 1;
    var w = target.offsetWidth || (r.width / s);
    var h = target.offsetHeight || (r.height / s);
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    return { left: cx - w * s / 2, top: cy - h * s / 2, width: w * s, height: h * s, el: target, scale: s };
  }

  function syncRing(instant) {
    var ring = TV.ring, cursor = TV.cursor, el = TV.focus;
    if (!ring) return;
    if (!el || !el.isConnected) { hideRing(); return; }
    var rect = ringTargetRect(el);
    // 圆角策略：一律沿用目标元素“自身计算圆角”。
    //  - 卡片（<div class="card"> 或 <button class="card live-card/category-card">）：取 .card-cover 的真实圆角，与首页完全一致；
    //  - 胶囊/圆形按钮：计算值是 99rem / 50% 的大半径，交给浏览器按环的尺寸自动夹取（自然就是胶囊或正圆）；
    //  - 仅当元素没有任何圆角声明时才兜底：按钮类给胶囊，其余给小圆角。
    //  （旧逻辑把所有 <button> 硬编码成 999px，导致分类/直播页的 <button class="card"> 被打成椭圆，不贴合卡片。）
    var isCard = !!(el.classList && el.classList.contains('card'));
    var rad = 12;
    try {
      var cs = getComputedStyle(rect.el);
      var br = parseFloat(cs.borderTopLeftRadius) || 0;
      if (isCard) rad = clamp(br || 18, 10, 9999);
      else if (br > 0.5) rad = clamp(br, 6, 9999);
      else if (el.matches('button, a, .tv-nav-item, .tv-quick-item, .chip, .tab, .discover-main-tab, .discover-subtab, .scope-tab, .ep-btn, .icon-btn, .p-text-btn, .custom-range, .sc-track')) rad = 99999;
    } catch (_) { }
    if (!isCard && (el.classList.contains('source-tile') || el.classList.contains('appearance-choice') || el.classList.contains('set-item'))) rad = Math.max(rad, 22);
    var pad = isCard ? 5 : 4;
    if (instant) ring.classList.add('no-anim');
    ring.style.left = (rect.left - pad) + 'px';
    ring.style.top = (rect.top - pad) + 'px';
    ring.style.width = (rect.width + pad * 2) + 'px';
    ring.style.height = (rect.height + pad * 2) + 'px';
    ring.style.borderRadius = (rad + pad) + 'px';
    ring.style.opacity = '1';
    if (cursor) {
      cursor.style.left = (rect.left - 22) + 'px';
      cursor.style.top = (rect.top - 22) + 'px';
      cursor.style.opacity = el.closest('.tv-quick-mask') ? '0' : '1';
    }
    if (instant) raf(function () { ring.classList.remove('no-anim'); });
  }
  TV.syncRing = syncRing;

  function pulseCursor() {
    if (!TV.cursor) return;
    TV.cursor.classList.remove('pulse');
    void TV.cursor.offsetWidth;
    TV.cursor.classList.add('pulse');
    if (TV.clickFx) {
      TV.clickFx.classList.remove('go');
      void TV.clickFx.offsetWidth;
      TV.clickFx.style.left = TV.cursor.style.left || '0px';
      TV.clickFx.style.top = TV.cursor.style.top || '0px';
      TV.clickFx.classList.add('go');
    }
  }

  /* ---------------- focusability ---------------- */
  function scaleFor(el) {
    if (el.classList && el.classList.contains('card')) return 1.115;
    if (el.classList && el.classList.contains('row')) return 1.035;
    if (el.classList && el.classList.contains('tv-nav-item')) return 1.06;
    if (el.classList && el.classList.contains('custom-range')) return 1.03;
    if (el.classList && el.classList.contains('sc-track')) return 1.035;
    if (el.id === 'bar') return 1;
    if (el.classList && (el.classList.contains('tv-quick-item') || el.classList.contains('ep-btn'))) return 1.07;
    if (el.classList && (el.classList.contains('btn') || el.classList.contains('icon-btn') || el.classList.contains('chip') ||
      el.classList.contains('tab') || el.classList.contains('discover-main-tab') || el.classList.contains('discover-subtab') ||
      el.classList.contains('scope-tab') || el.classList.contains('appearance-choice') || el.classList.contains('source-tile') || el.tagName === 'BUTTON')) return 1.06;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el.classList && el.classList.contains('set-item'))) return 1.025;
    return 1.045;
  }

  // 判断元素是否位于“可滚动且自身可见”的祖先容器里（这样屏幕外的卡片 / 标签也能被导航到并自动滚动出来）
  function reachableViaScroll(el) {
    var p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      var cs;
      try { cs = getComputedStyle(p); } catch (_) { break; }
      var oy = cs.overflowY, ox = cs.overflowX;
      if (oy === 'auto' || oy === 'scroll' || ox === 'auto' || ox === 'scroll') {
        var sr = p.getBoundingClientRect();
        if (sr.width < 2 || sr.height < 2) { p = p.parentElement; continue; }
        // 滚动容器自身必须与视口有交集：排除被 translate 移出屏幕的非激活分页 / 抽屉
        return sr.right > 1 && sr.left < window.innerWidth - 1 && sr.bottom > 1 && sr.top < window.innerHeight - 1;
      }
      p = p.parentElement;
    }
    return false;
  }

  function isFocusable(el) {
    if (!el || !el.isConnected) return false;
    var tag = el.tagName;
    var native = tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'A' && el.hasAttribute('href'));
    var clickable = typeof el.onclick === 'function' || el.hasAttribute('onclick') || el.classList.contains('card') ||
      el.classList.contains('tv-nav-item') || el.classList.contains('tv-quick-item') ||
      el.classList.contains('custom-range') ||
      el.getAttribute('role') === 'button' || el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'switch';
    if (!native && !clickable) return false;
    if (tag === 'INPUT' && el.type === 'hidden') return false;
    if (el.disabled) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    if (el.classList.contains('sheet-grip') || el.id === 'back-to-top' || el.id === 'tv-clock') return false;
    if (el.closest('[hidden]')) return false;
    if (el.closest('[inert]')) return false;
    if (el.closest('.sheet-mask')) return false;
    var cs;
    try { cs = getComputedStyle(el); } catch (_) { return false; }
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (parseFloat(cs.opacity) < 0.05) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    var inView = r.bottom > 1 && r.top < window.innerHeight - 1 && r.right > 1 && r.left < window.innerWidth - 1;
    if (!inView && !reachableViaScroll(el)) return false;
    return true;
  }

  function collect(scope) {
    if (!scope) return [];
    var out = [];
    var all = scope.querySelectorAll('button, a, input, textarea, select, [role="button"], [role="tab"], [role="switch"], [tabindex], [onclick], .card, .tv-nav-item, .tv-quick-item, .custom-select, .custom-range');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (out.indexOf(el) >= 0) continue;
      if (el.classList.contains('sheet-mask')) continue;
      if (el.closest('#tv-focus-ring, #tv-cursor, #tv-click-fx')) continue;
      if (!isFocusable(el)) continue;
      out.push(el);
    }
    // 任何挂了 onclick（属性或 el.onclick = fn）的元素都纳入焦点候选：
    // 例如设置页 .set-item.clickable、开关 .switch、自定义列表行、直播源行等 div 组件。
    var every = scope.querySelectorAll('*');
    for (var j = 0; j < every.length; j++) {
      var n = every[j];
      if (typeof n.onclick !== 'function') continue;
      if (out.indexOf(n) >= 0) continue;
      if (n.closest('#tv-focus-ring, #tv-cursor, #tv-click-fx')) continue;
      if (!isFocusable(n)) continue;
      out.push(n);
    }
    // 去掉被“整体可点击组件”包裹的内部子项，避免焦点钻进卡片 / 按钮 / 设置行内部
    var composites = '.card, .btn, .icon-btn, .tab, .chip, .ep-btn, .tv-nav-item, .tv-quick-item, .source-tile, .choice-option, .appearance-choice, .set-item.clickable, .discover-main-tab, .discover-subtab, .row-choice';
    out = out.filter(function (node) {
      var p = node.parentElement;
      while (p && p !== scope) {
        if (out.indexOf(p) >= 0 && p.matches && p.matches(composites)) return false;
        p = p.parentElement;
      }
      return true;
    });
    if (isFocusable(scope) && out.indexOf(scope) < 0) out.unshift(scope);
    return out;
  }

  /* ---------------- overlay discovery ---------------- */
  function findOverlay() {
    if (TV.quickMenu && TV.quickMenu.isConnected) return TV.quickMenu;
    var root = $('overlay-root');
    if (!root) return null;
    var best = null, bestZ = -1e9;
    for (var i = 0; i < root.children.length; i++) {
      var n = root.children[i];
      if (!n.isConnected || n.classList.contains('sheet-mask')) continue;
      var cs;
      try { cs = getComputedStyle(n); } catch (_) { continue; }
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      var r = n.getBoundingClientRect();
      if (r.width < 2 && r.height < 2) continue;
      if (n.classList.contains('sheet') && !n.classList.contains('open') && parseFloat(cs.opacity) < 0.05) continue;
      var z = parseFloat(cs.zIndex); if (!isFinite(z)) z = 0;
      if (z >= bestZ) { best = n; bestZ = z; }
    }
    return best;
  }

  function currentTargets() {
    if (TV.overlay) return { overlay: true, list: collect(TV.overlay), root: TV.overlay };
    var list = [];
    var top = $('tv-topbar'), page = $('page');
    if (top) list = list.concat(collect(top));
    if (page) list = list.concat(collect(page));
    return { overlay: false, list: list, root: page };
  }

  function pickOverlayInitial(ov, list) {
    if (!list || !list.length) return null;
    if (ov === TV.quickMenu) {
      var q = list.filter(function (n) { return n.classList.contains('tv-quick-item'); });
      return q[0] || list[0];
    }
    if (ov.classList.contains('sheet')) {
      var bodyFirst = list.filter(function (n) { return n.closest('.sheet-body'); })[0];
      return bodyFirst || list[0];
    }
    var textInput = list.filter(function (n) { return (n.tagName === 'INPUT' && n.type !== 'range' && n.type !== 'checkbox' && n.type !== 'radio') || n.tagName === 'TEXTAREA'; })[0];
    if (textInput) return textInput;
    var primary = list.filter(function (n) { return n.closest('.remote-actions, .dialog-actions') && n.classList.contains('btn-primary'); })[0];
    if (primary) return primary;
    var action = list.filter(function (n) { return n.closest('.remote-actions, .dialog-actions'); })[0];
    if (action) return action;
    return list[0];
  }

  function pickInitialForPage(list) {
    if (!list || !list.length) return null;
    var pageName = Router.current ? Router.current.page : '';
    var content = list.filter(function (n) { return !n.closest('#tv-topbar'); });
    if (!content.length) return qs('#tv-topbar .tv-nav-item.active') || list[0];
    if (pageName === 'detail') {
      var acts = content.filter(function (n) { return n.closest('.detail-actions, .detail-hero'); });
      var primary = acts.filter(function (n) { return n.classList.contains('btn-primary'); })[0];
      if (primary) return primary;
      if (acts[0]) return acts[0];
    }
    if (pageName === 'search') {
      var kbd = content.filter(function (n) { return n.classList && n.classList.contains('tv-kbd-key'); })[0];
      if (kbd) return kbd;
      var q = content.filter(function (n) { return (n.tagName === 'INPUT' && n.type !== 'range' && n.type !== 'checkbox' && n.type !== 'radio') || n.tagName === 'TEXTAREA'; })[0];
      if (q) return q;
    }
    if (['home', 'category', 'live', 'search', 'history', 'favorites', 'downloads', 'sources'].indexOf(pageName) >= 0) {
      var cards = content.filter(function (n) { return n.classList.contains('card') || n.classList.contains('row'); });
      if (cards.length) return cards[0];
    }
    if (pageName === 'live') {
      var liveCard = content.filter(function (n) { return n.classList.contains('live-card'); })[0];
      if (liveCard) return liveCard;
    }
    // 空态页（视频源管理 / 下载管理等）：优先进页面的主操作按钮，而不是左上角返回键
    var emptyPrimary = content.filter(function (n) {
      return n.classList.contains('btn-primary') && !n.closest('.topbar, .icon-btn, .remote-close');
    })[0];
    if (emptyPrimary) return emptyPrimary;
    // 关于 / 播放设置等“设置类子页”：落到第一个正文条目，而不是左上角返回键
    if (content.length && content[0].classList && content[0].classList.contains('icon-btn') && content[0].id === 'back') {
      var firstItem = content.filter(function (n) {
        return !n.classList.contains('icon-btn') && (n.classList.contains('set-item') || n.classList.contains('btn') || typeof n.onclick === 'function' || n.tagName === 'A' || n.tagName === 'INPUT');
      })[0];
      if (firstItem) return firstItem;
    }
    return content[0];
  }

  /* ---------------- focus set / clear ---------------- */
  function clearFocusClass(el) {
    if (!el) return;
    el.classList.remove('tv-focus', 'tv-pressed');
    el.style.removeProperty('--tv-scale');
  }

  function setFocus(el, opts) {
    opts = opts || {};
    if (!el || !el.isConnected) return;
    if (TV.focus === el) { syncRing(); return; }
    if (TV.focus) clearFocusClass(TV.focus);
    TV.focus = el;
    el.style.setProperty('--tv-scale', String(scaleFor(el)));
    el.classList.add('tv-focus');
    if (!TV.overlay && !el.closest('#tv-topbar')) TV.lastPageFocus = el;
    if (!opts.noScroll) scrollToFocus(el, opts.instant);
    syncRing(!!opts.instant);
  }

  function scrollToFocus(el, instant) {
    var behavior = instant ? 'auto' : 'smooth';
    // 搜索页：每个搜索范围是独立的纵向滚动面板（.search-result-pane），外层 .search-pager 只是用 translateX 切页、并不滚动。
    // 之前会误命中 .search-pager 的横向滚动分支并提前 return，导致“焦点到了第二行、列表却停在顶部”。这里优先按面板滚动。
    var pane = el.closest && el.closest('.search-result-pane');
    if (pane && pane.scrollHeight > pane.clientHeight + 2) {
      var pr = pane.getBoundingClientRect(), er = el.getBoundingClientRect();
      var topPad = 14, bottomPad = 26;
      var desired = pane.scrollTop;
      if (er.top < pr.top + topPad) desired -= (pr.top + topPad - er.top);
      else if (er.bottom > pr.bottom - bottomPad) desired += (er.bottom - (pr.bottom - bottomPad));
      desired = Math.max(0, Math.min(pane.scrollHeight - pane.clientHeight, desired));
      if (Math.abs(desired - pane.scrollTop) > 1) {
        try { pane.scrollTo({ top: desired, behavior: behavior }); } catch (_) { pane.scrollTop = desired; }
      }
      return;
    }
    var hbar = el.closest('.tabs, .chips, .tv-nav, .discover-subtabs, .discover-main-tabs, .search-scope-tabs, .library-merged-tabs, .library-date-tabs, .range-tabs, .source-view-tabs, .discover-tabs, .catalog-nav, .category-filter, .category-filter-controls, .source-pager, .library-pager, .scope-menu-list, .live-source-bar');
    if (hbar && hbar.scrollWidth > hbar.clientWidth + 4) {
      var br = hbar.getBoundingClientRect(), er2 = el.getBoundingClientRect();
      var left = hbar.scrollLeft + (er2.left + er2.width / 2) - (br.left + br.width / 2);
      try { hbar.scrollTo({ left: Math.max(0, left), behavior: behavior }); } catch (_) { hbar.scrollLeft = Math.max(0, left); }
      return;
    }
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: behavior }); } catch (_) { try { el.scrollIntoView(); } catch (__) { } }
  }

  /* ---------------- spatial navigation ---------------- */
  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2, w: r.width, h: r.height };
  }

  function findNext(cur, list, dir) {
    var cr = rectOf(cur);
    var best = null, bestScore = Infinity;
    var vertical = dir === 'up' || dir === 'down';
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c === cur) continue;
      if (cur.contains(c) || c.contains(cur)) {
        // 父子嵌套时：仅当子在移动方向上才视为候选（例如列表行内的删除按钮）
      }
      var r = rectOf(c);
      var score = Infinity;
      if (dir === 'right') {
        if (r.cx <= cr.cx + 6) continue;
        var gap = Math.max(0, r.l - cr.r);
        var ov = Math.max(0, Math.min(r.b, cr.b) - Math.max(r.t, cr.t));
        var sameRow = ov >= Math.min(r.h, cr.h) * 0.32;
        score = gap + Math.abs(r.cy - cr.cy) * (sameRow ? 0.7 : 2.6) + (sameRow ? 0 : 420);
      } else if (dir === 'left') {
        if (r.cx >= cr.cx - 6) continue;
        var gapL = Math.max(0, cr.l - r.r);
        var ovL = Math.max(0, Math.min(r.b, cr.b) - Math.max(r.t, cr.t));
        var sameRowL = ovL >= Math.min(r.h, cr.h) * 0.32;
        score = gapL + Math.abs(r.cy - cr.cy) * (sameRowL ? 0.7 : 2.6) + (sameRowL ? 0 : 420);
      } else if (dir === 'down') {
        if (r.cy <= cr.cy + 6) continue;
        var gapD = Math.max(0, r.t - cr.b);
        var ovH = Math.max(0, Math.min(r.r, cr.r) - Math.max(r.l, cr.l));
        var aligned = ovH >= Math.min(r.w, cr.w) * 0.3;
        score = gapD + Math.abs(r.cx - cr.cx) * (aligned ? 0.16 : 1.5) + Math.abs(r.l - cr.l) * (aligned ? 0.28 : 0) + (aligned ? 0 : 70);
      } else {
        if (r.cy >= cr.cy - 6) continue;
        var gapU = Math.max(0, cr.t - r.b);
        var ovU = Math.max(0, Math.min(r.r, cr.r) - Math.max(r.l, cr.l));
        var alignedU = ovU >= Math.min(r.w, cr.w) * 0.3;
        score = gapU + Math.abs(r.cx - cr.cx) * (alignedU ? 0.16 : 1.5) + Math.abs(r.l - cr.l) * (alignedU ? 0.28 : 0) + (alignedU ? 0 : 70);
      }
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  function moveFocus(dir) {
    var targets = currentTargets();
    var list = targets.list;
    if (!list.length) return false;
    var cur = TV.focus && list.indexOf(TV.focus) >= 0 ? TV.focus : null;
    if (!cur) {
      var first = targets.overlay ? pickOverlayInitial(targets.overlay, list) : pickInitialForPage(list);
      if (first) setFocus(first);
      return !!first;
    }
    // 滑块（原生 range 或自定义 .custom-range 外壳）：仅 ←/→ 调节数值；↑/↓ 照常移动焦点去选其他组件
    TV.userNav = true;
    var rangeInput = (cur.tagName === 'INPUT' && cur.type === 'range') ? cur : (cur.classList && cur.classList.contains('custom-range') ? cur.querySelector('input[type="range"]') : null);
    if (rangeInput && !rangeInput.disabled && (dir === 'left' || dir === 'right')) {
      var before = rangeInput.value;
      if (dir === 'right') { if (rangeInput.stepUp) rangeInput.stepUp(); else rangeInput.value = Number(rangeInput.value) + Number(rangeInput.step || 1); }
      else { if (rangeInput.stepDown) rangeInput.stepDown(); else rangeInput.value = Number(rangeInput.value) - Number(rangeInput.step || 1); }
      if (rangeInput.value !== before) {
        try { rangeInput.dispatchEvent(new Event('input', { bubbles: true })); rangeInput.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) { }
        syncRing();
      }
      return true;
    }
    if (rangeInput && !rangeInput.disabled) {
      // 让原生 input 失焦，避免 WebView 把 ↑/↓ 当成原生 range 的数值增减
      try { rangeInput.blur(); } catch (_) { }
    }
    var inTopbar = !!cur.closest('#tv-topbar');
    if (!targets.overlay && inTopbar) {
      TV.userNav = true;
      if (dir === 'left' || dir === 'right') {
        var navs = list.filter(function (n) { return n.closest('#tv-topbar') && n.classList.contains('tv-nav-item'); });
        var idx = navs.indexOf(cur);
        if (idx >= 0) {
          var nxt = navs[idx + (dir === 'right' ? 1 : -1)];
          if (nxt) { setFocus(nxt); return true; }
        }
        return false;
      }
      if (dir === 'up') return false;
      if (dir === 'down') {
        var last = TV.lastPageFocus;
        if (last && last.isConnected && list.indexOf(last) >= 0) { setFocus(last); return true; }
        var pf = pickInitialForPage(list);
        if (pf) { setFocus(pf); return true; }
        return false;
      }
    }
    var next = findNext(cur, list, dir);
    if (!next) {
      if (!targets.overlay && dir === 'up') {
        var activeNav = qs('#tv-topbar .tv-nav-item.active') || qs('#tv-topbar .tv-nav-item');
        if (activeNav && list.indexOf(activeNav) >= 0) { setFocus(activeNav); return true; }
      }
      return false;
    }
    if (!targets.overlay && next.closest('#tv-topbar')) {
      var an = qs('#tv-topbar .tv-nav-item.active') || next;
      if (an && list.indexOf(an) >= 0) next = an;
    }
    setFocus(next);
    return true;
  }

  /* ---------------- activate (OK) ---------------- */
  function startTextEdit(el) {
    TV.fullH = Math.max(TV.fullH || 0, window.innerHeight);
    TV.imeOpen = false;
    TV.editing = el;
    TV.keyMode = '';
    applyKeyMode();
    if (el.closest('.sheet, .dialog, .remote-mask, .tv-quick-mask')) TV.overlay = findOverlay();
    try { el.focus(); } catch (_) { }
    try { if (el.setSelectionRange && el.value != null) { var n = el.value.length; el.setSelectionRange(n, n); } } catch (_) { }
    // 原生弹出软键盘时 WebView 可能把 DOM 焦点抢回旧节点；在键盘弹出前后补几次 focus 把焦点钉在输入框上
    [120, 320, 640].forEach(function (t) {
      setTimeout(function () {
        if (TV.editing === el && document.activeElement !== el) { try { el.focus(); } catch (_) { } }
      }, t);
    });
    callNative('device.showIme', {}).catch(function () { });
  }
  function endTextEdit() {
    TV.imeOpen = false;
    if (TV.editing) {
      try { TV.editing.blur(); } catch (_) { }
      TV.editing = null;
    }
    var ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && ae !== document.body) { try { ae.blur(); } catch (_) { } }
    callNative('device.hideIme', {}).catch(function () { });
    TV.keyMode = '';
    applyKeyMode();
    scheduleReconcile(40);
  }

  function activate(el) {
    if (!el || !el.isConnected) return;
    TV.userNav = true;
    pulseCursor();
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      if (el.getAttribute && el.getAttribute('data-tv-assist') === '1') {
        el.classList.add('tv-pressed');
        setTimeout(function () { el.classList.remove('tv-pressed'); }, 240);
        try {
          if (typeof el.click === 'function') el.click();
          else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        } catch (e) { console.warn('TV search box click failed', e); }
        setTimeout(function () { scheduleReconcile(0); }, 70);
        return;
      }
      if (el.tagName === 'INPUT' && (el.type === 'range' || el.type === 'checkbox' || el.type === 'radio')) { /* 交给 click */ }
      else { startTextEdit(el); return; }
    }
    el.classList.add('tv-pressed');
    setTimeout(function () { el.classList.remove('tv-pressed'); }, 240);
    try {
      if (typeof el.click === 'function') el.click();
      else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    } catch (e) { console.warn('TV click failed', e); }
    setTimeout(function () { scheduleReconcile(0); }, 70);
    setTimeout(function () { scheduleReconcile(0); }, 360);
  }

  /* ---------------- reconcile loop ---------------- */
  var reconcileTimer = 0;
  function scheduleReconcile(delay) {
    clearTimeout(reconcileTimer);
    reconcileTimer = setTimeout(function () {
      reconcileTimer = 0;
      try { reconcile(); } catch (e) { console.warn('TV reconcile failed', e); }
    }, delay == null ? 110 : delay);
  }

  function reconcile() {
    if (!TV.booted) return;
    var ov = findOverlay();
    if (ov !== TV.overlay) {
      if (ov) {
        TV.returnFocus = TV.focus && !(TV.overlay && TV.overlay.contains(TV.focus)) ? TV.focus : TV.returnFocus;
        TV.overlay = ov;
        if (TV.focus) { clearFocusClass(TV.focus); TV.focus = null; }
        TV.lastPageFocus = TV.lastPageFocus || TV.returnFocus;
      } else {
        var prevReturn = TV.returnFocus;
        TV.overlay = null;
        if (TV.focus) { clearFocusClass(TV.focus); TV.focus = null; }
        applyKeyMode();
        if (isPlayerMode()) { playerReconcile(); return; }
        var t = currentTargets();
        var back = prevReturn && t.list.indexOf(prevReturn) >= 0 ? prevReturn : null;
        var target = back || pickInitialForPage(t.list);
        if (target) setFocus(target, { instant: true }); else hideRing();
        TV.returnFocus = null;
        return;
      }
    }
    if (ov) {
      applyKeyMode();
      var list = collect(ov);
      if (!TV.focus || list.indexOf(TV.focus) < 0) {
        var initial = pickOverlayInitial(ov, list);
        if (initial) setFocus(initial, { instant: true }); else hideRing();
      } else {
        syncRing();
      }
      return;
    }
    if (isPlayerMode()) {
      // 播放器：面板（ui-on）显示时用同一套光标/焦点环在控件间选择；面板隐藏时清掉焦点，交给左右键直接调进度
      applyKeyMode();
      playerReconcile();
      return;
    }
    applyKeyMode();
    var targets = currentTargets();
    if (!targets.list.length) {
      if (TV.focus) { clearFocusClass(TV.focus); TV.focus = null; }
      hideRing();
      return;
    }
    if (!TV.focus || targets.list.indexOf(TV.focus) < 0) {
      TV.userNav = false;
      var first = pickInitialForPage(targets.list);
      if (first) setFocus(first, { instant: true }); else hideRing();
    } else {
      // 页面内容异步加载完成：用户尚未手动移动焦点、且当前焦点还停留在页头标签上时，自动落到首批内容卡片
      if (!TV.userNav && TV.focus.matches && TV.focus.matches('.discover-main-tab, .discover-subtab')) {
        var pref = pickInitialForPage(targets.list);
        if (pref && pref !== TV.focus && (pref.classList.contains('card') || pref.classList.contains('row'))) {
          setFocus(pref, { instant: true });
          TV.userNav = false;
          return;
        }
      }
      // 详情页数据异步加载完成后：焦点还停在标题上时，自动落到主操作按钮（播放 / 续播）
      if (!TV.userNav && TV.focus.matches && TV.focus.matches('.detail-title')) {
        var dacts = targets.list.filter(function (n) { return n.closest && n.closest('.detail-actions'); });
        var dprimary = dacts.filter(function (n) { return n.classList.contains('btn-primary'); })[0] || dacts[0];
        if (dprimary && dprimary !== TV.focus) { setFocus(dprimary, { instant: true }); TV.userNav = false; return; }
      }
      syncRing();
    }
  }

  /* ---------------- TV quick menu (菜单键) ---------------- */
  function closeQuickMenu(silent) {
    var m = TV.quickMenu;
    if (!m) return;
    TV.quickMenu = null;
    m.classList.add('closing');
    setTimeout(function () { try { m.remove(); } catch (_) { } }, 260);
    if (!silent) scheduleReconcile(240);
  }
  function toggleQuickMenu() {
    if (TV.quickMenu) { closeQuickMenu(); return; }
    openQuickMenu();
  }
  function quickGo(fn) {
    return function () {
      closeQuickMenu(true);
      setTimeout(function () {
        try { fn(); } catch (e) { console.warn('TV menu action failed', e); }
        scheduleReconcile(200);
        scheduleReconcile(600);
      }, 40);
    };
  }
  function openQuickMenu() {
    if (TV.quickMenu) return;
    var curPage = Router.current ? Router.current.page : 'home';
    var items = [
      { icon: 'home', label: '首页', run: function () { if (curPage !== 'home') switchMainTab('home'); } },
      { icon: 'grid', label: '分类', run: function () { if (curPage !== 'category') switchMainTab('category'); } },
      { icon: 'monitor', label: '直播', run: function () { if (curPage !== 'live') switchMainTab('live'); } },
      { icon: 'search', label: '搜索', run: function () { if (curPage !== 'search') Router.push('search'); } },
      { icon: 'history', label: '播放历史', run: function () { if (curPage !== 'history') switchMainTab('history'); } },
      { icon: 'heart', label: '我的收藏', run: function () { if (curPage !== 'favorites') switchMainTab('favorites'); } },
      { icon: 'grid', label: '视频源管理', run: function () { if (curPage !== 'sources') Router.push('sources'); } },
      { icon: 'refresh', label: '刷新当前页', run: function () { if (curPage !== 'player' && Router.current) Router.render(Router.current, false); } },
      { icon: 'settings', label: '设置', run: function () { if (curPage !== 'settings') switchMainTab('settings'); } },
      { icon: 'info', label: '关于与更新', run: function () { if (curPage !== 'about') Router.push('about'); } }
    ];
    var mask = document.createElement('div');
    mask.className = 'tv-quick-mask';
    mask.innerHTML = '<div class="tv-quick-panel" role="dialog" aria-label="快捷菜单">' +
      '<div class="tv-quick-head">' +
      '<div class="tv-brand"><span class="tv-brand-logo"><img src="youmu.svg" alt=""></span><span class="tv-brand-name">优幕</span><em class="tv-brand-tag">TV</em></div>' +
      '<span class="tv-quick-title">快捷菜单</span>' +
      '<button type="button" class="icon-btn tv-quick-close" aria-label="关闭菜单">' + icon('close') + '</button>' +
      '</div><div class="tv-quick-grid"></div>' +
      '<div class="tv-quick-foot"><span><b>方向键</b> 移动</span><span><b>确认键</b> 选择</span><span><b>返回键</b> 关闭</span></div></div>';
    var grid = mask.querySelector('.tv-quick-grid');
    items.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'tv-quick-item';
      b.innerHTML = '<span class="tv-quick-ico">' + icon(it.icon) + '</span><span class="tv-quick-label">' + it.label + '</span>';
      b.onclick = quickGo(it.run);
      grid.appendChild(b);
    });
    mask.querySelector('.tv-quick-close').onclick = function () { closeQuickMenu(); };
    mask.addEventListener('click', function (e) { if (e.target === mask) closeQuickMenu(); });
    var root = $('overlay-root') || document.body;
    root.appendChild(mask);
    TV.quickMenu = mask;
    scheduleReconcile(30);
  }

  /* ---------------- TV top navigation ---------------- */
  function updateClock() {
    var el = $('tv-clock');
    if (!el) return;
    var d = new Date();
    var hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
    el.textContent = hh + ':' + mm;
  }
  function navRender(active) {
    window.NAV = TV_NAV;
    try { window.MOBILE_NAV = TV_NAV; } catch (_) { }
    if (active === 'library') active = 'history';
    var bar = $('tv-topbar');
    if (!bar) return;
    var html = '<div class="tv-topbar-glass">' +
      '<div class="tv-brand"><span class="tv-brand-logo"><img src="youmu.svg" alt=""></span><span class="tv-brand-name">优幕</span><em class="tv-brand-tag">TV</em></div>' +
      '<nav class="tv-nav" role="tablist" aria-label="主导航">';
    TV_NAV.forEach(function (n) {
      html += '<button type="button" class="tv-nav-item' + (n.id === active ? ' active' : '') + '" data-tv-nav="' + n.id + '" role="tab" aria-selected="' + (n.id === active) + '">' + icon(n.icon) + '<span>' + n.label + '</span></button>';
    });
    html += '</nav><div class="tv-topbar-right"><span class="tv-clock" id="tv-clock"></span>' +
      '<button type="button" class="tv-search-box" id="tv-search-btn" aria-label="搜索影视" title="搜索影视"><span class="tv-search-box-ico">' + icon('search') + '</span><span class="tv-search-box-label">搜索</span></button></div></div>';
    bar.innerHTML = html;
    qsa('.tv-nav-item', bar).forEach(function (b) {
      b.onclick = function () {
        var dest = b.getAttribute('data-tv-nav');
        if (dest === 'live' || dest === 'history' || dest === 'favorites' || dest === 'settings' || dest === 'category' || dest === 'home') {
          if (window.NAV && !NAV.some(function (n) { return n.id === dest; })) NAV = TV_NAV;
          if (Router.current && Router.current.page !== dest) switchMainTab(dest);
        }
      };
    });
    var sb = $('tv-search-btn');
    if (sb) sb.onclick = function () { if (!Router.current || Router.current.page !== 'search') Router.push('search'); };
    updateClock();
    if (TV.focus && TV.focus.closest('#tv-topbar')) {
      var activeEl = qs('.tv-nav-item.active', bar);
      if (activeEl) setFocus(activeEl, { noScroll: true, instant: true });
    }
  }

  /* ---------------- player integration ---------------- */
  function enterTVPlayer() {
    if (!isPlayerMode()) return;
    var st = Player.st;
    if (!st || !st.tv) return;
    if (!st.__tvFs) {
      st.__tvFs = true;
      try { st.tv.enterFs(); } catch (e) { console.warn('TV player fs', e); }
      setTimeout(function () { if (!st.destroyed && st.tv) st.tv.showUI(); }, 200);
      setTimeout(function () { if (!st.destroyed && st.tv) st.tv.showUI(); }, 1000);
      if (!TV.tipShown) {
        TV.tipShown = true;
        setTimeout(function () { if (window.toast) toast('方向键移动光标 · 确认键选择 · 光标在进度条上（或面板隐藏时）← → 快进快退 10 秒 · 菜单键打开播放设置'); }, 420);
      }
    }
    applyKeyMode();
    scheduleReconcile(60);
  }

  /* ---------- 播放器光标（遥控器在播放控件之间选择） ---------- */
  function playerStage() { return qs('.player-stage'); }
  function playerUIOn() { var s = playerStage(); return !!(s && s.classList.contains('ui-on')); }
  function playerTargets() {
    var stage = playerStage();
    if (!stage) return [];
    var out = [];
    var nodes = qsa('.p-top button, .p-top .p-title, .p-bar, .p-controls button, .p-center-play, .lock-btn', stage);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (out.indexOf(n) >= 0) continue;
      if (n.hidden || n.disabled) continue;
      if (n.id !== 'bar' && n.id !== 'lock' && typeof n.onclick !== 'function') continue;
      var cs;
      try { cs = getComputedStyle(n); } catch (_) { continue; }
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) continue;
      var r = n.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      if (r.bottom < 1 || r.top > window.innerHeight - 1) continue;
      out.push(n);
    }
    return out;
  }
  function playerDefaultFocus(list) {
    var stage = playerStage();
    var last = TV.playerReturn;
    if (last && last.isConnected && list.indexOf(last) >= 0) return last;
    var play = stage && qs('#c-play', stage);
    if (play && list.indexOf(play) >= 0) return play;
    return list[0] || null;
  }
  function playerClearFocus() {
    if (TV.focus) { clearFocusClass(TV.focus); TV.focus = null; }
    hideRing();
  }
  function playerReconcile() {
    if (!playerUIOn()) { playerClearFocus(); return; }
    var list = playerTargets();
    if (!list.length) { playerClearFocus(); return; }
    if (TV.focus && TV.focus.isConnected && list.indexOf(TV.focus) >= 0) { syncRing(); return; }
    var first = playerDefaultFocus(list);
    if (!first) { playerClearFocus(); return; }
    TV.focus = null;
    TV.playerReturn = first;
    setFocus(first, { instant: true, noScroll: true });
  }
  /* 播放器控件的行：顶栏按钮(0) / 锁定·中央播放(1) / 进度条(2) / 底部控制条(3) */
  function playerRowOf(el, stage) {
    if (el.closest && el.closest('.p-top')) return 0;
    if (el.id === 'lock' || el.id === 'center-play') return 1;
    if (el.id === 'bar') return 2;
    if (el.closest && el.closest('.p-controls')) return 3;
    return 0;
  }
  function playerMoveFocus(dir) {
    var stage = playerStage();
    var list = playerTargets();
    if (!stage || !list.length) return false;
    var cur = TV.focus && list.indexOf(TV.focus) >= 0 ? TV.focus : null;
    if (!cur) {
      var f = playerDefaultFocus(list);
      if (!f) return false;
      TV.focus = null; TV.playerReturn = f; setFocus(f, { noScroll: true });
      return true;
    }
    // 播放器控件尺寸差异大（进度条横跨整行），用显式“按行”导航比通用空间评分更稳：
    // 左右 = 同一行内按顺序移动；上下 = 在相邻行之间切换，并落到水平方向最接近的控件。
    var row = playerRowOf(cur, stage);
    var curR = cur.getBoundingClientRect(), ccx = curR.left + curR.width / 2;
    var next = null;
    if (dir === 'left' || dir === 'right') {
      var same = list.filter(function (n) { return n !== cur && playerRowOf(n, stage) === row; });
      var best = Infinity;
      for (var i = 0; i < same.length; i++) {
        var r = same[i].getBoundingClientRect(), cx = r.left + r.width / 2;
        var d = dir === 'right' ? cx - ccx : ccx - cx;
        if (d <= 4) continue;
        var gap = dir === 'right' ? r.left - curR.right : curR.left - r.right;
        var score = Math.max(0, gap) + Math.abs(d) * 0.05;
        if (score < best) { best = score; next = same[i]; }
      }
    } else {
      var step = dir === 'up' ? -1 : 1;
      for (var ri = row + step; ri >= 0 && ri <= 3; ri += step) {
        var cands = list.filter(function (n) { return playerRowOf(n, stage) === ri; });
        if (!cands.length) continue;
        var bestS = Infinity, bestN = null;
        for (var j = 0; j < cands.length; j++) {
          var rr = cands[j].getBoundingClientRect(), rcx = rr.left + rr.width / 2;
          var inside = ccx >= rr.left && ccx <= rr.right;
          var sc = inside ? Math.abs(rcx - ccx) * 0.2 : Math.abs(rcx - ccx) + 100;
          if (sc < bestS) { bestS = sc; bestN = cands[j]; }
        }
        next = bestN;
        break;
      }
    }
    if (!next) return false;
    TV.playerReturn = next;
    setFocus(next, { noScroll: true });
    return true;
  }
  function playerFocusBar() {
    var bar = qs('.player-stage #bar');
    if (!bar) return;
    TV.playerReturn = bar;
    if (TV.focus !== bar) { TV.focus && clearFocusClass(TV.focus); TV.focus = null; setFocus(bar, { instant: true, noScroll: true }); }
    else syncRing(true);
  }
  TV.playerReconcile = playerReconcile;

  function handlePlayerKey(name, repeat) {
    var st = Player.st;
    if (!st || !st.tv) return false;
    var uiOn = playerUIOn();
    var cur = TV.focus && TV.focus.isConnected ? TV.focus : null;
    var onBar = !!(cur && cur.id === 'bar');
    switch (name) {
      case 'media_play': st.tv.play(); return true;
      case 'media_pause': st.tv.pause(); return true;
      case 'media_play_pause': st.tv.togglePlay(); return true;
      case 'media_next': st.tv.next(); return true;
      case 'media_previous': st.tv.prev(); return true;
      case 'menu':
        if (!uiOn) st.tv.showUI();
        st.tv.openMore(); return true;
      case 'left': case 'right': {
        var delta = name === 'left' ? -10 : 10;
        if (!uiOn) {
          // 控件面板隐藏时：←/→ 直接调节进度，并唤出面板把光标落在进度条上，便于继续连续调节
          st.tv.seekBy(delta);
          playerFocusBar();
          return true;
        }
        if (onBar) { st.tv.seekBy(delta); playerFocusBar(); return true; }
        st.tv.showUI();
        playerMoveFocus(name);
        return true;
      }
      case 'up': case 'down':
        if (!uiOn) { st.tv.showUI(); playerReconcile(); return true; }
        st.tv.showUI();
        playerMoveFocus(name);
        return true;
      case 'ok':
        if (!uiOn) { st.tv.togglePlay(); return true; }
        if (!cur) { playerReconcile(); return true; }
        if (onBar) { st.tv.togglePlay(); return true; }
        activate(cur);
        return true;
      // TV 版已删除播放器内的音量调节（音量交给电视系统音量键），这里直接吞掉消息避免误触
      case 'volume_up': case 'volume_down': case 'volume_mute':
        return true;
    }
    return false;
  }

  /* ---------------- key dispatcher ---------------- */
  function onBackKey() {
    if (TV.quickMenu) { closeQuickMenu(); return; }
    var ovNow = findOverlay();
    if (ovNow) {
      TV.overlay = ovNow;
      // 面板打开时先关闭面板（先在面板内找关闭按钮，否则交给 handleBack 关闭顶层浮层）
      try {
        var closeBtn = ovNow.classList.contains('sheet') ? ovNow.querySelector('.sheet-title [data-a="close"]') : ovNow.querySelector('.remote-close:not([hidden])');
        if (closeBtn && closeBtn.offsetParent !== null && typeof closeBtn.click === 'function') { closeBtn.click(); scheduleReconcile(240); return; }
      } catch (_) { }
    }
    if (window.handleBack) handleBack();
    scheduleReconcile(140);
    scheduleReconcile(480);
  }

  window.__tvKey = function (name, repeat) {
    try {
      if (name === 'textBack') { endTextEdit(); return; }
      // 自定义按键接管（例如滑块拼图验证码的遥控拖动模式）
      if (TV.capture) {
        try { if (TV.capture(name, repeat || 0) === true) return; } catch (e) { console.warn('TV capture key', e); TV.capture = null; }
      }
      if (name === 'okDown') {
        if (TV.focus && TV.focus.isConnected) pulseCursor();
        return;
      }
      var overlay = TV.overlay;
      var inPlayer = isPlayerMode();
      if (inPlayer && !overlay) {
        if (name === 'back') { handleBack(); scheduleReconcile(160); return; }
        if (handlePlayerKey(name)) return;
        return;
      }
      switch (name) {
        case 'up': case 'down': case 'left': case 'right':
          moveFocus(name); break;
        case 'ok':
          if (TV.focus) activate(TV.focus);
          else { reconcile(); if (TV.focus) activate(TV.focus); }
          break;
        case 'back': onBackKey(); break;
        case 'menu':
          if (TV.quickMenu) closeQuickMenu();
          else if (TV.overlay) {
            // 任意弹层 / 面板上按菜单键：先收起当前弹层，再打开全局快捷菜单
            if (window.handleBack) handleBack();
            setTimeout(function () {
              scheduleReconcile(0);
              if (!TV.quickMenu && !findOverlay()) openQuickMenu();
            }, 280);
          }
          else toggleQuickMenu();
          break;
        default: break;
      }
    } catch (e) { console.warn('TV key handler', name, e); }
  };

  function syncTopbarActive(page) {
    var map = { home: 'home', category: 'category', live: 'live', history: 'history', library: 'history', favorites: 'favorites', settings: 'settings', sources: 'settings', about: 'settings', playback: 'settings', downloads: 'settings' };
    if (!map[page]) return;
    qsa('#tv-topbar .tv-nav-item').forEach(function (b) {
      var on = b.getAttribute('data-tv-nav') === map[page];
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function syncTopbarClear(page) {
    // 搜索 / 详情 / 播放器 / 布局编辑等子页面：顶栏不保留旧的选中高亮
    if (page !== 'search' && page !== 'detail' && page !== 'player' && page !== 'layoutEditor') return;
    qsa('#tv-topbar .tv-nav-item').forEach(function (b) {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
  }

  /* ---------------- route hook ---------------- */
  TV.onRoute = function (entry) {
    if (!entry) return;
    var page = entry.page;
    TV.lastPageFocus = null;
    TV.returnFocus = null;
    if (page !== 'player') TV.playerReturn = null;
    if (TV.focus) { clearFocusClass(TV.focus); TV.focus = null; }
    hideRing();
    if (TV.quickMenu) closeQuickMenu(true);
    if (TV.editing) endTextEdit();
    TV.lastPage = page;
    TV.userNav = false;
    syncTopbarActive(page);
    syncTopbarClear(page);
    if (entry.root) entry.root.classList.add('tv-page-' + page);
    if (page === 'player') TV.keyMode = '';
    else TV.keyMode = 'nav';
    applyKeyMode();
    // TV 上不要让页面自身的 input.focus() 自动弹出软键盘：失焦并收起键盘，
    // 只有用户按确认键进入文本编辑模式（startTextEdit）才唤起输入法。
    [80, 260, 700, 1300].forEach(function (t) {
      setTimeout(function () {
        if (TV.editing || !Router.current || Router.current.page !== page) return;
        var ae = document.activeElement;
        if (ae && ae !== document.body && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) {
          try { ae.blur(); } catch (_) { }
          callNative('device.hideIme', {}).catch(function () { });
        }
      }, t);
    });
    [120, 320, 700, 1400, 2600].forEach(function (t) {
      setTimeout(function () {
        if (!Router.current || Router.current.page !== page) return;
        scheduleReconcile(0);
      }, t);
    });
    if (page === 'player') {
      [80, 180, 360, 700, 1200].forEach(function (t) { setTimeout(enterTVPlayer, t); });
    }
  };

  /* ---------------- observers / listeners ---------------- */
  function installObservers() {
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var t = muts[i].target;
        if (t && t.nodeType === 1 && (t.closest && t.closest('#tv-focus-ring, #tv-cursor, #tv-click-fx, #toast-root, #dim-layer'))) continue;
        scheduleReconcile(120);
        return;
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'disabled', 'inert', 'open', 'aria-hidden'] });

    var scrollRaf = 0;
    document.addEventListener('scroll', function () {
      if (scrollRaf) return;
      scrollRaf = raf(function () { scrollRaf = 0; if (TV.focus) syncRing(); });
    }, true);
    window.addEventListener('resize', function () {
      if (TV.focus) syncRing();
      // TV 软键盘是全屏窗口 / adjustResize：键盘被 BACK 收起（此时 BACK 被输入法窗口消费、到不了 Activity）时，
      // 通过视口高度从“被键盘压扁”恢复到全高来识别键盘关闭，并退出文本编辑模式。
      var ih = window.innerHeight;
      if (!TV.editing) { TV.fullH = Math.max(TV.fullH || 0, ih); TV.imeOpen = false; return; }
      if (!TV.imeOpen && TV.fullH && ih < TV.fullH - 60) TV.imeOpen = true;
      else if (TV.imeOpen && (!TV.fullH || ih >= TV.fullH - 4)) {
        TV.imeOpen = false;
        setTimeout(function () { if (TV.editing) endTextEdit(); }, 80);
      }
    });

    document.addEventListener('focusout', function (e) {
      if (TV.editing && e.target === TV.editing) {
        var target = e.target;
        // TV 上软键盘是全屏独立窗口：弹出 / 收起时 WebView 会短暂失去焦点并触发 blur，
        // 不能因此退出文本编辑；只有焦点真正转移到页面内另一个元素时才结束编辑。
        setTimeout(function () {
          if (TV.editing !== target) return;
          if (document.activeElement === target) return;
          if (!document.hasFocus()) return;
          endTextEdit();
        }, 200);
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) scheduleReconcile(120);
    });
    // 触屏/鼠标仍可用：点击后焦点跟随
    document.addEventListener('pointerup', function (e) {
      if (!e.isPrimary || isPlayerMode()) return;
      setTimeout(function () { scheduleReconcile(0); }, 120);
    }, true);
  }

  /* ---------------- boot ---------------- */
  function preBoot() {
    ensureChrome();
    // TV 专属外观：只固定 layout 风格（Liquid Glass），主题（深色 / 浅色 / 跟随系统）完全交给设置页
    try {
      if (Array.isArray(window.APPEARANCES) && !APPEARANCES.some(function (a) { return a.id === 'tv'; })) {
        APPEARANCES.push({ id: 'tv', name: 'TV · Liquid Glass' });
      }
      if (window.Settings) {
        if (!Settings.data) Settings.data = {};
        Settings.data.appearance = 'tv';
      }
    } catch (e) { console.warn('TV theme preset', e); }
    function resolvedTheme() {
      var t = 'system';
      try { t = Settings.get('theme', 'system'); } catch (_) { }
      if (t === 'system' && window.matchMedia) t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      return t === 'light' ? 'light' : 'dark';
    }
    TV.isLight = function () { return resolvedTheme() === 'light'; };
    var origApplyTheme = window.applyTheme;
    window.applyTheme = function () {
      try { if (window.Settings && Settings.data) Settings.data.appearance = 'tv'; } catch (_) { }
      if (typeof origApplyTheme === 'function') origApplyTheme.apply(this, arguments);
      var light = resolvedTheme() === 'light';
      // 浅色：body.light 由 core.js 负责切换；这里同步 html 根节点与 tv 专属类，供 tv.css 的浅色液态玻璃样式命中
      document.documentElement.classList.toggle('tv-light', light);
      document.body.classList.toggle('light', light);
      document.body.classList.toggle('tv-light', light);
      document.body.dataset.design = 'tv';
      document.body.classList.add('appearance-tv', 'tv-ui');
      if (window.App && App.ready && typeof window.saveHomeSnapshot === 'function') { try { saveHomeSnapshot(); } catch (_) { } }
      if (TV.ring) syncRing(true);
    };
    // 顶栏导航（替换底部 tabbar / 侧边栏）
    window.MOBILE_NAV = TV_NAV;
    window.DESKTOP_NAV = TV_NAV;
    window.renderNav = navRender;
    // TV 播放页本身就是沉浸式全屏：返回键一次即退出播放回到详情页（不做原手机端“先退出全屏再返回”的两段式）
    if (window.Player && typeof Player.handleBack === 'function' && !Player.__tvBack) {
      Player.__tvBack = true;
      Player.handleBack = function () {
        if (!this.active || !this.st) return false;
        try { if (this.st.tv && typeof this.st.tv.exit === 'function') return this.st.tv.exit(); } catch (_) { }
        try { if (typeof this.destroy === 'function') this.destroy(); } catch (_) { }
        this.active = false;
        try { Router.back(); } catch (_) { }
        return true;
      };
    }
    // 路由钩子
    if (window.Router && !Router.__tvWrapped) {
      Router.__tvWrapped = true;
      var origRender = Router.render;
      Router.render = function () {
        var r = origRender.apply(this, arguments);
        try { if (window.TV) TV.onRoute(this.current); } catch (e) { console.warn('TV onRoute', e); }
        return r;
      };
    }
    setInterval(updateClock, 15000);
  }

  function postBoot() {
    TV.booted = true;
    TV.fullH = window.innerHeight;
    installObservers();
    applyKeyMode();
    try { if (window.applyTheme) applyTheme(); } catch (_) { }
    scheduleReconcile(80);
    var page = Router.current ? Router.current.page : 'home';
    [200, 600, 1500].forEach(function (t) {
      setTimeout(function () {
        if ((Router.current ? Router.current.page : 'home') === page) scheduleReconcile(0);
      }, t);
    });
  }

  var origStartUi = window.startUi;
  window.startUi = function () {
    if (TV.started) return;
    TV.started = true;
    try { preBoot(); } catch (e) { console.warn('TV preBoot', e); }
    try { if (typeof origStartUi === 'function') origStartUi.apply(this, arguments); } finally {
      try { postBoot(); } catch (e) { console.warn('TV postBoot', e); }
    }
  };

  TV.openQuickMenu = openQuickMenu;
  TV.closeQuickMenu = closeQuickMenu;
  TV.setKeyCapture = function (fn) { TV.capture = typeof fn === 'function' ? fn : null; };
  TV.reconcile = reconcile;
  TV.moveFocus = moveFocus;
  TV.activate = activate;
  TV.focusFirst = function (sel) {
    var el = typeof sel === 'string' ? qs(sel) : sel;
    if (!el || !isFocusable(el)) return false;
    setFocus(el, { instant: true });
    return true;
  };
  TV.debug = function () {
    return { focus: TV.focus && (TV.focus.className + '|' + (TV.focus.textContent || '').trim().slice(0, 20)), overlay: TV.overlay && TV.overlay.className, keyMode: TV.keyMode, count: currentTargets().list.length };
  };
})();