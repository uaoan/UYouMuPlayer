/* ==========================================================================
 * 优幕插件中心 + 专属红果插件接管（分类/榜单）
 * 全部组件自定义绘制，跟随全局主题 CSS 变量；不展示任何 JSON 数据链接。
 * ========================================================================== */
(function () {
  "use strict";
  var STYLE_ID = "plugin-hub-style";
  var CSS = `
.ph-wrap { padding: 14px 16px 40px; max-width: 1120px; margin: 0 auto; width: 100%; box-sizing: border-box; }
.ph-hero { position: relative; overflow: hidden; border-radius: 20px; padding: 18px 20px; background: linear-gradient(135deg, var(--primary-soft, rgba(255,90,90,.14)), var(--surface2, #1d1d22)); border: 1px solid var(--border, rgba(128,128,128,.16)); margin-bottom: 14px; }
.ph-hero-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.ph-hero-icon { width: 52px; height: 52px; border-radius: 16px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: 800; color: #fff; background: linear-gradient(135deg, #ff5a4e, #ff8a3d); box-shadow: 0 8px 20px rgba(255,90,78,.25); }
.ph-hero-icon.neutral { background: linear-gradient(135deg, #6b7cff, #9d6bff); }
.ph-hero-title { font-size: 17px; font-weight: 700; color: var(--text); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ph-hero-sub { font-size: 12.5px; color: var(--text2, var(--muted)); margin-top: 4px; line-height: 1.5; }
.ph-hero-body { flex: 1; min-width: 180px; }
.ph-hero-actions { display: flex; gap: 8px; flex-wrap: wrap; width: 100%; margin-top: 12px; }
.ph-card { background: var(--surface, #1b1b20); border: 1px solid var(--border, rgba(128,128,128,.14)); border-radius: 18px; padding: 16px; margin-bottom: 14px; box-sizing: border-box; min-width: 0; display: flex; flex-direction: column; }
.ph-card-head { display: flex; align-items: flex-start; gap: 13px; min-width: 0; }
.ph-badge { width: 46px; height: 46px; border-radius: 14px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 21px; font-weight: 800; color: #fff; background: linear-gradient(135deg, #ff5347, #ff9638); }
.ph-badge.alt { background: linear-gradient(135deg, #4f7cff, #7f5bff); }
.ph-head-main { flex: 1; min-width: 0; }
.ph-title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.ph-title { font-size: 15.5px; font-weight: 700; color: var(--text); word-break: break-word; }
.ph-ver { font-size: 11px; font-weight: 600; color: var(--text3, var(--muted)); background: var(--surface3, rgba(128,128,128,.14)); border-radius: 7px; padding: 2px 7px; flex-shrink: 0; }
.ph-tag { font-size: 10.5px; font-weight: 600; border-radius: 7px; padding: 2px 7px; flex-shrink: 0; }
.ph-tag.use { color: #18b26b; background: rgba(24,178,107,.13); }
.ph-tag.upd { color: #d98612; background: rgba(217,134,18,.14); }
.ph-tag.ex { color: var(--primary); background: var(--primary-soft, rgba(255,80,80,.12)); }
.ph-desc { font-size: 12.5px; color: var(--text2, var(--muted)); line-height: 1.5; margin-top: 6px; word-break: break-word; }
.ph-menu-btn { width: 32px; height: 32px; border-radius: 10px; border: 1px solid transparent; background: transparent; color: var(--text2); display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
.ph-menu-btn:hover { background: var(--surface3); }
.ph-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border, rgba(128,128,128,.1)); }
.ph-btn { border: 1px solid var(--border, rgba(128,128,128,.2)); background: var(--surface2); color: var(--text); font-size: 12.5px; font-weight: 600; padding: 7px 14px; border-radius: 11px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px; line-height: 1.2; transition: transform .12s, opacity .15s, background .15s; white-space: nowrap; }
.ph-btn:hover { filter: brightness(1.08); }
.ph-btn:active { transform: scale(.97); }
.ph-btn.primary { background: var(--primary); border-color: transparent; color: #fff; }
.ph-btn.soft { background: var(--primary-soft, rgba(255,80,80,.14)); color: var(--primary); border-color: transparent; }
.ph-btn.ghost { background: transparent; }
.ph-btn.warn { background: rgba(235,164,32,.14); color: #d99016; border-color: rgba(235,164,32,.25); }
.ph-btn.danger { color: #ef5350; background: rgba(239,83,80,.1); border-color: rgba(239,83,80,.2); }
.ph-btn.sm { padding: 6px 11px; font-size: 12px; border-radius: 9px; }
.ph-btn[disabled] { opacity: .55; pointer-events: none; }
.ph-state-line { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text3, var(--muted)); width: 100%; margin-bottom: 2px; }
.ph-dot { width: 8px; height: 8px; border-radius: 50%; background: #9e9e9e; flex-shrink: 0; }
.ph-dot.on { background: #1cc774; box-shadow: 0 0 0 4px rgba(28,199,116,.14); }
.ph-dot.busy { background: #f5a623; box-shadow: 0 0 0 4px rgba(245,166,35,.14); animation: phPulse 1.2s infinite; }
@keyframes phPulse { 50% { opacity: .45; } }
.ph-progress-box { width: 100%; background: var(--surface2); border-radius: 12px; padding: 10px 12px; box-sizing: border-box; }
.ph-bar-track { height: 6px; border-radius: 99px; background: var(--surface3, rgba(128,128,128,.2)); overflow: hidden; width: 100%; }
.ph-bar-fill { height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--primary), var(--primary2, #ff8a50)); transition: width .22s ease; }
.ph-prog-stats { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; color: var(--text2); margin-top: 7px; font-variant-numeric: tabular-nums; }
.ph-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 18px 0 11px; flex-wrap: wrap; }
.ph-sec-title { font-size: 15px; font-weight: 700; color: var(--text); display: flex; align-items: center; gap: 8px; }
.ph-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; width: 100%; }
@media (max-width: 760px) { .ph-grid { grid-template-columns: minmax(0, 1fr); } .ph-wrap { padding: 10px 12px 32px; } .ph-card { padding: 14px; } }
.ph-sk { height: 178px; border-radius: 18px; background: linear-gradient(90deg, var(--surface2) 25%, var(--surface3) 50%, var(--surface2) 75%); background-size: 200% 100%; animation: phShimmer 1.4s infinite; }
@keyframes phShimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
.ph-menu-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 13px; border-radius: 12px; border: none; background: transparent; color: var(--text); font-size: 13.5px; text-align: left; cursor: pointer; box-sizing: border-box; }
.ph-menu-item:hover, .ph-menu-item:active { background: var(--surface2); }
.ph-menu-item.danger { color: #ef5350; }
.ph-field { margin-bottom: 14px; }
.ph-label { display: block; font-size: 12.5px; font-weight: 600; color: var(--text2); margin-bottom: 7px; }
.ph-input { width: 100%; box-sizing: border-box; background: var(--surface2); border: 1px solid var(--border, rgba(128,128,128,.2)); color: var(--text); border-radius: 12px; padding: 11px 13px; font-size: 13.5px; outline: none; }
.ph-input:focus { border-color: var(--primary); }
.ph-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 13px; background: var(--surface2); border-radius: 13px; margin-bottom: 14px; }
.ph-switch { position: relative; width: 42px; height: 24px; border-radius: 99px; background: var(--surface3); border: none; cursor: pointer; flex-shrink: 0; transition: background .2s; }
.ph-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: left .2s; }
.ph-switch.on { background: var(--primary); }
.ph-switch.on::after { left: 21px; }
.ph-modal-btns { display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap; margin-top: 14px; }
.ph-copy-box { background: var(--surface2); border-radius: 13px; padding: 13px; font-size: 13px; color: var(--text); line-height: 1.7; word-break: break-all; margin-bottom: 10px; font-variant-numeric: tabular-nums; }
.ph-up-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; background: var(--surface2); border-radius: 14px; padding: 13px; margin-bottom: 10px; }

/* 分类 / 榜单 专属接管页 */
.phg-topbar-sub { font-size: 11px; color: var(--primary); background: var(--primary-soft); padding: 3px 9px; border-radius: 99px; font-weight: 600; }
.phg-main-tabs { display: flex; gap: 6px; padding: 10px 14px 4px; }
.phg-seg { display: flex; background: var(--surface2); border-radius: 13px; padding: 3px; gap: 3px; }
.phg-seg button { border: none; background: transparent; color: var(--text2); font-size: 13.5px; font-weight: 600; padding: 8px 22px; border-radius: 10px; cursor: pointer; }
.phg-seg button.on { background: var(--primary); color: #fff; box-shadow: 0 3px 10px rgba(0,0,0,.12); }
.phg-chips { display: flex; gap: 8px; overflow-x: auto; padding: 8px 14px 6px; scrollbar-width: none; -webkit-overflow-scrolling: touch; white-space: nowrap; flex-shrink: 0; }
.phg-chips::-webkit-scrollbar { display: none; }
.phg-chip { flex-shrink: 0; border: 1px solid var(--border, rgba(128,128,128,.14)); background: var(--surface2); color: var(--text2); font-size: 12.5px; padding: 7px 14px; border-radius: 99px; cursor: pointer; }
.phg-chip.on { background: var(--primary); color: #fff; border-color: transparent; font-weight: 600; }
.phg-filters { padding: 0 14px 6px; }
.phg-frow { display: flex; align-items: center; gap: 6px; overflow-x: auto; padding: 3px 0; scrollbar-width: none; white-space: nowrap; }
.phg-frow::-webkit-scrollbar { display: none; }
.phg-flabel { font-size: 11.5px; color: var(--text3); flex-shrink: 0; margin-right: 3px; }
.phg-grid-wrap { flex: 1; overflow-y: auto; padding: 6px 14px 32px; box-sizing: border-box; -webkit-overflow-scrolling: touch; }
body.plugin-active .v3-cat-bar .tabs, body.plugin-active .catalog-nav .tabs { gap: 10px !important; }
body.plugin-active .v3-cat-bar .tab, body.plugin-active .catalog-nav .tab { flex: 0 0 auto !important; min-width: 60px !important; padding-left: 14px !important; padding-right: 14px !important; white-space: nowrap !important; box-sizing: border-box !important; font-size: 14px !important; }
.phg-grid { display: grid !important; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)) !important; gap: 14px; width: 100%; }
@media (max-width: 640px) { .phg-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 9px; } }
.phg-grid .card { min-width: 0; }
.phg-more { display: flex; justify-content: center; padding: 16px 0; }
.ph-topbar { gap: 2px; }
.ph-back-btn { flex: none; margin-left: 2px; }
.ph-btn svg { width: 14px; height: 14px; flex: 0 0 14px; display: block; }
.ph-badge svg { width: 20px; height: 20px; display: block; }
.ph-hero-icon svg { width: 26px; height: 26px; display: block; }
.ph-hero-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ph-btn.danger-outline { background: rgba(239,83,80,.08); color: #ef5350; border-color: rgba(239,83,80,.26); }
.ph-uninstall-btn { height: 28px !important; min-height: 28px !important; padding: 0 11px !important; border-radius: 9px !important; font-size: 12px !important; font-weight: 500 !important; gap: 5px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; line-height: 1 !important; white-space: nowrap !important; background: rgba(239,83,80,.07) !important; border: 1px solid rgba(239,83,80,.22) !important; color: #e05252 !important; box-shadow: none !important; vertical-align: middle !important; }
.ph-uninstall-btn:hover { background: rgba(239,83,80,.14) !important; border-color: rgba(239,83,80,.36) !important; }
.ph-uninstall-btn svg, .ph-uninstall-btn svg * { pointer-events: none; }
.ph-uninstall-btn svg { width: 12px !important; height: 12px !important; min-width: 12px !important; max-width: 12px !important; min-height: 12px !important; max-height: 12px !important; flex: 0 0 12px !important; display: block !important; margin: 0 !important; padding: 0 !important; }
.ph-btn.danger-outline:hover { background: rgba(239,83,80,.16); }
.ph-btn.danger-solid { background: linear-gradient(135deg,#ef5350,#ff7a45); border-color: transparent; color: #fff; }
.ph-sub-actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; width: 100%; flex-wrap: wrap; }
.ph-local-ver { font-size: 11.5px; color: var(--text3, var(--muted)); display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.ph-sub-right { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
.ph-main-row { display: flex; align-items: center; gap: 8px; width: 100%; flex-wrap: wrap; }
.ph-main-row .ph-btn.grow { flex: 1; min-width: 120px; }
.ph-guide-box { background: var(--surface2); border: 1px solid var(--border, rgba(128,128,128,.12)); border-radius: 13px; padding: 11px 13px; font-size: 12.5px; line-height: 1.65; color: var(--text2); margin-bottom: 12px; }
.ph-textarea { width: 100%; min-height: 92px; box-sizing: border-box; border-radius: 12px; border: 1px solid var(--border, rgba(128,128,128,.22)); background: var(--surface2); color: var(--text); padding: 10px 12px; font-size: 13px; line-height: 1.5; resize: vertical; outline: none; font-family: inherit; }
.ph-textarea:focus { border-color: var(--primary); }
.ph-spin-ring { width: 38px; height: 38px; border-radius: 50%; border: 3px solid var(--primary-soft, rgba(255,90,90,.2)); border-top-color: var(--primary, #ff5347); animation: phSpinAnim .85s linear infinite; margin: 6px auto 14px; }
@keyframes phSpinAnim { to { transform: rotate(360deg); } }
.ph-launch-title { text-align: center; font-size: 15px; font-weight: 700; color: var(--text); }
.ph-launch-sub { text-align: center; font-size: 12.5px; color: var(--text2); margin-top: 7px; line-height: 1.5; min-height: 18px; }
`;

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function fmtBytes(n) {
    if (n == null || n < 0) return "—";
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    return (n / 1048576).toFixed(2) + " MB";
  }
  function fmtSpeed(bps) {
    if (!bps || bps <= 0) return "0 KB/s";
    return fmtBytes(bps) + "/s";
  }

  var PluginHub = {
    activeModuleId: function () {
      try { return Settings.get("activePluginId", "") || ""; } catch (_) { return ""; }
    },
    isPluginActive: function (id) {
      var a = this.activeModuleId();
      return a && (!id || a === id);
    },
    open: function () { Router.push("pluginCenter"); }
  };
  window.PluginHub = PluginHub;
  injectStyle();

  function safeIcon(name) { try { return icon(name) || ""; } catch (_) { return ""; } }

  function trashSmallSvg() {
    return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="width:12px;height:12px;min-width:12px;max-width:12px;flex:0 0 12px;display:block;margin:0" aria-hidden="true"><path d="M3 6h18M8.5 6V4h7v2M5.5 6l.9 14h11.2l.9-14M10 10.5v5.5M14 10.5v5.5"/></svg>';
  }

  var __lastPluginRestoreKey = "", __lastPluginRestoreAt = 0;
  function applyPluginRestored(restored, opts) {
    opts = opts || {};
    restored = typeof restored === "string" ? restored : (Settings.get("currentSource", "") || "");
    var now = Date.now(), key = restored;
    if (!opts.force && __lastPluginRestoreKey === key && now - __lastPluginRestoreAt < 900) return;
    __lastPluginRestoreKey = key; __lastPluginRestoreAt = now;
    try { Settings.data.activePluginId = ""; Settings.data.currentSource = restored; Settings.data.prevSourceBeforePlugin = ""; } catch (_) {}
    try { Settings.set("activePluginId", ""); } catch (_) {}
    try { Settings.set("currentSource", restored); } catch (_) {}
    try { if (document && document.body) document.body.classList.remove("plugin-active"); } catch (_) {}
    rebuildSourcePages(restored, false);
    try { Events.fire("sourceRestored", { source: restored }); } catch (_) {}
  }

  function rebuildSourcePages(targetSource, isPluginActive) {
    try { window.HomeStartupSnapshot = null; } catch (_) {}
    try { window.HomeNeedsRefresh = true; } catch (_) {}
    if (window.HomeCache) { HomeCache.cats = null; HomeCache.source = null; HomeCache.data = {}; }
    var pages = { home: 1, category: 1, discover: 1, search: 1 };
    if (!window.Router || !Array.isArray(Router.stack)) return;
    for (var i = 0; i < Router.stack.length; i++) {
      var e = Router.stack[i];
      if (!e || !pages[e.page]) continue;
      if (e.root) { try { e.root.__alive = false; } catch (_) {} }
      e.root = null;
      if (e.page === "home" || e.page === "category") {
        e.params = Object.assign({}, e.params || {});
        if (targetSource && e.page === "home") e.params.source = targetSource; else delete e.params.source;
        if (!isPluginActive) e.params.category = "";
      }
    }
    var cur = Router.current;
    if (cur && pages[cur.page] && cur.root && cur.root.isConnected && !document.body.classList.contains("player-open")) {
      try { Router.render(cur, true); } catch (_) {}
    }
  }

  function doDeactivatePlugin(btnEl) {
    if (btnEl && btnEl.__busy) return;
    var oldHtml = btnEl ? btnEl.innerHTML : "";
    if (btnEl) { btnEl.__busy = true; btnEl.disabled = true; btnEl.textContent = "正在恢复…"; }
    return call("pluginCenter.deactivate").then(function (res) {
      var restored = (res && typeof res.restoredSource === "string") ? res.restoredSource : (Settings.get("currentSource", "") || "");
      applyPluginRestored(restored, { force: true });
      return loadListSafe().then(function () {
        setTimeout(function () { toast(restored ? "已停用插件，并恢复原视频源" : "已停用插件并恢复原视频源"); }, 120);
      });
    }).catch(function (e) {
      if (btnEl) { btnEl.__busy = false; btnEl.disabled = false; btnEl.innerHTML = oldHtml; }
      toast(e.message || "停用失败");
    });
  }
  function loadListSafe() {
    if (typeof window.__phReloadList === "function") return window.__phReloadList(false);
    return Promise.resolve();
  }

  /* -------------------- Plugin Center Page -------------------- */
  var lastPageData = null;

  Pages.pluginCenter = function (root) {
    injectStyle();
    root.__alive = true;
    root.innerHTML =
      '<div class="topbar ph-topbar"><button type="button" class="icon-btn ph-back-btn" id="ph-back" aria-label="返回" title="返回">' + safeIcon("back") + '</button><span class="topbar-title">插件中心</span><span class="sp"></span>' +
      '<div style="display:flex;align-items:center;gap:8px;padding-right:10px">' +
      '<button type="button" class="ph-btn ghost sm" id="ph-import">本地导入</button>' +
      '<button type="button" class="ph-btn soft sm" id="ph-check-upd">检查更新</button>' +
      '</div></div>' +
      '<div class="ph-wrap" id="ph-body">' +
        '<div id="ph-hero"></div>' +
        '<div id="ph-bridge"></div>' +
        '<div class="ph-sec-head"><div class="ph-sec-title"><span>在线插件</span><span class="ph-tag ex" id="ph-mode-tag">专属视频源</span></div>' +
        '<button type="button" class="ph-btn ghost sm" id="ph-refresh">刷新列表</button></div>' +
        '<div class="ph-grid" id="ph-grid"><div class="ph-sk"></div><div class="ph-sk"></div></div>' +
      '</div>';

    var listEl = root.querySelector("#ph-grid");
    var heroEl = root.querySelector("#ph-hero");
    var bridgeEl = root.querySelector("#ph-bridge");
    var bridgePollTimer = 0;

    function alive() { return !!(root && root.__alive && root.isConnected !== false && document.body.contains(root)); }

    function renderHero(data) {
      var activeId = data.activePluginId || "";
      var activeItem = (data.plugins || []).find(function (p) { return p.active; });
      if (activeId && activeItem) {
        heroEl.innerHTML = '<div class="ph-hero"><div class="ph-hero-top">' +
          '<div class="ph-hero-icon">' + esc((activeItem.title || "插件").slice(0, 1)) + '</div>' +
          '<div class="ph-hero-body"><div class="ph-hero-title">正在使用「' + esc(activeItem.title) + '」插件' +
          '<span class="ph-tag use">已接管</span></div>' +
          '<div class="ph-hero-sub">软件首页、搜索与分类榜单已切换为该插件的数据源</div></div></div>' +
          '<div class="ph-hero-actions"><button type="button" class="ph-btn primary" data-a="goHome">前往首页</button>' +
          '<button type="button" class="ph-btn ghost" data-a="deactivate">停用插件 · 恢复原视频源</button></div></div>';
        heroEl.querySelector('[data-a="goHome"]').onclick = function () { Router.reset("home"); };
        heroEl.querySelector('[data-a="deactivate"]').onclick = function () { doDeactivatePlugin(this); };
      } else {
        heroEl.innerHTML = '<div class="ph-hero"><div class="ph-hero-top">' +
          '<div class="ph-hero-icon neutral">' + safeIcon("grid") + '</div>' +
          '<div class="ph-hero-body"><div class="ph-hero-title">插件扩展与专属数据源</div>' +
          '<div class="ph-hero-sub">下载并启用插件后，软件首页、搜索、分类与榜单会自动切换为插件提供的影视内容。</div></div></div></div>';
      }
    }

    function renderBridge(st) {
      if (!st) return;
      var running = !!st.running, starting = !!st.starting;
      var dotCls = running ? "on" : (starting ? "busy" : "");
      var statusTxt = running ? "运行中" : (starting ? "正在启动…" : "未启动");
      var addr = (st.host || "127.0.0.1") + ":" + (st.port || 18877);
      var subHint = st.canAutoStart === false
        ? (running ? "手机已连接电脑上的红果桥接服务" : "手机端需连接电脑端的红果服务后才能加载插件内容")
        : (running ? (st.message || "本机红果服务运行正常，插件内容直接由本机加载") : "在本设备直接运行红果服务（无需连接电脑）；启用插件或下次打开软件时会自动启动");
      bridgeEl.innerHTML = '<div class="ph-card">' +
        '<div class="ph-card-head"><div class="ph-badge alt" style="font-size:18px">' + safeIcon("wifi") + '</div>' +
        '<div class="ph-head-main"><div class="ph-title-row"><span class="ph-title">' + (st.canAutoStart === false ? "电脑红果服务连接" : "红果本地桥接服务") + '</span>' +
        '<span class="ph-tag ' + (running ? "use" : "ex") + '">' + statusTxt + '</span></div>' +
        '<div class="ph-desc" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px">' +
        '<span class="ph-dot ' + dotCls + '"></span><span>服务地址 ' + esc(addr) + '</span></div>' +
        '<div class="ph-desc" style="margin-top:4px">' + esc(subHint) + '</div></div></div>' +
        '<div class="ph-actions">' +
        (st.canAutoStart === false
          ? '<button type="button" class="ph-btn primary sm" data-b="cfg">连接电脑服务</button><button type="button" class="ph-btn soft sm" data-b="paste">粘贴配对信息</button>' +
            (running || st.customUrl ? '<button type="button" class="ph-btn ghost sm" data-b="testConn">测试连接</button>' : '')
          : '<button type="button" class="ph-btn primary sm" data-b="start">' + (running ? "重启服务" : "启动服务") + '</button>' +
            (running ? '<button type="button" class="ph-btn ghost sm" data-b="stop">停止服务</button>' : "") +
            '<button type="button" class="ph-btn soft sm" data-b="pair">局域网配对</button>' +
            '<button type="button" class="ph-btn ghost sm" data-b="cfg">连接设置</button>') +
        '</div></div>';

      function bindB(sel, fn) { var btn = bridgeEl.querySelector(sel); if (btn) btn.onclick = fn; }
      function pollBridgeUntilReady() {
        var tries = 0;
        clearInterval(bridgePollTimer);
        bridgePollTimer = setInterval(function () {
          if (!alive()) { clearInterval(bridgePollTimer); return; }
          tries++;
          call("pluginCenter.bridgeState").then(function (s3) {
            if (!alive()) return;
            renderBridge(s3);
            if (s3.running || tries > 90) clearInterval(bridgePollTimer);
          }).catch(function () {});
        }, 2000);
      }
      bindB('[data-b="start"]', function () {
        var b = bridgeEl.querySelector('[data-b="start"]');
        if (b) { b.textContent = "正在启动…"; b.disabled = true; }
        call("pluginCenter.bridgeStart").then(function (s2) {
          renderBridge(s2);
          pollBridgeUntilReady();
        }).catch(function () { renderBridge(st); });
      });
      bindB('[data-b="stop"]', function () { call("pluginCenter.bridgeStop").then(function (s2) { renderBridge(s2); }).catch(function () {}); });
      bindB('[data-b="pair"]', function () { openPairingModal(); });
      bindB('[data-b="cfg"]', function () { openBridgeConfig(st); });
      bindB('[data-b="paste"]', function () { openPastePairModal(); });
      bindB('[data-b="testConn"]', function () {
        var btn = bridgeEl.querySelector('[data-b="testConn"]');
        if (btn) { btn.disabled = true; btn.textContent = "检测中…"; }
        call("pluginCenter.bridgeState").then(function (s2) {
          if (!alive()) return;
          renderBridge(s2);
          var m = document.getElementById("ph-bridge");
          if (m) { var d = m.querySelector(".ph-card"); if (d) d.style.boxShadow = s2.running ? "0 0 0 2px rgba(24,178,107,.35)" : "0 0 0 2px rgba(239,83,80,.3)"; }
        }).catch(function () {});
      });
    }

    function parsePairText(raw) {
      var txt = String(raw || "").trim();
      if (!txt) return { url: "", key: "" };
      var lines = txt.split(/[\r\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (lines.length >= 2) return { url: lines[0].replace(/[,，]+$/, ""), key: lines[1].replace(/[,，]+$/, "") };
      var m = txt.match(/(https?:\/\/[^\s,，]+)[\s,，]+([A-Za-z0-9_-]{6,})/);
      if (m) return { url: m[1], key: m[2] };
      return { url: txt, key: "" };
    }

    function openPastePairModal() {
      var st = (lastPageData && lastPageData.bridge) || {};
      var body = el('<div>' +
        '<div class="ph-guide-box">在电脑上打开优幕「插件中心 → 局域网配对」，复制生成的两行配对信息（第一行地址、第二行密钥），粘贴到下方即可连接。</div>' +
        '<textarea class="ph-textarea" id="mp-raw" placeholder="在此长按粘贴配对信息，例如：&#10;http://192.168.1.10:18877&#10;访问密钥"></textarea>' +
        '<div class="ph-desc" id="mp-tip" style="min-height:18px">支持直接粘贴两行文本，或单独填写下方地址与密钥</div>' +
        '<div class="ph-field"><label class="ph-label">电脑服务地址</label><input type="text" class="ph-input" id="mp-url" placeholder="http://192.168.x.x:18877" value="' + esc(st.customUrl || "") + '"></div>' +
        '<div class="ph-field"><label class="ph-label">访问密钥</label><input type="text" class="ph-input" id="mp-key" placeholder="粘贴密钥" value="' + esc(st.customKey || "") + '"></div>' +
        '<div class="ph-modal-btns" style="justify-content:space-between"><button type="button" class="ph-btn soft" id="mp-readclip">读取剪贴板</button>' +
        '<div style="display:flex;gap:8px"><button type="button" class="ph-btn ghost" id="mp-cancel">取消</button><button type="button" class="ph-btn primary" id="mp-save">连接并保存</button></div></div></div>');
      var rawEl = body.querySelector("#mp-raw"), urlEl = body.querySelector("#mp-url"), keyEl = body.querySelector("#mp-key"), tipEl = body.querySelector("#mp-tip");
      function applyRaw() {
        var p = parsePairText(rawEl.value);
        if (p.url) urlEl.value = p.url;
        if (p.key) keyEl.value = p.key;
        if (p.url || p.key) tipEl.textContent = "已自动识别并填入地址与密钥";
      }
      rawEl.addEventListener("input", applyRaw);
      body.querySelector("#mp-readclip").onclick = function () {
        function okText(t) { rawEl.value = t || ""; applyRaw(); if (!t) tipEl.textContent = "剪贴板为空，请手动在上方输入框长按粘贴"; }
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(okText, function () { rawEl.focus(); tipEl.textContent = "系统限制自动读取剪贴板，请长按上方输入框手动粘贴"; });
        } else { rawEl.focus(); tipEl.textContent = "请长按上方输入框手动粘贴"; }
      };
      var sh = sheet({ title: "粘贴配对信息", body: body, center: true });
      body.querySelector("#mp-cancel").onclick = function () { sh.close(); };
      body.querySelector("#mp-save").onclick = function () {
        applyRaw();
        var u = urlEl.value.trim(), k = keyEl.value.trim();
        if (!u) { tipEl.textContent = "请填写电脑服务地址"; return; }
        var btn = body.querySelector("#mp-save"); btn.disabled = true; btn.textContent = "正在连接…";
        call("pluginCenter.bridgeConfig", { url: u, key: k, lanEnabled: false }).then(function (s2) {
          return call("pluginCenter.bridgeState");
        }).then(function (s3) {
          sh.close();
          if (alive()) renderBridge(s3);
          Events.fire("tvboxChanged", { fromSwitch: true });
          setTimeout(function () { toast(s3.running ? "已连接电脑红果服务" : "配置已保存，暂时未连上服务，请检查地址与电脑端服务状态"); }, 120);
        }).catch(function (e) {
          btn.disabled = false; btn.textContent = "连接并保存";
          tipEl.textContent = e.message || "保存失败";
        });
      };
    }

    function openPairingModal() {
      call("pluginCenter.bridgeState").then(function (st0) {
        if (st0 && st0.canAutoStart !== false && !st0.lanEnabled) {
          var b0 = el('<div>' +
            '<div class="ph-desc" style="margin-bottom:12px">手机与电脑需连接同一 Wi-Fi。点击下方按钮开启局域网访问并重启本地服务，随后自动生成手机可用的局域网配对信息。</div>' +
            '<div class="ph-modal-btns"><button type="button" class="ph-btn primary" data-a="enableLan">开启局域网访问并生成配对</button></div></div>');
          var sh0 = sheet({ title: "局域网配对手机", body: b0, center: true });
          b0.querySelector('[data-a="enableLan"]').onclick = function () {
            var btn = b0.querySelector('[data-a="enableLan"]'); btn.disabled = true; btn.textContent = "正在开启并重启服务…";
            call("pluginCenter.bridgeConfig", { url: st0.customUrl || "", key: "", lanEnabled: true }).then(function () {
              return call("pluginCenter.bridgeStop");
            }).then(function () {
              return call("pluginCenter.bridgeStart");
            }).then(function () {
              sh0.close();
              setTimeout(openPairingModal, 3500);
            }).catch(function (e) { btn.disabled = false; btn.textContent = "重试开启局域网访问"; });
          };
          return;
        }
        return openPairingInfoModal();
      }).catch(function () { openPairingInfoModal(); });
    }

    function openPairingInfoModal() {
      call("pluginCenter.bridgePairing").then(function (info) {
        var b = el('<div>' +
          '<div class="ph-desc" style="margin-bottom:12px">在安卓手机的「插件中心 → 连接设置」中粘贴下方配对信息，即可连接此电脑上的红果本地服务。</div>' +
          '<div class="ph-label">服务地址（IP 与端口）</div><div class="ph-copy-box">' + esc(info.url) + '</div>' +
          '<div class="ph-label">访问密钥</div><div class="ph-copy-box" style="font-family:monospace">' + esc(info.key) + '</div>' +
          '<div class="ph-modal-btns"><button type="button" class="ph-btn primary" data-a="copy">一键复制配对信息</button></div></div>');
        var sh = sheet({ title: "局域网配对信息", body: b, center: true });
        b.querySelector('[data-a="copy"]').onclick = function () {
          var txt = info.url + "\n" + info.key;
          var done = function () { var cb = b.querySelector('[data-a="copy"]'); cb.textContent = "已复制到剪贴板"; setTimeout(function () { cb.textContent = "一键复制配对信息"; }, 2000); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt, done); });
          else fallbackCopy(txt, done);
        };
      }).catch(function (e) { toast(e.message || "获取失败"); });
    }

    function fallbackCopy(txt, done) {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
        done();
      } catch (_) {}
    }

    function openBridgeConfig(st) {
      st = st || (lastPageData && lastPageData.bridge) || {};
      var isPhone = st.canAutoStart === false;
      var customUrl = st.customUrl || "";
      var customKey = st.customKey || "";
      var lanOn = isPhone ? false : !!st.lanEnabled;
      var guideHtml = '<div class="ph-guide-box"><b style="color:var(--text)">本机直接运行（默认推荐，无需电脑）：</b>启用插件时手机会在本机自动启动红果服务。<br><b style="color:var(--text)">可选：连接其他电脑的服务</b>——电脑与手机连接同一 Wi-Fi，电脑端开启「局域网配对」，再把地址与密钥填到下面保存。保存后优先使用所填服务，点击上方「启动服务」可随时切回本机运行。</div>';
      var lanHtml = isPhone ? '' :
        '<div class="ph-switch-row"><div><div style="font-size:13.5px;font-weight:600;color:var(--text)">允许局域网设备访问本机服务</div>' +
        '<div class="ph-desc">开启后手机端可通过局域网 IP 连接电脑上的桥接服务（重启服务生效）</div></div>' +
        '<button type="button" class="ph-switch' + (lanOn ? " on" : "") + '" id="bc-lan" aria-label="允许局域网访问"></button></div>';
      var body = el('<div>' + guideHtml + lanHtml +
        '<div class="ph-field"><label class="ph-label">粘贴两行配对信息（可选，粘贴后自动拆分）</label>' +
        '<textarea class="ph-textarea" id="bc-pairraw" placeholder="第一行：http://电脑局域网IP:端口&#10;第二行：访问密钥"></textarea></div>' +
        '<div class="ph-field"><label class="ph-label">服务地址</label>' +
        '<input type="text" class="ph-input" id="bc-url" placeholder="' + (isPhone ? "http://192.168.x.x:18877" : "留空则使用本机自动服务") + '" value="' + esc(customUrl) + '"></div>' +
        '<div class="ph-field"><label class="ph-label">访问密钥</label>' +
        '<input type="text" class="ph-input" id="bc-key" placeholder="粘贴配对信息时自动填入密钥" value="' + esc(customKey) + '"></div>' +
        '<div class="ph-desc" id="bc-err" style="min-height:18px;color:#ef5350"></div>' +
        '<div class="ph-modal-btns" style="justify-content:space-between">' +
        '<button type="button" class="ph-btn ghost" id="bc-reset">恢复本机自动运行</button>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="ph-btn primary" id="bc-save">保存并连接</button></div></div></div>');
      var lanBtn = body.querySelector("#bc-lan");
      if (lanBtn) lanBtn.onclick = function () { lanOn = !lanOn; lanBtn.classList.toggle("on", lanOn); };
      var urlInput = body.querySelector("#bc-url"), keyInput = body.querySelector("#bc-key"), pairRaw = body.querySelector("#bc-pairraw"), errEl = body.querySelector("#bc-err");
      function applyPairRaw() {
        var p = parsePairText(pairRaw.value);
        if (p.url) urlInput.value = p.url;
        if (p.key) keyInput.value = p.key;
      }
      pairRaw.addEventListener("input", applyPairRaw);
      var clipBtn = body.querySelector("#bc-clip");
      if (clipBtn) clipBtn.onclick = function () {
        var done = function (t) { pairRaw.value = t || ""; applyPairRaw(); };
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(done, function () { pairRaw.focus(); errEl.textContent = "请长按上方文本框手动粘贴"; });
        } else { pairRaw.focus(); errEl.textContent = "请长按上方文本框手动粘贴"; }
      };
      var sh = sheet({ title: isPhone ? "连接电脑服务" : "桥接服务连接设置", body: body, center: true });
      body.querySelector("#bc-save").onclick = function () {
        applyPairRaw();
        var u = urlInput.value.trim(), k = keyInput.value.trim();
        if (isPhone && u && !/^https?:\/\//i.test(u)) { errEl.textContent = "地址需以 http:// 开头"; return; }
        var btn = body.querySelector("#bc-save"); btn.disabled = true; btn.textContent = "正在连接…";
        call("pluginCenter.bridgeConfig", { url: u, key: k, lanEnabled: lanOn })
          .then(function () { return call("pluginCenter.bridgeState"); })
          .then(function (s2) {
            sh.close();
            if (alive()) renderBridge(s2);
            loadList(false);
            setTimeout(function () { toast(s2.running ? "已连接红果服务" : "设置已保存（暂未探测到在线服务，可稍后点测试连接）"); }, 120);
          }).catch(function (e) { btn.disabled = false; btn.textContent = "保存并连接"; errEl.textContent = e.message || "保存失败"; });
      };
      var resetBtn = body.querySelector("#bc-reset");
      if (resetBtn) resetBtn.onclick = function () {
        call("pluginCenter.bridgeConfig", { url: "", key: "", lanEnabled: lanOn })
          .then(function (s2) { sh.close(); if (alive()) renderBridge(s2); }).catch(function () {});
      };
    }

    function progressHtml(p) {
      var t = p.task || {};
      var st = t.status || "idle";
      if (st === "downloading" || st === "paused") {
        var pct = t.progress >= 0 ? Number(t.progress).toFixed(1) + "%" : (t.total < 0 ? "下载中" : "0%");
        var w = t.progress >= 0 ? Math.max(2, Math.min(100, t.progress)) : 8;
        var statsRight = st === "paused" ? "已暂停" : fmtSpeed(t.speedBps);
        var btns = st === "paused"
          ? '<button type="button" class="ph-btn primary sm" data-pact="resume">继续下载</button><button type="button" class="ph-btn ghost sm" data-pact="cancel">取消</button>'
          : '<button type="button" class="ph-btn soft sm" data-pact="pause">暂停</button><button type="button" class="ph-btn ghost sm" data-pact="cancel">取消下载</button>';
        return '<div class="ph-actions" style="border-top:none;padding-top:8px;margin-top:10px"><div class="ph-progress-box">' +
          '<div class="ph-bar-track"><div class="ph-bar-fill" style="width:' + w + '%"></div></div>' +
          '<div class="ph-prog-stats"><span>' + pct + ' · ' + fmtBytes(t.downloaded) + (t.total > 0 ? ' / ' + fmtBytes(t.total) : "") + '</span><span>' + esc(statsRight) + '</span></div></div>' +
          '<div style="display:flex;gap:8px;width:100%;margin-top:8px;flex-wrap:wrap">' + btns + '</div></div>';
      }
      if (st === "installing") {
        return '<div class="ph-actions" style="border-top:none;padding-top:8px;margin-top:10px"><div class="ph-progress-box">' +
          '<div class="ph-state-line"><span class="ph-dot busy"></span><span>下载完成，正在安装并配置专属数据服务…</span></div></div></div>';
      }
      if (st === "error") {
        return '<div class="ph-actions" style="border-top:none;padding-top:8px;margin-top:10px"><div class="ph-state-line" style="color:#ef5350"><span>下载失败：' + esc(t.error || "未知错误") + '</span></div>' +
          '<button type="button" class="ph-btn primary sm" data-pact="resume">重新下载</button></div>';
      }
      return "";
    }

    function cardHtml(p) {
      var st = (p.task && p.task.status) || "idle";
      var busy = st === "downloading" || st === "paused" || st === "installing" || st === "queued";
      var titleEsc = esc(p.title || "插件");
      var tags = '<span class="ph-ver">v' + esc((p.installed && p.localVersion ? p.localVersion : p.version) || "1.1.0") + '</span>';
      if (p.exclusive) tags += '<span class="ph-tag ex">优幕专属</span>';
      if (p.updateAvailable) tags += '<span class="ph-tag upd">可更新</span>';
      if (p.active) tags += '<span class="ph-tag use">使用中</span>';

      var bodyHtml = "";
      if (busy || st === "error") {
        bodyHtml = progressHtml(p);
        if (st !== "error" && st !== "installing") bodyHtml = '<div class="ph-state-line" style="margin-top:8px;color:var(--text3)">' + (p.installed ? "本地已安装 v" + esc(p.localVersion) : "首次安装") + '</div>' + bodyHtml;
        else if (st === "installing") bodyHtml = '<div class="ph-state-line" style="margin-top:8px;color:var(--text3)">安装完成后将自动启用并准备本地服务</div>' + bodyHtml;
      } else {
        var mainBtns = "";
        var mainRow = "", subRow = "";
        if (!p.installed) {
          mainRow = '<button type="button" class="ph-btn primary grow" data-pact="download">下载插件</button>';
        } else if (p.active) {
          mainRow = '<button type="button" class="ph-btn primary grow" data-pact="goHome">进入首页</button><button type="button" class="ph-btn ghost" data-pact="deactivate">停用恢复源</button>';
        } else {
          mainRow = '<button type="button" class="ph-btn primary grow" data-pact="activate">启用并使用</button>';
          if (p.updateAvailable) mainRow += '<button type="button" class="ph-btn warn" data-pact="download">更新</button>';
        }
        bodyHtml = '<div class="ph-actions" style="display:block">' + '<div class="ph-main-row">' + mainRow + '</div>' +
          '<div class="ph-sub-actions"><span class="ph-local-ver">' + (p.installed ? ('本地 v' + esc(p.localVersion || p.version || "1.0.0") + (p.updateAvailable ? ' · 有新版本 v' + esc(p.version) : '')) : '尚未安装') + '</span>' +
          '<span class="ph-sub-right">' +
          (p.installed ? '<button type="button" class="ph-btn ph-uninstall-btn" data-pact="uninstall" title="卸载此插件">' + trashSmallSvg() + '<span>卸载插件</span></button>' : '') +
          '<button type="button" class="ph-menu-btn" data-pact="menu" aria-label="更多操作">⋮</button></span></div></div>';
      }

      return '<div class="ph-card" data-card-key="' + esc(p.key) + '">' +
        '<div class="ph-card-head"><div class="ph-badge">' + esc((p.title || "插").slice(0, 1)) + '</div>' +
        '<div class="ph-head-main"><div class="ph-title-row"><span class="ph-title">' + titleEsc + '</span>' + tags + '</div>' +
        '<div class="ph-desc">' + esc(p.desc || "优幕专属视频源插件") + '</div></div>' +
        '</div><div class="ph-card-foot">' + bodyHtml + '</div></div>';
    }

    function bindCardActions(cardEl, p) {
      cardEl.querySelectorAll("[data-pact]").forEach(function (btn) {
        btn.onclick = function (e) {
          e.stopPropagation();
          var act = btn.getAttribute("data-pact");
          if (act === "menu") { openCardMenu(btn, p); return; }
          if (act === "download") { call("pluginCenter.download", { key: p.key, activate: true }); p.task = { status: "queued", progress: 0, downloaded: 0, total: -1, speedBps: 0 }; refreshOneCard(p); return; }
          if (act === "pause") { call("pluginCenter.pause", { key: p.key }); return; }
          if (act === "resume") { call("pluginCenter.resume", { key: p.key }); return; }
          if (act === "cancel") { call("pluginCenter.cancel", { key: p.key }); return; }
          if (act === "activate") {
            btn.disabled = true; btn.textContent = "正在启用…";
            launchPluginWithService(function () { return call("pluginCenter.activate", { moduleId: p.moduleId || "hongguo" }); }, p.title || "插件");
            return;
          }
          if (act === "uninstall") {
            confirmUninstall(p);
            return;
          }
          if (act === "deactivate") { doDeactivatePlugin(btn); return; }
          if (act === "goHome") { try { Settings.set("cat:hongguo", ""); } catch (_) {} Router.reset("home", { category: "" }); return; }
        };
      });
    }

    function openCardMenu(anchor, p) {
      var list = el('<div style="min-width:210px;padding:4px"></div>');
      function item(label, cls, fn) {
        var b = el('<button type="button" class="ph-menu-item ' + (cls || "") + '">' + esc(label) + '</button>');
        b.onclick = function () { sh.close(); fn(); };
        list.appendChild(b);
      }
      if (p.installed && !p.active) item("启用并使用此插件", "", function () { launchPluginWithService(function () { return call("pluginCenter.activate", { moduleId: p.moduleId || "hongguo" }); }, p.title); });
      if (p.installed) item(p.updateAvailable ? "下载更新 (v" + p.version + ")" : "重新下载安装", "", function () { call("pluginCenter.download", { key: p.key, activate: false }); });
      if (p.active) item("停用并恢复原视频源", "", function () { doDeactivatePlugin(null); });
      if (p.installed) item("卸载此插件", "danger", function () { confirmUninstall(p); });
      item("导入本地插件 ZIP", "", function () { importLocalZip(); });
      var sh = sheet({ body: list, menuAnchor: anchor, menuWidth: 236 });
    }

    function confirmUninstall(p) {
      var isAct = !!p.active;
      var cb = el('<div>' +
        '<div style="font-size:13.5px;line-height:1.7;color:var(--text);margin-bottom:6px">确定卸载「<b>' + esc(p.title || "此插件") + '</b>」吗？</div>' +
        '<div class="ph-desc">' + (isAct ? '该插件当前正在使用。卸载后会<b style="color:#ef5350">自动停止本地桥接服务并恢复你原来的视频源</b>，然后删除本地插件文件。' : '卸载将删除本地插件文件，不影响你已经保存的历史记录与收藏。') + '</div>' +
        '<div class="ph-modal-btns"><button type="button" class="ph-btn ghost" data-a="no">取消</button><button type="button" class="ph-btn danger-solid" data-a="yes">确认卸载</button></div></div>');
      var dsh = sheet({ title: "卸载插件确认", body: cb, center: true });
      cb.querySelector('[data-a="no"]').onclick = function () { dsh.close(); };
      cb.querySelector('[data-a="yes"]').onclick = function () {
        var yesBtn = cb.querySelector('[data-a="yes"]');
        yesBtn.disabled = true; yesBtn.textContent = "正在卸载…";
        call("pluginCenter.uninstall", { key: p.key, moduleId: p.moduleId || "hongguo" }).then(function (res) {
          var wasCurPlugin = res && res.moduleId && (Settings.get("currentSource", "") === res.moduleId || isAct);
          if (wasCurPlugin || (res && res.moduleId && Settings.get("activePluginId", "") === res.moduleId)) {
            applyPluginRestored((res && typeof res.restoredSource === "string") ? res.restoredSource : "", { force: true });
          }
          dsh.close();
          loadList(true);
          Events.fire("tvboxChanged", { fromSwitch: true });
          setTimeout(function () { toast("插件已卸载" + (wasCurPlugin ? "，已恢复原视频源" : "")); }, 120);
        }).catch(function (e) {
          yesBtn.disabled = false; yesBtn.textContent = "确认卸载";
          toast(e.message || "卸载失败");
        });
      };
    }

    function launchPluginWithService(activateFn, title) {
      var body = el('<div style="padding:10px 4px 14px"><div class="ph-spin-ring"></div>' +
        '<div class="ph-launch-title">正在准备「' + esc(title || "红果短剧") + '」运行服务</div>' +
        '<div class="ph-launch-sub" id="lp-sub">正在安装专属适配器并拉起本地服务…</div></div>');
      var sh = sheet({ title: "启动插件服务", body: body, center: true, dismissable: false });
      var sub = body.querySelector("#lp-sub");
      var done = false, timer = 0;
      function finish(goHome) {
        if (done) return; done = true;
        clearInterval(timer);
        rebuildSourcePages(Settings.get("currentSource", ""), true);
        sh.close();
        if (goHome) Router.reset("home", { category: "" });
        if (alive()) loadList(true);
      }
      activateFn().then(function () {
        if (done) return;
        if (sub) sub.textContent = "插件已启用，正在启动本地桥接服务并检测连接…";
        var tries = 0;
        timer = setInterval(function () {
          if (done) { clearInterval(timer); return; }
          tries++;
          call("pluginCenter.bridgeState").then(function (st) {
            if (done) return;
            if (st && st.running) {
              if (sub) sub.textContent = "服务已就绪，正在进入首页…";
              setTimeout(function () { finish(true); }, 350);
            } else if (tries >= 22) {
              if (sub) sub.textContent = "服务仍在后台准备，已为你进入首页，稍后自动加载…";
              setTimeout(function () { finish(true); }, 600);
            }
          }).catch(function () { if (tries >= 22) finish(true); });
        }, 1000);
      }).catch(function (e) {
        if (done) return;
        clearInterval(timer);
        done = true;
        setTimeout(function () { sh.close(); toast(e.message || "启用失败"); if (alive()) loadList(false); }, 60);
      });
    }

    function refreshOneCard(p) {
      if (!alive()) return;
      var old = listEl.querySelector('[data-card-key="' + p.key + '"]');
      var tmp = el(cardHtml(p));
      if (old) old.replaceWith(tmp); else listEl.appendChild(tmp);
      bindCardActions(tmp, p);
    }

    function renderCards(data) {
      var plugins = data.plugins || [];
      if (!plugins.length) {
        listEl.innerHTML = '<div class="ph-card" style="grid-column:1/-1;text-align:center;color:var(--text3);padding:34px 16px">当前暂无在线插件</div>';
        return;
      }
      listEl.innerHTML = "";
      plugins.forEach(function (p) { refreshOneCard(p); });
    }

    function loadList(force) {
      return call("pluginCenter.list", { force: !!force }).then(function (data) {
        if (!alive()) return;
        lastPageData = data;
        try { renderHero(data); } catch (_) {}
        try { renderBridge(data.bridge); } catch (_) {}
        renderCards(data);
        var mt = root.querySelector("#ph-mode-tag");
        if (mt) mt.textContent = data.offline ? "离线缓存" : (data.title || "在线插件");
      }).catch(function (e) {
        if (!alive()) return;
        listEl.innerHTML = "";
        listEl.appendChild(errorView("插件中心加载失败：" + (e.message || "网络错误"), function () { reload(true); }));
      });
    }
    function reload(force) {
      listEl.innerHTML = '<div class="ph-sk"></div><div class="ph-sk"></div>';
      loadList(force);
    }

    function importLocalZip() {
      pickFile(".zip,application/zip,application/x-zip-compressed", false, {}).then(function (f) {
        if (!f || !f.base64) return;
        var body = el('<div style="padding:6px 0 2px;text-align:center;color:var(--text2);font-size:13px">正在安装本地插件包并合并专属运行组件…</div>');
        var sh = sheet({ title: "安装本地插件", body: body, center: true });
        call("pluginCenter.installLocal", { base64: f.base64, name: f.name || "plugin.zip" }).then(function () {
          sh.close();
          Settings.set("activePluginId", "hongguo");
          Settings.set("currentSource", "hongguo");
          try { window.HomeStartupSnapshot = null; } catch (_) {}
          loadList(true);
        }).catch(function (e) {
          sh.close();
          toast(e.message || "插件安装失败");
        });
      }).catch(function () {});
    }

    var backBtn = root.querySelector("#ph-back");
    if (backBtn) backBtn.onclick = function () { try { Router.back(); } catch (_) { try { Router.reset("settings"); } catch (__) {} } };
    root.querySelector("#ph-import").onclick = importLocalZip;
    root.querySelector("#ph-refresh").onclick = function () { reload(true); };
    root.querySelector("#ph-check-upd").onclick = function () { PluginHub.checkUpdates(true); };

    // Live download progress updates (in-place card replacement, zero full-page re-render).
    function onDl(ev) {
      if (!alive()) return;
      if (!ev || !ev.key) return;
      var cardEl = listEl.querySelector('[data-card-key="' + ev.key + '"]');
      if (!cardEl) { return; }
      // Find model in lastPageData to update just its task state.
      var found = null;
      (lastPageData && lastPageData.plugins || []).forEach(function (p) { if (p.key === ev.key) found = p; });
      if (!found) {
        // New local import or external task — refresh list lazily.
        loadList(false);
        return;
      }
      found.task = {
        status: ev.status, downloaded: ev.downloaded, total: ev.total,
        progress: ev.progress, speedBps: ev.speedBps, error: ev.error
      };
      if (ev.status === "done" || ev.status === "cancelled") {
        call("pluginCenter.list", { force: false }).then(function (data) {
          if (!alive()) return;
          lastPageData = data;
          renderHero(data); renderBridge(data.bridge); renderCards(data);
        });
        return;
      }
      refreshOneCard(found);
    }
    Events.on("pluginDownload", onDl);
    Events.on("hongguoBridge", function (st) {
      if (!alive() || !st) return;
      var prevRunning = lastPageData && lastPageData.bridge && lastPageData.bridge.running;
      if (lastPageData) lastPageData.bridge = st;
      // Avoid resetting buttons while user hovers/operates menu inside bridge card
      if (!bridgeEl.contains(document.activeElement) || bridgeEl.querySelector("input")) renderBridge(st);
      else if (prevRunning !== st.running) renderBridge(st);
    });
    Events.on("pluginActivated", function () {
      if (alive()) loadList(false);
    });

    window.__phReloadList = function (force) { if (alive()) return loadList(force); return Promise.resolve(); };
    loadList(false);
  };

  /* -------------------- Global Plugin Update Prompt -------------------- */
  var updateModalBusy = false;
  PluginHub.checkUpdates = function (manual) {
    call("pluginCenter.updates").then(function (res) {
      var list = (res && res.updates) || [];
      if (!manual) list = list.filter(function (u) { return u.active; });
      if (!list.length) {
        if (manual) toast("当前插件均已是最新版本");
        return;
      }
      if (!manual) {
        var fresh = list.filter(function (u) {
          var tag = u.key + "@" + u.version;
          try { return !sessionStorage.getItem("phUpdShown:" + tag); } catch (_) { return true; }
        });
        if (!fresh.length) return;
        fresh.forEach(function (u) { try { sessionStorage.setItem("phUpdShown:" + u.key + "@" + u.version, "1"); } catch (_) {} });
        list = fresh;
      }
      showUpdateModal(list);
    }).catch(function (e) { if (manual) toast(e.message || "检查更新失败"); });
  };

  function showUpdateModal(items) {
    injectStyle();
    var body = el('<div class="ph-up-wrap"></div>');
    var sh = sheet({ title: "插件有新版本可用", body: body, center: true, onClose: function () { updateModalBusy = false; } });

    function renderInitial() {
      var html = '<div class="ph-desc" style="margin-bottom:13px;font-size:13px;color:var(--text2)">检测到以下插件发布了新版本，点击更新后将自动下载并启用。</div>';
      items.forEach(function (u) {
        html += '<div class="ph-up-item"><div style="min-width:0;flex:1"><div class="ph-title-row"><span class="ph-title">' + esc(u.title) + '</span>' +
          '<span class="ph-ver">v' + esc(u.localVersion) + ' → v' + esc(u.version) + '</span></div>' +
          '<div class="ph-desc">' + esc(u.desc || "") + '</div></div>' +
          '<span class="ph-tag upd" style="flex-shrink:0">新版本</span></div>';
      });
      html += '<div class="ph-modal-btns"><button type="button" class="ph-btn ghost" id="up-later">暂不更新</button>' +
        '<button type="button" class="ph-btn primary" id="up-now">立即更新 (' + items.length + ')</button></div>';
      body.innerHTML = html;
      body.querySelector("#up-later").onclick = function () { sh.close(); };
      body.querySelector("#up-now").onclick = startUpdate;
    }

    var states = {};
    function startUpdate() {
      updateModalBusy = true;
      var html = '<div class="ph-desc" style="margin-bottom:12px;color:var(--text2)">正在下载并安装插件更新，请稍候…</div>';
      items.forEach(function (u) {
        states[u.key] = "downloading";
        html += '<div class="ph-card" data-ur="' + esc(u.key) + '" style="margin-bottom:10px;padding:13px"><div class="ph-title" style="font-size:13.5px">' + esc(u.title) + '</div><div class="u-prog"></div></div>';
      });
      body.innerHTML = html;
      items.forEach(function (u) {
        paintUpdateRow(u.key);
        call("pluginCenter.download", { key: u.key, activate: true }).catch(function (e) {
          states[u.key] = "error"; states[u.key + ":err"] = e.message || "更新失败"; paintUpdateRow(u.key);
        });
      });
    }

    function paintUpdateRow(key) {
      var box = body.querySelector('[data-ur="' + key + '"]');
      if (!box || !box.isConnected) return;
      var prog = box.querySelector(".u-prog");
      var s = states[key];
      if (s === "done") { prog.innerHTML = '<div class="ph-state-line" style="margin-top:8px;color:#18b26b"><span class="ph-dot on"></span><span>更新完成，已自动启用新版本</span></div>'; return; }
      if (s === "error") {
        prog.innerHTML = '<div class="ph-state-line" style="margin-top:8px;color:#ef5350"><span>' + esc(states[key + ":err"] || "更新失败") + '</span></div><div style="margin-top:8px"><button type="button" class="ph-btn primary sm" data-re="1">重试</button></div>';
        prog.querySelector("[data-re]").onclick = function () { states[key] = "downloading"; paintUpdateRow(key); call("pluginCenter.download", { key: key, activate: true }); };
        return;
      }
      var d = states[key + ":d"] || 0, tot = states[key + ":t"] || -1, spd = states[key + ":s"] || 0, pr = states[key + ":p"];
      var stTxt = s === "paused" ? "已暂停" : s === "installing" ? "正在安装…" : fmtSpeed(spd);
      var pct = pr >= 0 ? (Number(pr).toFixed(1) + "% · ") : "";
      prog.innerHTML = '<div class="ph-bar-track" style="margin-top:10px"><div class="ph-bar-fill" style="width:' + (pr >= 0 ? Math.max(3, pr) : 6) + '%"></div></div>' +
        '<div class="ph-prog-stats"><span>' + pct + fmtBytes(d) + (tot > 0 ? " / " + fmtBytes(tot) : "") + '</span><span>' + esc(stTxt) + '</span></div>';
    }

    Events.on("pluginDownload", function (ev) {
      if (!body.isConnected || !ev || states[ev.key] === undefined || states[ev.key] === "done") return;
      var map = { downloading: "downloading", paused: "paused", installing: "installing", done: "done", cancelled: "cancelled", error: "error" };
      states[ev.key] = map[ev.status] || "downloading";
      states[ev.key + ":d"] = ev.downloaded; states[ev.key + ":t"] = ev.total;
      states[ev.key + ":s"] = ev.speedBps; states[ev.key + ":p"] = ev.progress;
      states[ev.key + ":err"] = ev.error || "下载中断";
      if (ev.status === "error" || ev.status === "cancelled") states[ev.key] = "error";
      paintUpdateRow(ev.key);
      var allDone = items.every(function (u) { return states[u.key] === "done"; });
      if (allDone) {
        var btnRow = body.querySelector(".ph-modal-btns");
        if (!btnRow) {
          var r = el('<div class="ph-modal-btns"><button type="button" class="ph-btn ghost" id="up-close">关闭</button><button type="button" class="ph-btn primary" id="up-go">立即体验</button></div>');
          body.appendChild(r);
          r.querySelector("#up-close").onclick = function () { sh.close(); };
          r.querySelector("#up-go").onclick = function () { sh.close(); Router.reset("home"); };
        }
        body.querySelector(".ph-desc").textContent = "全部插件已更新到最新版本并启用。";
      }
    });

    renderInitial();
  };

  /* -------------------- Category / Rank Takeover View -------------------- */
  PluginHub.renderCategory = function (root, params) {
    injectStyle();
    var mid = PluginHub.activeModuleId();
    if (!mid) return false;
    root.__alive = true;
    root.classList.add("category-page");
    root.style.display = "flex";
    root.style.flexDirection = "column";
    var title = mid === "hongguo" ? "红果短剧" : mid;

    root.innerHTML =
      '<div class="topbar"><span class="topbar-title">分类</span><span class="sp"></span><span class="phg-topbar-sub" style="margin-right:12px">' + esc(title) + '</span></div>' +
      '<div class="phg-main-tabs"><div class="phg-seg" role="tablist">' +
      '<button type="button" data-m="cat" class="on">分类</button>' +
      '<button type="button" data-m="rank" class="on2">榜单</button></div></div>' +
      '<div class="phg-chips" id="phg-chips"></div>' +
      '<div class="phg-filters" id="phg-filters"></div>' +
      '<div class="phg-grid-wrap" id="phg-wrap"><div class="card-grid phg-grid" id="phg-grid"></div>' +
      '<div class="phg-more" id="phg-more"></div></div>';

    var st = {
      mode: "cat", cats: [], cat: "", filters: {}, rankList: [], rankCat: "",
      page: 1, items: [], hasMore: false, loading: false, req: 0
    };

    function topCats() {
      return st.cats.filter(function (c) { return !c.parentId; });
    }

    function drawChips() {
      var box = root.querySelector("#phg-chips");
      box.innerHTML = "";
      if (st.mode === "cat") {
        var arr = topCats().filter(function (c) { return c.id !== "rank"; });
        arr.forEach(function (c) {
          var b = el('<button type="button" class="phg-chip' + (String(c.id) === String(st.cat) ? " on" : "") + '">' + esc(c.name) + '</button>');
          b.onclick = function () {
            if (String(st.cat) === String(c.id)) return;
            st.cat = String(c.id); st.filters = {}; st.page = 1; st.items = [];
            drawChips(); drawFilters(); load(true);
          };
          box.appendChild(b);
        });
      } else {
        var rl = st.rankList;
        rl.forEach(function (c) {
          var b = el('<button type="button" class="phg-chip' + (String(c.id) === String(st.rankCat) ? " on" : "") + '">' + esc(c.name) + '</button>');
          b.onclick = function () {
            st.rankCat = String(c.id); st.page = 1; st.items = [];
            drawChips(); drawFilters(); load(true);
          };
          box.appendChild(b);
        });
      }
    }

    function drawFilters() {
      var host = root.querySelector("#phg-filters");
      host.innerHTML = "";
      if (st.mode !== "cat") return;
      var cur = st.cats.find(function (c) { return String(c.id) === String(st.cat); });
      var groups = (cur && cur.filters) || [];
      groups.forEach(function (g) {
        var row = el('<div class="phg-frow"><span class="phg-flabel">' + esc(g.name || g.key) + '</span></div>');
        var allB = el('<button type="button" class="phg-chip' + (!st.filters[g.key] ? " on" : "") + '" style="padding:4px 10px;font-size:11.5px">全部</button>');
        allB.onclick = function () { delete st.filters[g.key]; afterFilter(); };
        row.appendChild(allB);
        (g.options || []).forEach(function (o) {
          var val = o.value !== undefined ? o.value : o;
          var lab = o.label || o.name || o;
          var b = el('<button type="button" class="phg-chip' + (String(st.filters[g.key] || "") === String(val) ? " on" : "") + '" style="padding:4px 10px;font-size:11.5px">' + esc(lab) + '</button>');
          b.onclick = function () { st.filters[g.key] = val; afterFilter(); };
          row.appendChild(b);
        });
        host.appendChild(row);
      });
      function afterFilter() { st.page = 1; st.items = []; drawFilters(); load(true); }
    }

    function load(reset) {
      if (st.loading) return;
      if (!reset && !st.hasMore) return;
      st.loading = true;
      var myReq = ++st.req;
      var category = st.mode === "rank" ? (st.rankCat || "rank") : st.cat;
      var moreEl = root.querySelector("#phg-more");
      if (reset) {
        st.page = 1; st.items = [];
        var g0 = root.querySelector("#phg-grid");
        g0.innerHTML = "";
        for (var i = 0; i < 9; i++) g0.appendChild(el('<div class="ph-sk" style="height:230px"></div>'));
        moreEl.innerHTML = "";
      } else {
        moreEl.innerHTML = '<span class="ph-desc">正在加载更多…</span>';
      }
      call("source.catalog", { source: mid, page: st.page, category: category, filters: st.filters || {} }).then(function (res) {
        if (!root.__alive || myReq !== st.req) return;
        st.loading = false;
        var items = (res && (res.items || res.list)) || (Array.isArray(res) ? res : []);
        var hm = res && res.hasMore !== undefined ? !!res.hasMore : items.length > 0;
        st.hasMore = hm;
        var g = root.querySelector("#phg-grid");
        if (reset) g.innerHTML = "";
        if (reset && !items.length) {
          g.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:36px 12px;color:var(--text3)">暂无该分类数据，可尝试切换其它分类或重试</div>';
        } else {
          items.forEach(function (d) { g.appendChild(dramaCard(d, mid)); });
        }
        st.items = st.items.concat(items);
        if (st.hasMore) {
          st.page += 1;
          moreEl.innerHTML = "";
          var mb = el('<button type="button" class="ph-btn soft sm">加载更多</button>');
          mb.onclick = function () { load(false); };
          moreEl.appendChild(mb);
          // Also auto-load on scroll to bottom
          if (!root.querySelector("#phg-wrap").dataset.autoBound) {
            var wrap = root.querySelector("#phg-wrap");
            wrap.dataset.autoBound = "1";
            wrap.addEventListener("scroll", function () {
              if (st.loading || !st.hasMore) return;
              if (wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 160) load(false);
            }, { passive: true });
          }
        } else {
          moreEl.innerHTML = '<span class="ph-desc">已加载全部内容</span>';
        }
      }).catch(function (e) {
        if (!root.__alive || myReq !== st.req) return;
        st.loading = false;
        var g = root.querySelector("#phg-grid");
        if (!st.items.length) {
          g.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:32px 14px"><div class="ph-desc" style="margin-bottom:12px">加载失败：' + esc(e.message || "网络错误") + '</div></div>';
          var rb = el('<button type="button" class="ph-btn primary sm">点击重试</button>');
          rb.style.margin = "0 auto";
          rb.style.display = "flex";
          rb.onclick = function () { load(true); };
          g.querySelector("div").appendChild(rb);
        }
        moreEl.innerHTML = "";
      });
    }

    root.querySelectorAll(".phg-seg button").forEach(function (b) {
      b.onclick = function () {
        var m = b.getAttribute("data-m");
        if (m === st.mode) return;
        st.mode = m;
        root.querySelectorAll(".phg-seg button").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-m") === m); });
        drawChips(); drawFilters(); load(true);
      };
    });

    call("source.categories", { source: mid, force: false }).then(function (cats) {
      if (!root.__alive) return;
      var arr = Array.isArray(cats) ? cats : (cats && cats.items) || [];
      st.cats = arr;
      st.rankList = arr.filter(function (c) { return c.parentId === "rank" || String(c.id).indexOf("rank:") === 0; });
      if (!st.rankList.length) st.rankList = [{ id: "rank", name: "热播榜" }];
      st.rankCat = String(st.rankList[0].id);
      var tops = topCats().filter(function (c) { return c.id !== "rank"; });
      st.cat = tops.length ? String(tops[0].id) : "";
      drawChips(); drawFilters(); load(true);
    }).catch(function (e) {
      if (!root.__alive) return;
      root.querySelector("#phg-grid").innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--text3)">分类加载失败：' + esc(e.message || "") + '</div>';
    });
    return true;
  };

  /* -------------------- Global Lifecycle Events -------------------- */
  Events.on("pluginActivated", function (d) {
    d = d || {};
    var mid = d.moduleId || "";
    try {
      if (mid) {
        try { Settings.data.activePluginId = mid; Settings.data.currentSource = mid; } catch (_) {}
        if (document && document.body) document.body.classList.toggle("plugin-active", true);
        if (d.autoRestored) {
          // 重启自动恢复：首页本身已按持久化的 currentSource 在加载该插件，不再清空缓存二次重建。
          return;
        }
        try { Settings.set("activePluginId", mid); Settings.set("currentSource", mid); } catch (_) {}
        rebuildSourcePages(mid, true);
      } else {
        applyPluginRestored(typeof d.restoredSource === "string" ? d.restoredSource : (Settings.get("currentSource", "") || ""));
      }
      Events.fire("homeSoftDirty", {});
      Events.fire("tvboxChanged", { fromSwitch: true });
    } catch (_) {}
  });

  /* __initPluginBodyClass */ try { if (document && document.body) document.body.classList.toggle("plugin-active", PluginHub.isPluginActive()); } catch (_) {}
  /* __wrapHomeForPluginClass */
  (function () {
    if (window.Pages && typeof Pages.home === "function" && !Pages.home.__pluginWrapped) {
      var origHome = Pages.home;
      var wrappedHome = function (root, params) {
        var active = PluginHub.isPluginActive();
        try { if (document && document.body) document.body.classList.toggle("plugin-active", !!active); } catch (_) {}
        // 保留 HomeStartupSnapshot，重启时先秒显上次首页内容再后台刷新
        return origHome.apply(this, arguments);
      };
      wrappedHome.__pluginWrapped = true;
      Pages.home = wrappedHome;
    }
    // Retry body class once settings cache is fully populated at startup
    var retries = 0;
    var t = setInterval(function () {
      retries++;
      try { if (document && document.body) document.body.classList.toggle("plugin-active", PluginHub.isPluginActive()); } catch (_) {}
      if (retries >= 8 || PluginHub.isPluginActive()) clearInterval(t);
    }, 800);
  })();
  // Startup version check (silent if no update): active plugin newer version triggers the popup.
  setTimeout(function () {
    try { PluginHub.checkUpdates(false); } catch (_) {}
  }, 6000);
})();
