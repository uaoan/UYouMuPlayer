/* UMovie pages */

/* ================= HOME ================= */
var HomeCache = { source: null, cats: null, data: {} };
var HomeStartupSnapshot=null,homeSnapshotTimer=0;
function restoreHomeSnapshot(s){if(s&&s.schema===1&&s.source&&Array.isArray(s.cats)&&Array.isArray(s.items))HomeStartupSnapshot=s;}
function saveHomeSnapshot(data){
  if(data)HomeStartupSnapshot=data;
  if(!HomeStartupSnapshot)return;
  HomeStartupSnapshot.theme=Settings.get("theme","system");HomeStartupSnapshot.appearance=Settings.get("appearance","studio");
  clearTimeout(homeSnapshotTimer);homeSnapshotTimer=setTimeout(function(){call("home.snapshot.save",{snapshot:HomeStartupSnapshot}).catch(function(){});},150);
}
  function restoreMistakenDisabledYouMu() {
    try {
      if (Settings.get("_ymRestoreYoumuEnabledV8", false)) return;
      Settings.set("_ymRestoreYoumuEnabledV8", true);
      call("modules.list").then(function (ls) {
        var jobs = [];
        (ls || []).forEach(function (m) {
          if (!m || m.implicit || m.enabled !== false) return;
          var isTv = (m.badge === "TVBOX") || (window.TvBox && TvBox.isTvBoxSource(m.id)) || /^tvbox[:.]/i.test(m.id || "");
          if (!isTv) jobs.push(call("modules.enable", { id: m.id, enabled: true }).catch(function () {}));
        });
        if (jobs.length) Promise.all(jobs).then(function () { if (window.invalidateSourceHome) window.invalidateSourceHome(); });
      }).catch(function () {});
    } catch (_) {}
  }
  restoreMistakenDisabledYouMu();
function invalidateSourceHome(){
  /* Never destroy a mounted home page or wipe its last rendered cards: batch module downloads run one by one. */
  window.HomeNeedsRefresh = true;
  try { if (window.Events) Events.fire("homeSoftDirty", {}); } catch (_) {}
}

// Modules may export nested categories, explicit parent IDs, or a flat category list.
function homeCategoryModel(input){
  var all=[],known=new Set();
  function add(c,parent){if(!c||typeof c!=="object"||c.id==null)return;var id=String(c.id);if(known.has(id))return;known.add(id);var copy=Object.assign({},c,{id:id});if(parent!==undefined)copy.parentId=parent;all.push(copy);(Array.isArray(c.children)?c.children:[]).forEach(function(x){add(x,id);});}
  (input||[]).forEach(function(c){add(c);});
  if(all.length&&!known.has("")){all.unshift({id:"",name:"推荐"});known.add("");}
  var parentNames={"电影":["动作","喜剧","爱情","科幻","恐怖","剧情","战争","悬疑","犯罪","惊悚","奇幻","冒险","动画电影"],"电视剧":["国产剧","港台剧","日韩剧","海外剧","欧美剧","香港剧","台湾剧","韩国剧","日本剧","泰国剧","大陆剧","美剧","英剧"],"动漫":["国产动漫","日韩动漫","港台动漫","欧美动漫","日本动漫","中国动漫","海外动漫"],"综艺":["大陆综艺","港台综艺","日韩综艺","欧美综艺","国产综艺","海外综艺"]};
  var aliases={"剧集":"电视剧","连续剧":"电视剧","动画":"动漫"},byId=new Map(all.map(function(c){return [c.id,c];})),parents=new Map();
  all.forEach(function(c){var explicit=c.parentId!=null?c.parentId:c.parent_id!=null?c.parent_id:c.parent;var pid=explicit!=null&&typeof explicit!=="object"?String(explicit):null;if(pid!==null&&pid!==c.id&&byId.has(pid)){parents.set(c.id,pid);return;}if(explicit!=null&&String(explicit)!=="")return;var name=String(c.name||"").trim();var parent=all.find(function(x){var n=String(x.name||"").trim(),list=parentNames[aliases[n]||n];return x.id!==c.id&&list&&list.includes(name);});if(parent)parents.set(c.id,parent.id);});
  function top(id){var seen=new Set(),original=id;while(parents.has(id)){if(seen.has(id))return original;seen.add(id);id=parents.get(id);}return id;}
  return {all:all,tabs:all.filter(function(c){return top(c.id)===c.id;}),top:top,children:function(id){return all.filter(function(c){return c.id!==id&&top(c.id)===id;});}};
}

Pages.home = function (root, params, entry) {
  root.classList.add("home-page");
  root.innerHTML =
    '<header class="topbar v3-topbar"><div class="v3-top-row">' +
      '<button type="button" class="v3-src-btn" id="src-chip" aria-label="切换视频源"><span class="v3-src-label" id="src-name">加载中…</span><svg class="v3-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>' +
      '<button type="button" class="v3-search-btn" id="btn-search" aria-label="搜索影视"><span class="v3-s-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span><span class="v3-s-text">搜索影视、剧名、演员</span></button>' +
    '</div></header>' +
    '<div class="catalog-nav v3-cat-bar"><div class="tabs" id="cats"></div></div>' +
    '<div class="home-main-shell">' +
      '<div class="home-feature-wrap" id="home-feature-wrap">' +
        '<section class="home-hero" id="home-hero" hidden aria-label="精选影视推荐"><div class="home-hero-main"><div class="home-hero-stage" id="hero-stage"></div><div class="home-hero-dots" id="hero-dots"></div></div></section>' +
        '<aside class="home-rank-panel" id="home-rank-panel"><div class="rank-panel-head"><span class="rank-title"><i class="rank-flame"></i>热播排行榜</span><span class="rank-badge">实时热榜</span></div><div class="rank-list" id="rank-list"></div></aside>' +
      '</div>' +
      '<div id="catalog-filters" hidden></div>' +
      '<div class="catalog-section-head" id="catalog-head" hidden><div class="catalog-section-title" id="catalog-title">为你推荐</div><div class="catalog-section-right"><span class="catalog-section-meta" id="catalog-meta"></span><button type="button" class="catalog-refresh-btn" id="btn-refresh-home">换一换</button></div></div>' +
      '<div id="catalog"></div>' +
    '</div><button type="button" class="btn home-filter-fab" id="filter-toggle" hidden aria-label="筛选影视">' + icon("tune") + '<span>筛选</span></button>';
  topbarScrollWatch(root);
  if (App.platform === "android") {
    (function setupAndroidStickyHomeTabs() {
      var topBarEl = root.querySelector(".v3-topbar"), catBarEl = root.querySelector(".v3-cat-bar");
      var obs = typeof ResizeObserver !== "undefined" && topBarEl ? new ResizeObserver(syncHomeTopbar) : null;
      var timer = setInterval(function(){ if (!root.isConnected) { cleanup(); return; } syncHomeTopbar(); }, 1200);
      function syncHomeTopbar() {
        if (!root.isConnected) { cleanup(); return; }
        if (!topBarEl || !catBarEl) return;
        var h = Math.round(topBarEl.getBoundingClientRect().height || topBarEl.offsetHeight || 56);
        if (h > 0) root.style.setProperty("--home-topbar-h", h + "px");
        catBarEl.classList.toggle("is-floating", root.scrollTop > 2);
      }
      function cleanup() { clearInterval(timer); if (obs) obs.disconnect(); root.removeEventListener("scroll", syncHomeTopbar); window.removeEventListener("resize", syncHomeTopbar); }
      if (obs) obs.observe(topBarEl);
      root.addEventListener("scroll", syncHomeTopbar, {passive:true});
      window.addEventListener("resize", syncHomeTopbar);
      syncHomeTopbar();
      requestAnimationFrame(syncHomeTopbar);
      setTimeout(syncHomeTopbar, 300);
    })();
  }
  root.querySelector("#btn-search").onclick = function () { Router.push("search"); };
  root.querySelector("#src-chip").onclick = showSourceSheet;

  var rfBtn = root.querySelector("#btn-refresh-home");
  var rfBusy = false, rfPage = 1;
  if (rfBtn) rfBtn.onclick = function () {
    if (rfBusy) return;
    rfBusy = true;
    rfBtn.classList.remove("spinning"); void rfBtn.offsetWidth; rfBtn.classList.add("spinning");
    var prevIds = (state.items || []).slice(0, 12).map(function (x) { return String(x.id); }).join(",");
    rfPage++;
    if (rfPage > 9) rfPage = 2;
    call("source.catalog", { source: state.source, page: rfPage, category: state.cat, filters: state.filters }).then(function (r) {
      var items = (r && (r.items || r.list)) || (Array.isArray(r) ? r : []) || [];
      items = items.slice();
      var nextIds = items.slice(0, 12).map(function (x) { return String(x.id); }).join(",");
      if (!items.length || (nextIds && nextIds === prevIds)) {
        var pool = (state.items || []).slice();
        if (pool.length > 4) { state.items = pool.slice(5).concat(pool.slice(0, 5)); renderGrid(); }
      } else {
        state.items = items;
        state.total = r.total || items.length;
        state.hasMore = items.length > 0;
        renderFilters();
        renderGrid();
        renderHero();
        var stEl = document.getElementById("catalog-meta");
        if (stEl) stEl.textContent = items.length + " 部 · 已换一批(第" + rfPage + "页)";
      }
    }).catch(function (e) {
      var pool = (state.items || []).slice();
      if (pool.length > 3) { state.items = pool.slice(4).concat(pool.slice(0, 4)); renderGrid(); }
      else if (window.toast) toast("换一批失败：" + (e.message || e));
    }).finally(function () { rfBusy = false; rfBtn.classList.remove("spinning"); });
  };


  function homeSourceFailView(detail, retry) {
    var wrap = el('<div class="home-source-error"><div class="home-source-error-art">' + icon("film") + '</div><div class="home-source-error-title">这个数据源没有内容</div><div class="home-source-error-sub"></div><div class="home-source-error-actions"><button type="button" class="btn btn-primary" data-a="retry">' + icon("refresh") + '重试</button><button type="button" class="btn" data-a="switch">' + icon("grid") + '切换数据源</button></div></div>');
    wrap.querySelector(".home-source-error-sub").textContent = detail || "当前视频源加载失败或暂无内容，请重试或切换其他视频源";
    wrap.querySelector('[data-a="retry"]').onclick = function () { if (typeof retry === "function") retry(); };
    wrap.querySelector('[data-a="switch"]').onclick = function () { showSourceSheet(); };
    return wrap;
  }
  var autoFailed=false, model=homeCategoryModel([]), filterTimer=0, filterScrolling=false, filterSheet=null;
    var filterExpansion=Object.create(null), filterContext="", filterWidth=-1;
  var state = {
    source: (params&&params.source)||Settings.get("currentSource", ""),
    switchToken: 0, _manualSwitchAt: 0,
    cats: [], cat: "", filters: {}, filterOpen:true, page: 1, items: [], hasMore: false, loading: false, reqId: 0,
    streamId: 0, streaming: false, _retryTimer: 0, _retryCount: 0
  };
  function isTvSrc(s) { return !!(window.TvBox && TvBox.isTvBoxSource(s || state.source)); }

  /* ---- AVBox-style progressive home for TVBox sources: never block list on categories, never destroy loaded cards ---- */
  function softEvent(name, fn) {
    if (!window.Events || !Events.on) return;
    var wrapped = function (ev) {
      if (!root.__alive) {
        var arr = Events.map[name] || [], i = arr.indexOf(wrapped);
        if (i >= 0) arr.splice(i, 1);
        return;
      }
      try { fn(ev); } catch (e) { console.error(e); }
    };
    Events.on(name, wrapped);
  }
  function applyCatsSoft(items) {
    if (!root.__alive) return;
    var arr = Array.isArray(items) ? items.slice() : [];
    if (!arr.some(function (c) { return String(c && c.id) === ""; })) arr.unshift({ id: "", name: "推荐" });
    state.cats = arr;
    model = homeCategoryModel(state.cats); state.cats = model.all;
    if (state.cat !== "" && !state.cats.some(function (c) { return String(c.id) === String(state.cat); })) {
      /* Keep the current catalog if user is already viewing something; default to "" (推荐) for TVBox. */
      state.cat = "";
    }
    if (state.cat === "") state.filters = state.filters || {};
    var box = root.querySelector("#cats");
    box.replaceChildren();
    model.tabs.forEach(function (c) {
      var t = el('<button class="tab' + (c.id === model.top(state.cat) ? " active" : "") + '">' + esc(c.name) + '</button>');
      t.dataset.category = c.id;
      t.onclick = function () { chooseCategory(c.id, false); };
      box.appendChild(t);
    });
    try { renderFilters(); } catch (_) {}
    if (!state.items.length && !state.loading) loadCatalog(false);
  }
  function scheduleTvRetry(delayMs) {
    clearTimeout(state._retryTimer);
    if (state._retryCount >= 3) return;
    var expectSrc = state.source, myToken = state.switchToken;
    state._retryTimer = setTimeout(function () {
      if (!root.__alive || !isTvSrc() || state.source !== expectSrc || state.switchToken !== myToken) return;
      if (state.items.length || state.loading) return;
      state._retryCount++;
      loadCatalog(true);
    }, delayMs || 3000);
  }
  function mergeMoreItems(incoming) {
    var seen = new Set(state.items.map(function (d) { return String(d.id); })), fresh = [];
    (incoming || []).forEach(function (d) {
      if (!d) return;
      var k = String(d.id);
      if (seen.has(k)) return;
      seen.add(k); fresh.push(d); state.items.push(d);
    });
    if (!fresh.length) return;
    var box = root.querySelector("#catalog");
    var grid = box.querySelector(".card-grid");
    if (!grid) { renderGrid(); return; }
    fresh.forEach(function (d) { grid.appendChild(dramaCard(d, state.source)); });
    if (state._more) feedStatus(state._more, state.hasMore ? "more" : "loading", state.hasMore ? "上拉加载更多" : "首批已显示，其余源后台继续加载…", state.hasMore ? 0 : 1);
  }
  softEvent("tvboxCatalogMore", function (ev) {
    if (!ev || !state.streamId || ev.streamId !== state.streamId || ev.source !== state.source) return;
    mergeMoreItems(ev.items || []);
    if (state.items.length) HomeCache.data[catalogKey()] = { items: state.items, page: state.page, hasMore: state.hasMore };
  });
  softEvent("tvboxCatalogDone", function (ev) {
    if (!ev || !state.streamId || ev.streamId !== state.streamId || ev.source !== state.source) return;
    state.streaming = false; state.hasMore = !!ev.hasMore;
    mergeMoreItems(ev.items || []);
    HomeCache.data[catalogKey()] = { items: state.items, page: state.page, hasMore: state.hasMore };
    if (state._more) feedStatus(state._more, state.hasMore ? "more" : "done", state.hasMore ? "上拉加载更多" : "没有更多了", 0);
    persistHomeRender();
  });
  softEvent("tvboxCatsUpdated", function (ev) {
    if (ev && ev.source === state.source && Array.isArray(ev.cats) && ev.cats.length) applyCatsSoft(ev.cats);
  });
  softEvent("modulesChangedSoft", function () {
    if (isTvSrc() && !state.items.length) scheduleTvRetry(2000);
  });
  var homeHotTimer = 0;
  function hotRefreshHomeSources(ev) {
    if (ev && ev.fromSwitch) return;
    clearTimeout(homeHotTimer);
    homeHotTimer = setTimeout(function () {
      if (!root.__alive) return;
      call("modules.list").then(function (list) {
        if (!root.__alive) return;
        list = list || [];
        window.__ymAllModules = list;
        state._enabled = list.filter(function (m) { return m.enabled && !m.implicit; });
        state._allMods = list.filter(function (m) { return !m.implicit; });
        list.forEach(function (m) { if (m && m.id) SourceInfo[m.id] = m; });
        var curMod = list.filter(function (m) { return m.id === state.source; })[0];
        if (curMod && curMod.enabled !== false) { setChip(curMod.displayName || curMod.name); return; }
        if (isTvSrc()) { setChip(labelForTvSource(state.source)); return; }
        if (Date.now() - (state._manualSwitchAt || 0) < 8000) return;
        var en = state._enabled;
        if (!curMod && en.length) switchHomeSource(en[0], { name: en[0].displayName || en[0].name });
      }).catch(function () {});
    }, 280);
  }
  root.__homeHotReload = hotRefreshHomeSources;
  softEvent("homeSoftDirty", function () { hotRefreshHomeSources(); });
  softEvent("tvboxChanged", function (ev) { if (ev && ev.fromSwitch) return; hotRefreshHomeSources(); });
  softEvent("tvboxRefreshList", function () {
    if (!isTvSrc() || !root.__alive) return;
    setTimeout(function () { if (root.__alive && !state.loading) loadCatalog(true); }, 600);
  });

  root.__watchView=function(v){if(!v||typeof v.source!=="string")return;var m=(state._enabled||[]).find(function(x){return x.id===v.source;});if(!m){toast("一起看：本机未启用该视频源");return;}if(typeof v.category==="string"){var c=state.source===m.id&&state.cats.find(function(x){return String(x.id)===v.category;});if(c){state.cat=c.id;state.filters={};if(params)params.category=c.id;Settings.set("cat:"+state.source,c.id);renderCats();return;}if(params)params.category=v.category;Settings.set("cat:"+m.id,v.category);}if(state.source!==m.id){state.source=m.id;Settings.set("currentSource",m.id);setChip(m.displayName||m.name);HomeCache.cats=null;loadCats();if(isTvSrc())loadCatalog(false);}};
  function labelForTvSource(id) {
    if (!window.TvBox || !TvBox.parseSourceId) return id || "TVBOX 视频源";
    var p = TvBox.parseSourceId(id);
    if (!p) return id || "TVBOX 视频源";
    try {
      var d = TvBoxStore.load();
      if (d.displayNames && d.displayNames[id]) return d.displayNames[id];
      if (p.link) return TvBox.linkDisplayName(p.linkId) || "TVBOX 影视仓";
      var info = (d.siteInfo && d.siteInfo[id]) || {};
      if (info.siteName) return info.siteName;
      var cached = TvBox.linkSitesSync ? TvBox.linkSitesSync(p.linkId) : [];
      for (var i = 0; i < cached.length; i++) if (Number(cached[i].idx) === p.idx && cached[i].name) return cached[i].name;
    } catch (_) {}
    return "TVBOX 子源";
  }
  function metaForSource(id) {
    var pools = [SourceInfo[id], state._allRaw, state._allMods, state._enabled];
    for (var i = 0; i < pools.length; i++) {
      var arr = pools[i];
      if (!arr) continue;
      if (!Array.isArray(arr) && arr.id) return arr;
      if (Array.isArray(arr)) for (var j = 0; j < arr.length; j++) if (arr[j] && arr[j].id === id) return arr[j];
    }
    if (window.TvBox && TvBox.moduleListSync) {
      try { var ms = TvBox.moduleListSync(); for (var k = 0; k < ms.length; k++) if (ms[k].id === id) return ms[k]; } catch (_) {}
    }
    return null;
  }
  function withTimeout(promise, ms) {
    return Promise.race([Promise.resolve(promise), new Promise(function (_, rej) { setTimeout(function () { rej(new Error("操作超时")); }, ms || 8000); })]);
  }
  /* Unified immediate source switching: newest click always wins, no global busy lock, no stale writes. */
  function switchHomeSource(target, opts) {
    opts = opts || {};
    var targetId = (typeof target === "string") ? target : (target && target.id);
    if (!targetId) return;
    var targetObj = typeof target === "object" && target ? target : null;
    var curMod = metaForSource(targetId);
    var label = opts.name || (targetObj && (targetObj.displayName || targetObj.name)) || (curMod && (curMod.displayName || curMod.name));
    var isTv = !!(window.TvBox && TvBox.isTvBoxSource(targetId));
    if (!label && isTv) label = labelForTvSource(targetId);
    if (!label) label = targetId;

    var prev = state.source;
    ++state.switchToken;
    var myToken = state.switchToken;
    ++state.reqId; ++state._catSeq;
    clearTimeout(state._retryTimer);
    state._manualSwitchAt = Date.now();
    state.loading = false; state.streamId = 0; state.streaming = false; state._retryCount = 0;
    state.source = targetId; state.cats = []; state.cat = ""; state.filters = {}; model = homeCategoryModel([]);
    state.items = []; state.hasMore = false; state.page = 1;
    HomeCache.source = null; HomeCache.cats = null; HomeCache.data = {};
    root.__catalogRenderedKey = null;

    var modObj = Object.assign({ id: targetId, enabled: true, name: label, displayName: label }, targetObj || {}, curMod || {}, { id: targetId, enabled: true });
    SourceInfo[targetId] = modObj;
    state._allMods = (state._allMods || []).filter(function (x) { return x.id !== targetId; });
    state._allMods.unshift(modObj);
    if (!isTv || opts.prependEnabled !== false) {
      state._enabled = (state._enabled || []).filter(function (x) { return x.id !== targetId; });
      state._enabled.unshift(modObj);
    }
    setChip(label);
    Settings.set("currentSource", targetId);
    try {
      var ord = (Settings.get("srcRecentOrder", []) || []).filter(function (x) { return x !== targetId; });
      ord.unshift(targetId); Settings.set("srcRecentOrder", ord.slice(0, 40));
    } catch (_) {}

    /* Synchronous local TVBox store state: selected source is immediately present, enabled and focused. */
    if (window.TvBox && TvBoxStore && TvBoxStore.load) {
      try {
        var d = TvBoxStore.load();
        if (isTv) {
          var tp = TvBox.parseSourceId(targetId);
          var lid = tp ? tp.linkId : "";
          if (tp && tp.link) {
            if (lid) d.enabled = d.enabled.filter(function (id) { var p = TvBox.parseSourceId(id); return !(p && p.linkId === lid); });
          } else if (lid) {
            d.enabled = d.enabled.filter(function (id) { var p = TvBox.parseSourceId(id); return !(p && p.linkId === lid); });
          }
          d.enabled = d.enabled.filter(function (id) { return !TvBox.isLinkSource(id) || id === targetId; });
          if (d.enabled.indexOf(targetId) < 0) d.enabled.unshift(targetId);
          d.displayNames[targetId] = label;
          d.siteInfo[targetId] = Object.assign({}, d.siteInfo[targetId] || {}, {
            linkId: lid, link: !!(tp && tp.link), idx: tp ? tp.idx : -1,
            linkName: String((tp && TvBox.linkDisplayName(lid)) || ""),
            siteName: label
          });
        } else {
          d.enabled = d.enabled.filter(function (id) { return !TvBox.isLinkSource(id); });
        }
        d.initialized = true;
        TvBoxStore.save();
      } catch (_) {}
    }

    if (window.WatchTogether) try { WatchTogether.view("home", { source: targetId }); } catch (_) {}
    root.querySelector("#cats").replaceChildren();
    renderFilters();
    root.querySelector("#catalog").replaceChildren();
    root.scrollTop = 0;
    showCatalogSkeleton();
    loadCats(false);
    loadCatalog(false);

    /* Background activation with timeout: never blocks or rolls back the user's selection. */
    var work;
    if (isTv) {
      var p2 = TvBox.parseSourceId(targetId);
      if (p2 && p2.link) work = withTimeout(TvBox.enableLink(p2.linkId, false), 8000).catch(function () {});
      else if (p2) work = withTimeout(TvBox.enableSite(p2.linkId, p2.idx, false, true), 8000).catch(function () {});
      else work = Promise.resolve();
    } else {
      work = withTimeout(call("modules.enable", { id: targetId, enabled: true }), 8000).catch(function () {});
    }
    Promise.resolve(work).then(function () {
      if (!root.__alive || state.switchToken !== myToken || state.source !== targetId) return;
      call("modules.list").then(function (list) {
        if (!root.__alive || state.source !== targetId || state.switchToken !== myToken) return;
        list = list || [];
        state._enabled = list.filter(function (m) { return m.enabled && !m.implicit; });
        state._allMods = list.filter(function (m) { return !m.implicit; });
        list.forEach(function (m) { if (m && m.id) SourceInfo[m.id] = m; });
        var cm = list.filter(function (m) { return m.id === targetId; })[0];
        setChip((cm && (cm.displayName || cm.name)) || label);
        if (!state.items.length && !state.loading) loadCatalog(false);
      }).catch(function () {});
    });
  }
  root.__switchHomeSource = switchHomeSource;
  window.__switchHomeSource = switchHomeSource;
  window.__homeSwitchState = state;

  function setChip(name) {
    var nm = name || (SourceInfo[state.source] && (SourceInfo[state.source].displayName || SourceInfo[state.source].name));
    if (!nm) { var m = (state._allMods || state._enabled || []).filter(function (x) { return x.id === state.source; })[0]; if (m) nm = m.displayName || m.name; }
    if (!nm && window.TvBox && TvBox.isTvBoxSource(state.source)) nm = labelForTvSource(state.source);
    var lbl = root.querySelector("#src-chip .v3-src-label") || root.querySelector("#src-chip span");
    if (lbl) { lbl.textContent = nm || "选择视频源"; lbl.title = nm || ""; }
  }

  // Rebuild actual controls/cards from the last successful result, not a screenshot or skeleton.
  var snapshot=HomeStartupSnapshot,restored=false;
  if(snapshot&&snapshot.source===state.source&&(!(params&&params.category)||String(params.category)===String(snapshot.cat))){
    state.cats=homeCategoryModel(snapshot.cats).all;state.cat=String(snapshot.cat);state.filters=snapshot.filters||{};state.items=snapshot.items;state.page=snapshot.page||1;state.hasMore=!!snapshot.hasMore;
    setChip(snapshot.name);if(snapshot.module)SourceInfo[state.source]=snapshot.module;
    HomeCache.source=state.source;HomeCache.cats=state.cats;HomeCache.data[catalogKey()]={items:state.items,page:state.page,hasMore:state.hasMore};
    restored=true;renderCats(true);if(typeof renderGrid==="function")renderGrid();root.__catalogRenderedKey=catalogKey();state.loading=false;
  }
  // Skeleton belongs to the real home list, never to the native startup screen.
  function showCatalogSkeleton(){
    var box=root.querySelector("#catalog");
    if(box.querySelector(".home-catalog-skeleton"))return;
    root.__catalogRenderedKey=null;
    box.innerHTML='<div class="home-catalog-skeleton" role="status" aria-label="正在加载影视列表">'+skeletonGrid(12)+'</div>';
    box.querySelector(".card-grid").setAttribute("aria-hidden","true");
  }
  function init() {
    if(!restored&&!root.querySelector("#catalog .card"))showCatalogSkeleton();
    call("modules.list").then(function (list) {
      var enabled = (list || []).filter(function (m) { return m.enabled; });
      enabled.forEach(function(m){ SourceInfo[m.id] = m; });
      if (enabled.length === 0) {
        HomeStartupSnapshot=null;state.cats=[];model=homeCategoryModel([]);renderFilters();root.querySelector("#cats").replaceChildren();setChip("未安装视频源");
        root.querySelector("#catalog").innerHTML =
          emptyView("还没有安装视频源\n安装后即可浏览分类、搜索和播放", "grid",
            '<button class="btn btn-primary" id="go-install">去安装视频源</button>');
        var b = root.querySelector("#go-install");
        if (b) b.onclick = function () { Router.push("sources"); };
        setTimeout(function () {
          if (!root.__alive) return;
          var kids = (window.TvBoxStore && TvBoxStore.data && TvBoxStore.data.customLinks && TvBoxStore.data.customLinks.length) || 0;
          if (kids) init();
        }, 3000);
        return;
      }
      state._enabled = enabled;
      state._allMods = (list || []).filter(function (m) { return !m.implicit; });
      (list || []).forEach(function (m) { if (m && m.id) SourceInfo[m.id] = m; });
      var found = (list || []).filter(function (m) { return m.id === state.source && m.enabled !== false; })[0];
      if (!found) {
        if (state.source && window.TvBox && TvBox.isTvBoxSource(state.source)) {
          found = { id: state.source, enabled: true, displayName: labelForTvSource(state.source) };
        } else {
          found = enabled[0]; state.source = found.id; Settings.set("currentSource", state.source);
        }
      }
      setChip(found.displayName || found.name);
      window.HomeNeedsRefresh = false;
      if(isTvSrc()){
        state.cat = (params && params.category != null) ? String(params.category) : "";
        state.filters = {};
        restored = false;
        loadCatalog(false);
        loadCats(false);
      } else if(restored&&found.id===snapshot.source){restored=false;loadCats(true);loadCatalog(true);}else{restored=false;loadCats();}
    }).catch(function (e) {
      if(restored&&root.querySelector(".card-grid")){state.loading=false;toast("视频源刷新失败，保留上次首页");return;}
      root.querySelector("#catalog").innerHTML = "";
      root.querySelector("#catalog").appendChild(homeSourceFailView("加载失败：" + e.message, init));
    });
  }

  function loadCats(force) {
    var cacheKey = state.source;
    state._catSeq = (state._catSeq || 0) + 1;
    var seq = state._catSeq;
    var catBox = root.querySelector("#cats");
    function clearLoadingFallback(msg) {
      if (!catBox || !root.__alive || state.source !== cacheKey || state._catSeq !== seq) return;
      if (!catBox.querySelector(".tab[data-category]") || /加载中/.test(catBox.textContent || "")) {
        state.cats = [{ id: "", name: "推荐" }];
        catBox.innerHTML = "";
        var t = el('<button type="button" class="tab' + (state.cat === "" ? " active" : "") + '" data-category="">推荐</button>');
        t.onclick = function () { chooseCategory("", false); };
        catBox.appendChild(t);
      }
    }
    function raceCat(promise, ms) {
      return Promise.race([promise, new Promise(function (_, rej) { setTimeout(function () { rej(new Error("分类请求超时")); }, ms); })]);
    }
    if (!force && HomeCache.source === cacheKey && HomeCache.cats && HomeCache.cats.length) {
      if (isTvSrc()) { applyCatsSoft(HomeCache.cats); } else { state.cats = homeCategoryModel(HomeCache.cats).all; renderCats(); }
      return;
    }
    if (!catBox.querySelector(".tab[data-category]")) catBox.innerHTML = '<div class="tab cat-loading">加载中…</div>';
    if (isTvSrc()) {
      raceCat(call("source.categories", { source: state.source, force: !!force }), 10000).then(function (cats) {
        if (!root.__alive || state.source !== cacheKey || state._catSeq !== seq) return;
        var items = Array.isArray(cats) ? cats : (cats && cats.items) || [];
        if (items.length) {
          HomeCache.source = cacheKey;
          HomeCache.cats = cats && cats.incomplete ? null : items;
          applyCatsSoft(items);
        } else clearLoadingFallback();
        setTimeout(function () { if (root.__alive && state._catSeq === seq && /加载中/.test(catBox.textContent || "")) clearLoadingFallback(); }, 300);
        if (!state.items.length && !state.loading) loadCatalog(false);
      }).catch(function () {
        clearLoadingFallback();
        if (root.__alive && state.source === cacheKey && !state.items.length && !state.loading) loadCatalog(false);
      });
      return;
    }
    if (!root.querySelector("#catalog .card") || !root.__catalogRenderedKey || !root.__catalogRenderedKey.startsWith(cacheKey + "|")) showCatalogSkeleton();
    var prep = Promise.resolve();
    var tp = window.TvBox && TvBox.parseSourceId ? TvBox.parseSourceId(state.source) : null;
    if (tp && !tp.link && tp.idx >= 0 && window.TvBox && TvBox.prepareSource) {
      prep = TvBox.prepareSource(state.source).catch(function () { return null; });
    }
    raceCat(prep.then(function () { return call("source.categories", { source: state.source, force: !!force }); }), 10000).then(function (cats) {
      if (!root.__alive || state.source !== cacheKey || state._catSeq !== seq) return;
      var items = Array.isArray(cats) ? cats : (cats && cats.items) || [];
      if (!items.length) { clearLoadingFallback(); if (!state.items.length) loadCatalog(false); return; }
      state.cats = homeCategoryModel(items).all;
      HomeCache.source = cacheKey;
      HomeCache.cats = cats && cats.incomplete ? null : state.cats;
      renderCats(false, !!force);
      setTimeout(function () { if (root.__alive && state._catSeq === seq && /加载中/.test(catBox.textContent || "")) clearLoadingFallback(); }, 300);
    }).catch(function (e) {
      if (!root.__alive || state.source !== cacheKey || state._catSeq !== seq) return;
      if (root.__catalogRenderedKey && root.__catalogRenderedKey.startsWith(cacheKey + "|") && root.querySelector(".card-grid")) { clearLoadingFallback(); return; }
      clearLoadingFallback();
      root.querySelector("#catalog").innerHTML = "";
      root.querySelector("#catalog").appendChild(homeSourceFailView("加载失败：" + (e && e.message || e), function () { loadCats(true); }));
    });
  }

  function chooseCategory(id,scrollTab){
    id=String(id);if(state.cat!==id){state.cat=id;state.filters={};}
    Settings.set("cat:"+state.source,id);
    if(window.WatchTogether)WatchTogether.view("home",{source:state.source,category:id});
    var top=model.top(id);root.querySelectorAll("#cats .tab").forEach(function(t){t.classList.toggle("active",t.dataset.category===top);if(scrollTab&&t.dataset.category===top)t.scrollIntoView({block:"nearest",inline:"center"});});
    if(filterSheet)filterSheet.close();root.scrollTop=0;renderFilters();loadCatalog(false);
  }
  function renderCats(fromSnapshot,forceCatalog) {
    var box=root.querySelector("#cats");box.replaceChildren();model=homeCategoryModel(state.cats);state.cats=model.all;
    if(!state.cats.length){state.cat="";state.filters={};renderFilters();if(fromSnapshot)renderGrid();else loadCatalog(!!forceCatalog);return;}
    var saved=String(fromSnapshot?state.cat:(params&&params.category!==undefined)?params.category:Settings.get("cat:"+state.source,""));if(params)delete params.category;
    var next=state.cats.some(function(c){return c.id===saved;})?saved:state.cats[0].id;
    if(state.cat!==next||(!fromSnapshot&&!forceCatalog))state.filters={};state.cat=next;
    model.tabs.forEach(function(c){var t=el('<button class="tab'+(c.id===model.top(state.cat)?' active':'')+'">'+esc(c.name)+'</button>');t.dataset.category=c.id;t.onclick=function(){chooseCategory(c.id,false);};box.appendChild(t);});
    renderFilters();if(fromSnapshot)renderGrid();else loadCatalog(!!forceCatalog);
  }
  function filterGroups(cat){
    var raw=cat&&(cat.filters||cat.filterGroups||cat.filter)||[];
    var groups=Array.isArray(raw)?raw:Object.keys(raw).map(function(k){var g=raw[k];return Array.isArray(g)?{key:k,name:k,options:g}:Object.assign({key:k},g);});
    return groups.map(function(g){return g&&typeof g==="object"?Object.assign({},g,{key:g.key||g.id,options:g.options||g.values||g.items||g.value}):null;}).filter(function(g){return g&&typeof g.key==="string"&&Array.isArray(g.options)&&g.options.length;});
  }
  function currentGroups(){
    var top=model.top(state.cat),parent=state.cats.find(function(c){return c.id===top;}),cat=state.cats.find(function(c){return c.id===state.cat;}),children=model.children(top),groups=filterGroups(parent);
    if(cat!==parent)filterGroups(cat).forEach(function(g){var i=groups.findIndex(function(x){return x.key===g.key;});if(i>=0)groups[i]=g;else groups.push(g);});
    if(children.length)groups.unshift({category:true,name:"分类",options:[{value:top,label:"全部"}].concat(children.map(function(c){return {value:c.id,label:c.name};}))});
    return groups;
  }
  function drawFilters(target,groups){
    var inline=target.id==="catalog-filters";
    target.replaceChildren();groups.forEach(function(g,index){var row=el('<div class="catalog-filter-row"><span class="catalog-filter-label">'+esc(g.name||g.label||g.key)+'</span><div class="catalog-filter-controls"><div class="catalog-filter-options"></div></div></div>'),controls=row.lastChild,opts=controls.firstChild;
      var options=g.options.map(function(o){return typeof o==="string"||typeof o==="number"?{value:o,label:o}:o&&Object.assign({},o,{value:o.value!==undefined?o.value:o.id!==undefined?o.id:o.v,label:o.label||o.name||o.title||o.n});}).filter(function(o){return o&&o.value!==undefined&&o.value!==null;});
      if(!g.category&&!options.some(function(o){return String(o.value)==="";}))options.unshift({value:"",label:"全部"});
      options.forEach(function(o){var v=String(o.value),active=g.category?state.cat===v:String(state.filters[g.key]||"")===v,b=el('<button class="chip'+(active?' active':'')+'">'+esc(o.label||v)+'</button>');b.disabled=o.supported===false;b.setAttribute("aria-pressed",String(active));b.onclick=function(){if(g.category){chooseCategory(v,false);return;}if(v)state.filters[g.key]=v;else delete state.filters[g.key];if(filterSheet)filterSheet.close();root.scrollTop=0;renderFilters();loadCatalog(false);};opts.appendChild(b);});target.appendChild(row);
      // The floating bubble remains complete. Only inline groups collapse.
      if(!inline)return;
      var key=g.category?"category":"filter:"+g.key,toggle=el('<button type="button" class="catalog-filter-expand" hidden aria-expanded="false"><span>展开</span>'+icon("chevDown")+'</button>');
      opts.id="home-filter-options-"+index;toggle.setAttribute("aria-controls",opts.id);controls.appendChild(toggle);
      toggle.setAttribute("aria-label","展开"+(g.name||g.label||g.key));
      function layout(){
        if(!row.isConnected||!controls.clientWidth)return;
        var buttons=Array.from(opts.children),expanded=!!filterExpansion[key];
        // Measure unwrapped chips without reserving the toggle when everything fits.
        row.classList.remove("expanded");toggle.hidden=true;buttons.forEach(function(b){b.hidden=false;});
        var gap=parseFloat(getComputedStyle(opts).columnGap)||0;
        var widths=buttons.map(function(b){return b.getBoundingClientRect().width;}),total=widths.reduce(function(sum,w){return sum+w;},0)+gap*Math.max(0,buttons.length-1);
        var overflow=total>opts.clientWidth+0.5||opts.scrollWidth>opts.clientWidth+1||buttons.some(function(b){return b.scrollWidth>b.clientWidth+1;});
        if(!overflow){toggle.setAttribute("aria-expanded","false");return;}
        toggle.hidden=false;toggle.setAttribute("aria-expanded",String(expanded));toggle.querySelector("span").textContent=expanded?"收起":"展开";toggle.setAttribute("aria-label",(expanded?"收起":"展开")+(g.name||g.label||g.key));
        row.classList.toggle("expanded",expanded);
        if(expanded)return;
        // Keep whole chips, including the current selection if it was below row one.
        var limit=opts.clientWidth,used=0,visible=new Set();
        widths=buttons.map(function(b){return b.getBoundingClientRect().width;});
        var active=buttons.findIndex(function(b){return b.classList.contains("active");});
        if(active>=0&&widths[active]<=limit+0.5){visible.add(active);used=widths[active];}
        buttons.forEach(function(b,i){if(visible.has(i))return;var need=widths[i]+(visible.size?gap:0);if(used+need<=limit+0.5){visible.add(i);used+=need;}});
        buttons.forEach(function(b,i){b.hidden=!visible.has(i);});
      }
      row.__layoutFilter=layout;
      toggle.onclick=function(){filterExpansion[key]=!filterExpansion[key];layout();updateFloatingFilter();};
      layout();
    });
  }
  function layoutInlineFilters(){root.querySelectorAll("#catalog-filters .catalog-filter-row").forEach(function(row){if(row.__layoutFilter)row.__layoutFilter();});}
  function updateFloatingFilter(){
    var host=root.querySelector("#catalog-filters"),button=root.querySelector("#filter-toggle"),bar=root.querySelector(".home-topbar");
    if(!host||!button||!root.isConnected)return;
    var r=root.getBoundingClientRect(),barBottom=bar?bar.getBoundingClientRect().bottom:r.top,covered=host.getBoundingClientRect().bottom<=Math.max(r.top,barBottom)+1;
    button.hidden=host.hidden||filterScrolling||!covered||!root.isConnected||!r.width||!r.height;
    if(!button.hidden){button.style.right=Math.max(14,innerWidth-r.right+76)+"px";button.style.bottom=Math.max(14,innerHeight-r.bottom+18)+"px";}
  }
  function renderFilters(){
    var host=root.querySelector("#catalog-filters"),button=root.querySelector("#filter-toggle"),groups=currentGroups();
    var context=JSON.stringify([state.source,model.top(state.cat)]);if(context!==filterContext){filterContext=context;filterExpansion=Object.create(null);}
    host.hidden=!groups.length;drawFilters(host,groups);filterWidth=host.clientWidth;button.querySelector("span").textContent="筛选";button.onclick=function(){var body=el('<div class="home-filter-menu"></div>');drawFilters(body,currentGroups());filterSheet=sheet({title:"筛选",body:body,menuAnchor:button,menuWidth:520,menuHeightRatio:.75,onClose:function(){filterSheet=null;}});};
    updateFloatingFilter();requestAnimationFrame(function(){layoutInlineFilters();updateFloatingFilter();});
  }
  root.addEventListener("scroll",function(){filterScrolling=true;root.querySelector("#filter-toggle").hidden=true;if(filterSheet)filterSheet.close();clearTimeout(filterTimer);filterTimer=setTimeout(function(){filterScrolling=false;updateFloatingFilter();},180);},{passive:true});
  if(window.ResizeObserver){var filterObserver=new ResizeObserver(function(){if(!root.__alive){filterObserver.disconnect();return;}var w=root.querySelector("#catalog-filters").clientWidth;if(w!==filterWidth){filterWidth=w;layoutInlineFilters();}updateFloatingFilter();});filterObserver.observe(root);filterObserver.observe(root.querySelector("#catalog-filters"));}
  root.__resume=function(){
    var _nowSrc=Settings.get("currentSource", "");
    if(_nowSrc&&_nowSrc!==state.source&&!(window.PluginHub&&PluginHub.isPluginActive())&&typeof switchHomeSource==="function"){switchHomeSource(_nowSrc,"",{fromSetting:true});return;}
    if(window.HomeNeedsRefresh){
      window.HomeNeedsRefresh=false;
      if(isTvSrc()){
        if(state.items.length)loadCatalog(true);else{loadCatalog(false);loadCats(false);}
      }
    }
    requestAnimationFrame(function(){layoutInlineFilters();updateFloatingFilter();});
  };
  root.__suspend=function(){clearTimeout(filterTimer);filterScrolling=false;if(filterSheet)filterSheet.close();root.querySelector("#filter-toggle").hidden=true;};
  // Catalog horizontal swipe: only start inside results, native vertical scrolling remains available.
  var catalogDrag=null, catalogSuppress=0, catalogHost=root.querySelector("#catalog");
  function canSwipeTabs(dir){var i=model.tabs.findIndex(function(c){return c.id===model.top(state.cat);});if(i<0)i=0;return (dir<0 && i<model.tabs.length-1)||(dir>0 && i>0);}
  catalogHost.addEventListener("pointerdown",function(e){if(e.button!==0||e.target.closest("button,input,textarea,.custom-range"))return;catalogHost.style.transition="none";catalogDrag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,axis:"",start:performance.now()};});
  catalogHost.addEventListener("pointermove",function(e){
    if(!catalogDrag||e.pointerId!==catalogDrag.id)return;
    var d=catalogDrag,dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(!d.axis&&Math.max(Math.abs(dx),Math.abs(dy))>12){
      d.axis=Math.abs(dx)>Math.abs(dy)*1.25?"x":"y";
      if(d.axis==="x"){try{catalogHost.setPointerCapture(e.pointerId);}catch(_){} }
    }
    if(d.axis==="x"){
      d.dx=dx;if(e.cancelable)e.preventDefault();
      var damp=canSwipeTabs(dx<0?-1:1)?1:0.26;
      catalogHost.style.transform="translate3d("+(dx*damp)+"px,0,0)";
      catalogHost.style.willChange="transform";
    }
  });
  function catalogResetTransform(animate){catalogHost.style.transition=animate?"transform .22s cubic-bezier(.2,.8,.2,1)":"none";catalogHost.style.transform="translate3d(0,0,0)";setTimeout(function(){catalogHost.style.willChange="";},240);}
  function catalogFinish(e,cancel){
    if(!catalogDrag||e.pointerId!==catalogDrag.id)return;
    var d=catalogDrag;catalogDrag=null;
    if(d.axis!=="x"){catalogResetTransform(true);return;}
    catalogSuppress=Date.now()+380;
    var dt=Math.max(1,performance.now()-d.start),vx=Math.abs(d.dx)/dt;
    var ok=!cancel&&(Math.abs(d.dx)>=Math.min(80,root.clientWidth*0.2)||(Math.abs(d.dx)>28&&vx>0.45))&&canSwipeTabs(d.dx<0?-1:1);
    if(ok){
      var dir=d.dx<0?1:-1,w=Math.min(root.clientWidth,560),outX=-dir*w*0.35;
      catalogHost.style.transition="transform .18s cubic-bezier(.4,0,.2,1)";
      catalogHost.style.transform="translate3d("+outX+"px,0,0)";
      var i=model.tabs.findIndex(function(c){return c.id===model.top(state.cat);})+dir;
      var t=model.tabs[i];
      setTimeout(function(){
        catalogHost.style.transition="none";catalogHost.style.transform="none";
        if(t)chooseCategory(t.id,true);
        catalogHost.animate([{opacity:.35,transform:"translate3d("+(dir*36)+"px,0,0)"},{opacity:1,transform:"translate3d(0,0,0)"}],{duration:260,easing:"cubic-bezier(.2,.8,.2,1)"});
      },165);
    }else catalogResetTransform(true);
  }
  catalogHost.addEventListener("pointerup",function(e){catalogFinish(e,false);});catalogHost.addEventListener("pointercancel",function(e){catalogFinish(e,true);});catalogHost.addEventListener("lostpointercapture",function(e){if(e.target===catalogHost)catalogFinish(e,true);});catalogHost.addEventListener("click",function(e){if(Date.now()<catalogSuppress){e.preventDefault();e.stopPropagation();}},true);

  function catalogKey(){return state.source+"|"+state.cat+"|"+JSON.stringify(Object.keys(state.filters).sort().map(function(k){return [k,state.filters[k]];}));}

  function loadCatalog(refresh) {
    autoFailed=false;
    var key = catalogKey();
    var box = root.querySelector("#catalog");
    var tvMode = isTvSrc();
    if (!refresh && HomeCache.data[key] && HomeCache.data[key].items.length) {
      ++state.reqId; state.loading = false; state.streamId = 0; state.streaming = false;
      var c = HomeCache.data[key];
      state.items = c.items; state.page = c.page; state.hasMore = c.hasMore;
      renderGrid();persistHomeRender();
      return Promise.resolve(true);
    }
    var previousItems=state.items,previousPage=state.page,previousMore=state.hasMore,keep=!!(box.querySelector(".card-grid .card")&&root.__catalogRenderedKey===key);
    if(!keep){state.page = 1; state.items = []; state.hasMore = false;}
    state.loading = true;
    if (tvMode) { state.streamId = 0; state.streaming = false; }
    var req = ++state.reqId;
    if(!keep)showCatalogSkeleton();
    var catReqSource = state.source, catGuardTimer = 0;
    var catCallP = call("source.catalog", { source: state.source, page: 1, category: state.cat, filters:state.filters });
    var catTimeoutP = new Promise(function (_, rej) { catGuardTimer = setTimeout(function () { rej(Error(tvMode ? "视频源响应超时，请稍后重试" : "加载超时")); }, tvMode ? 22000 : 15000); });
    return Promise.race([catCallP, catTimeoutP]).then(function (res) {
      clearTimeout(catGuardTimer);
      if (state.source !== catReqSource) return false;
      if (req !== state.reqId || !root.__alive) return false;
      state.loading = false;state.page=1;
      state.items = Array.isArray(res) ? res : (res && res.items) || [];
      if (tvMode) {
        state.streamId = (res && res.streamId) || 0;
        state.streaming = !!state.streamId;
        state.hasMore = state.streamId ? false : !!(res && res.hasMore);
        if (state.items.length || state.hasMore) { state._retryCount = 0; clearTimeout(state._retryTimer); }
      } else {
        state.hasMore = !!(res && res.hasMore);
      }
      if (state.items.length || state.hasMore || !tvMode) HomeCache.data[key] = { items: state.items, page: 1, hasMore: state.hasMore };
      if (res && res.warning) toast(res.warning);
      renderGrid();persistHomeRender();
      if (tvMode && !state.items.length) scheduleTvRetry(state._retryCount ? 3500 : 2000);
      return true;
    }).catch(function (e) {
      clearTimeout(catGuardTimer);
      if (req !== state.reqId || !root.__alive) return false;
      state.loading = false;
      if (tvMode) { state.streamId = 0; state.streaming = false; }
      if(keep){state.items=previousItems;state.page=previousPage;state.hasMore=previousMore;toast("刷新失败，保留上次首页："+e.message);return false;}
      box.innerHTML = "";
      box.appendChild(homeSourceFailView((tvMode ? "视频源可能仍在下载插件或暂不可用，有源就绪后会自动显示（无需重启）。详情：" : "加载失败：") + e.message, function () { loadCatalog(true); }));
      if (tvMode) scheduleTvRetry(3000);
      return false;
    });
  }

  function persistHomeRender(){if(!root.__alive||!root.isConnected||!state.source)return;var m=SourceInfo[state.source]||{};saveHomeSnapshot({schema:1,source:state.source,name:root.querySelector("#src-chip span").textContent,module:{id:m.id,name:m.name,displayName:m.displayName,baseUrl:m.baseUrl,hosts:m.hosts,capabilities:m.capabilities},cats:state.cats,cat:state.cat,filters:state.filters,page:state.items.length>120?1:state.page,hasMore:state.hasMore||state.items.length>120,items:state.items.slice(0,120)});}
  var heroIdx = 0, heroItems = [], heroTimer = 0, heroTouchX = 0, heroKeySig = "";

  function heroOpenItem(srcIndex) {
    var cards = root.querySelectorAll("#catalog .card-grid .card");
    if (cards[srcIndex]) { cards[srcIndex].click(); return; }
    var d = state.items[srcIndex];
    if (d) Router.push("detail", { source: state.source, sourceId: d.sourceId || String(d.id || "").replace(new RegExp("^" + state.source + ":"), ""), drama: d });
  }

  function heroBgUrl(d) {
    var c = (d && (d.cover || d.coverUrl || d.poster || d.pic)) || "";
    if (!c) return "";
    try { var n0 = (typeof normalizeImage === "function") ? normalizeImage(c, d.coverReferer || d.referer || "") : c; return px(n0 || c, d.coverReferer || d.referer || "") || c; } catch (_) { return c; }
  }

  function heroImageCands(d) {
    var raw = d.cover || d.coverUrl || d.poster || d.pic || d.image || d.img || "";
    var ref = d.coverReferer || d.referer || "";
    var list = [];
    try { if (typeof imageCandidates === "function") list = list.concat(imageCandidates(raw, ref, false)); } catch (_) {}
    try { var n0 = (typeof normalizeImage === "function" ? normalizeImage(raw, ref) : "") || raw; if (n0 && list.indexOf(n0) === -1) list.push(n0); } catch (_) { if (raw && list.indexOf(raw) === -1) list.push(raw); }
    return list.filter(Boolean);
  }
  function heroFallbackHtml(d) {
    var t = String(d.title || d.name || "影").trim();
    return '<div class="v3-hero-fallback-poster"><span class="vfph-ch">' + esc(t ? t.charAt(0) : "影") + '</span><small>' + esc(t.slice(0, 10)) + '</small></div>';
  }
  function renderHero() {
    var heroEl = root.querySelector("#home-hero"), stage = root.querySelector("#hero-stage"), dotsEl = root.querySelector("#hero-dots");
    if (!heroEl || !stage || !dotsEl) return;
    var pool = [];
    (state.items || []).forEach(function (d) {
      if (!d || pool.length >= 6) return;
      var c = d.cover || d.coverUrl || d.poster || d.pic || "";
      var t = String(d.title || d.name || "");
      if (!c || d.action || d.tag === "folder") return;
      if (/^(清除|设置|删除|获取|查看).*?(Cookie|配置)|^(Cookie|登录配置)/i.test(t)) return;
      pool.push({ d: d, idx: state.items.indexOf(d), bg: heroBgUrl(d) });
    });
    var sig = state.source + "|" + pool.map(function (x) { return x.idx + ":" + x.bg; }).join(",");
    var sigChanged = sig !== heroKeySig;
    heroKeySig = sig;
    heroItems = pool;

    var amb = root.querySelector("#home-ambient-img");
    if (amb) {
      var abg = pool.length ? pool[0].bg : "";
      amb.style.backgroundImage = abg ? 'url("' + abg.replace(/"/g, "%22") + '")' : "";
      amb.classList.toggle("has-img", !!abg);
    }

    if (!pool.length || state.cat !== "") {
      heroEl.hidden = true;
      stage.innerHTML = "";
      if (dotsEl) dotsEl.replaceChildren();
      var _fw = root.querySelector("#home-feature-wrap"); if (_fw && state.cat !== "") _fw.hidden = true;
      clearInterval(heroTimer); heroTimer = 0;
      return;
    }
    if (heroIdx >= pool.length) heroIdx = 0;
    var cur = pool[heroIdx] || pool[0];
    if (!cur || !cur.d) return;
    if (cur !== pool[heroIdx]) heroIdx = 0;
    var d0 = cur.d;
    var remark = d0.remark ? String(d0.remark).slice(0, 26) : "";
    var metaBits = [d0.typeName || "", d0.year || (d0.onlineDate ? String(d0.onlineDate).slice(0, 4) : "")].filter(Boolean).join(" · ");
    heroEl.hidden = false;
    var _fwShow = root.querySelector("#home-feature-wrap"); if (_fwShow) _fwShow.hidden = false;
    var rawCover = d0.cover || d0.coverUrl || d0.poster || d0.pic || "";
    var directCover = "";
    try { directCover = (typeof normalizeImage === "function" ? normalizeImage(rawCover, d0.coverReferer || d0.referer || "") : "") || rawCover; } catch (_) { directCover = rawCover; }
    stage.innerHTML =
      '<div class="v3-hero-card" role="button" tabindex="0" aria-label="查看精选：' + esc(d0.title || d0.name || "") + '">' +
        '<div class="v3-hero-glow" style="background-image:url(\'' + esc(cur.bg) + '\')"></div>' +
        '<div class="v3-hero-text">' +
          '<div class="v3-hero-tag"><i></i>' + esc(isTvSrc() ? "TVBOX 热播精选" : "优幕热播精选") + '</div>' +
          '<div class="v3-hero-title">' + esc(d0.title || d0.name || "精选影视") + '</div>' +
          '<div class="v3-hero-meta">' + esc(remark || metaBits || "点开查看影视详情与播放线路") + '</div>' +
          '<div class="v3-hero-btns">' +
            '<button type="button" class="v3-hero-play" data-hero-act="play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.2v13.6c0 .8.9 1.3 1.6.8l10.4-6.8c.6-.4.6-1.2 0-1.6L9.6 4.4c-.7-.5-1.6 0-1.6.8z"/></svg>立即播放</button>' +
            '<button type="button" class="v3-hero-more" data-hero-act="info">详情</button>' +
          '</div>' +
        '</div>' +
        '<div class="v3-hero-pic"><img src="" referrerpolicy="no-referrer" alt="' + esc(d0.title || d0.name || "") + '"></div>' +
      '</div>';
    var himg = stage.querySelector(".v3-hero-pic img"), picBox = stage.querySelector(".v3-hero-pic");
    if (himg) {
      var cands = heroImageCands(d0);
      if (!cands.length && cur.bg) cands.push(cur.bg);
      var cIdx = 0, settled = false, imgTimer = 0;
      var picToken = (renderHero._tok = (renderHero._tok || 0) + 1);
      function heroShowFallback() {
        if (settled || renderHero._tok !== picToken) return; settled = true; clearTimeout(imgTimer);
        himg.classList.add("hero-img-hide");
        himg.style.display = "none";
        if (picBox && !picBox.querySelector(".v3-hero-fallback-poster")) picBox.insertAdjacentHTML("beforeend", heroFallbackHtml(d0));
      }
      function tryNextHeroCand() {
        if (settled || renderHero._tok !== picToken || !himg.isConnected) return;
        if (cIdx >= cands.length) { heroShowFallback(); return; }
        clearTimeout(imgTimer);
        himg.classList.remove("hero-img-hide");
        himg.style.display = "";
        himg.style.opacity = "0";
        himg.dataset.cidx = String(cIdx);
        himg.src = cands[cIdx];
        imgTimer = setTimeout(onHeroImgErr, 8500);
      }
      function onHeroImgErr() {
        if (settled || renderHero._tok !== picToken || !himg.isConnected) return;
        cIdx++;
        if (cIdx < cands.length) { himg.style.opacity = "0.01"; tryNextHeroCand(); }
        else heroShowFallback();
      }
      himg.onload = function () {
        clearTimeout(imgTimer);
        if (settled || renderHero._tok !== picToken) return;
        if (himg.naturalWidth > 0) { settled = true; himg.classList.remove("hero-img-hide"); himg.style.display = ""; himg.style.opacity = "1"; var fb = picBox && picBox.querySelector(".v3-hero-fallback-poster"); if (fb) fb.remove(); }
        else onHeroImgErr();
      };
      himg.onerror = onHeroImgErr;
      if (cands.length) tryNextHeroCand(); else heroShowFallback();
      pool.forEach(function (x, pi) { if (pi === heroIdx) return; var cc = heroImageCands(x.d); if (cc[0]) { var pre = new Image(); pre.referrerPolicy = "no-referrer"; pre.src = cc[0]; } });
    }

    dotsEl.innerHTML = "";
    if (pool.length > 1) {
      pool.forEach(function (_, i) {
        var dot = el('<button type="button" class="hero-dot' + (i === heroIdx ? " active" : "") + '" aria-label="第' + (i + 1) + '个推荐"></button>');
        dot.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); heroIdx = i; renderHero(); };
        dotsEl.appendChild(dot);
      });
    }

    var openCur = function () { heroOpenItem(cur.idx); };
    var heroCard = stage.querySelector(".v3-hero-card");
    heroCard.onclick = openCur;
    heroCard.onkeydown = function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openCur(); } };
    stage.querySelectorAll("[data-hero-act]").forEach(function (b) {
      b.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); openCur(); };
    });

    if (heroTimer && sigChanged) { clearInterval(heroTimer); heroTimer = 0; }
    if (!heroTimer && pool.length > 1) {
      heroTimer = setInterval(function () {
        if (!root.__alive || heroEl.hidden || heroItems.length < 2) { clearInterval(heroTimer); heroTimer = 0; return; }
        heroIdx = (heroIdx + 1) % heroItems.length;
        renderHero();
      }, 5500);
    }
    if (!stage.__swipeBound) {
      stage.__swipeBound = true;
      var hd = null, suppressed = 0;
      stage.style.touchAction = "pan-y";
      stage.addEventListener("pointerdown", function (e) { if (e.button !== 0 || e.target.closest("button")) return; hd = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: "", t: performance.now() }; }, { passive: true });
      stage.addEventListener("pointermove", function (e) {
        if (!hd || e.pointerId !== hd.id) return;
        var card = stage.querySelector(".v3-hero-card"); if (!card || heroItems.length < 2) return;
        var dx = e.clientX - hd.x, dy = e.clientY - hd.y;
        if (!hd.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 10) {
          hd.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
          if (hd.axis === "x") { try { stage.setPointerCapture(e.pointerId); } catch (_) {} card.style.transition = "none"; }
        }
        if (hd.axis === "x") { if (e.cancelable) e.preventDefault(); card.style.transform = "translate3d(" + (dx * 0.92) + "px,0,0) scale(" + (1 - Math.min(0.035, Math.abs(dx) / 12000)) + ")"; }
      });
      function hEnd(e, cancel) {
        if (!hd || e.pointerId !== hd.id) return;
        var h = hd; hd = null;
        var card = stage.querySelector(".v3-hero-card"); if (!card) return;
        var dx = h.axis === "x" ? (e.changedTouches ? e.changedTouches[0].clientX - h.x : (e.clientX - h.x)) : 0;
        if (e.clientX != null && h.axis === "x") dx = e.clientX - h.x;
        var dt = Math.max(1, performance.now() - h.t);
        card.style.transition = "transform .28s cubic-bezier(.22,.85,.25,1), opacity .24s ease";
        if (!cancel && h.axis === "x" && heroItems.length > 1 && (Math.abs(dx) > 58 || (Math.abs(dx) > 24 && Math.abs(dx) / dt > 0.45))) {
          suppressed = Date.now() + 350;
          card.style.opacity = "0.2"; card.style.transform = "translate3d(" + (dx < 0 ? -70 : 70) + "px,0,0)";
          setTimeout(function () { heroIdx = (heroIdx + (dx < 0 ? 1 : -1) + heroItems.length) % heroItems.length; renderHero(); var nc = stage.querySelector(".v3-hero-card"); if (nc) nc.animate([{opacity:0.25,transform:"translate3d("+(dx<0?36:-36)+"px,0,0)"},{opacity:1,transform:"translate3d(0,0,0)"}],{duration:300,easing:"cubic-bezier(.22,.85,.25,1)"}); }, 150);
        } else { card.style.transform = ""; card.style.opacity = ""; setTimeout(function(){ if(card.isConnected) card.style.transition=""; }, 300); }
      }
      stage.addEventListener("pointerup", function (e) { hEnd(e, false); });
      stage.addEventListener("pointercancel", function (e) { hEnd(e, true); });
      stage.addEventListener("click", function (e) { if (Date.now() < suppressed) { e.preventDefault(); e.stopPropagation(); } }, true);
    }
  }

  function updateCatalogHead() {
    var h = root.querySelector("#catalog-head"), t = root.querySelector("#catalog-title"), m = root.querySelector("#catalog-meta");
    if (!h || !t || !m) return;
    if (!state.items.length) { h.hidden = true; return; }
    h.hidden = false;
    var activeCat = null;
    for (var i = 0; i < state.cats.length; i++) if (String(state.cats[i].id) === String(state.cat)) { activeCat = state.cats[i]; break; }
    t.textContent = state.cat === "" ? "为你推荐" : ((activeCat && activeCat.name) || "精选内容");
    m.textContent = state.items.length + (state.hasMore ? "+ 部内容" : " 部内容");
  }

  function hideHomeHero() {
    var h = root.querySelector("#home-hero"); if (h) h.hidden = true;
    var ch = root.querySelector("#catalog-head"); if (ch) ch.hidden = true;
    var fw = root.querySelector("#home-feature-wrap"); if (fw) fw.hidden = state.cat !== "";
  }
  function renderRank() {
    var fw = root.querySelector("#home-feature-wrap"), list = root.querySelector("#rank-list"), rp = root.querySelector("#home-rank-panel");
    if (!list) return;
    var picks = [], seen = new Set();
    if (state.cat === "") (state.items || []).forEach(function (d) {
      if (picks.length >= 6 || !d) return;
      var t = String(d.title || d.name || "");
      if (!t || d.action || d.tag === "folder" || /Cookie|配置|登录设置/i.test(t)) return;
      if (seen.has(t)) return; seen.add(t); picks.push(d);
    });
    var show = picks.length > 0;
    if (rp) rp.hidden = !show;
    if (fw) { fw.classList.toggle("no-rank", !show); var _he = root.querySelector("#home-hero"); if (_he && _he.hidden && !show) fw.hidden = true; }
    if (!show) { list.innerHTML = ""; return; }
    list.innerHTML = "";
    picks.forEach(function (d, i) {
      var idx = state.items.indexOf(d);
      var item = el('<div class="rank-item"><span class="rank-num r' + (i + 1) + '">' + (i + 1) + '</span><div class="rank-item-info"><div class="rank-item-title">' + esc(d.title || d.name || "") + '</div><div class="rank-item-sub">' + esc(d.remark || d.typeName || "热播精选") + '</div></div></div>');
      item.onclick = function () { if (idx >= 0) heroOpenItem(idx); };
      list.appendChild(item);
    });
    var dotEl = root.querySelector(".pan-live-dot");
    if (dotEl && window.panQrNative) {
      panQrNative({ op: "status" }).then(function (st) {
        var cnt = 0, ps = (st && st.pans) || {};
        Object.keys(ps).forEach(function (k) { if (ps[k] && ps[k].configured) cnt++; });
        dotEl.classList.toggle("on", cnt > 0);
      }).catch(function () {});
    }
  }

  function renderGrid() {
    root.__catalogRenderedKey=catalogKey();
    var box = root.querySelector("#catalog");
    box.innerHTML = "";
    hideHomeHero();
    if (!state.items.length && (state.loading || state.streaming)) {
      if (!box.querySelector(".home-catalog-skeleton")) showCatalogSkeleton();
      return;
    }
    if (!state.items.length && !state.hasMore) {
      if (isTvSrc() && state._retryCount < 3) {
        showCatalogSkeleton();
        scheduleTvRetry(state._retryCount === 0 ? 1200 : 2200);
        return;
      }
      box.replaceChildren(homeSourceFailView("这个数据源暂时没有内容（若源仍在下载，就绪后会自动加载）", function () { state._retryCount = 0; loadCatalog(true); }));
      if (isTvSrc()) scheduleTvRetry(5000);
      return;
    }
    var grid = el('<div class="card-grid"></div>');
    var frag = document.createDocumentFragment();
    state.items.forEach(function (d) { frag.appendChild(dramaCard(d, state.source)); });
    grid.appendChild(frag);
    box.appendChild(grid);
    var more = el('<div class="load-more feed-status" role="status" aria-live="polite"></div>');
    feedStatus(more,state.hasMore?"more":"done",state.hasMore?"上拉加载更多":"没有更多了",0);
    box.appendChild(more);
    state._more = more;
    more.onclick=function(){autoFailed=false;loadMore();};
    updateCatalogHead();
    renderHero();
    renderRank();
    if(root.__checkPagination)root.__checkPagination();
  }

  function loadMore() {
    if (state.loading || !state.hasMore) return;
    state.loading = true;
    var req = state.reqId;
    if (state._more) feedStatus(state._more,"loading","正在加载更多…",1);
    call("source.catalog", { source: state.source, page: state.page + 1, category: state.cat, filters:state.filters, knownIds: state.items.map(function(d){return d.id;}) }).then(function (res) {
      if (req !== state.reqId || !root.__alive) return;
      state.loading = false;
      state.page++;
      var items = (res && res.items) || [];
      var seen = new Set(state.items.map(function(d){return d.id;})), added=0;
      var grid = root.querySelector(".card-grid");
      items.forEach(function (d) {
        if (seen.has(d.id)) return;
        seen.add(d.id);added++;state.items.push(d);
        if (grid) grid.appendChild(dramaCard(d, state.source));
      });
      state.hasMore = !!(res && res.hasMore) && added>0;
      HomeCache.data[catalogKey()] = { items: state.items, page: state.page, hasMore: state.hasMore };persistHomeRender();
      if (state._more) feedStatus(state._more,state.hasMore?"more":"done",state.hasMore?"上拉加载更多":"没有更多了",0);
      if(root.__checkPagination)root.__checkPagination();
    }).catch(function (e) {
      if(req!==state.reqId||!root.__alive)return;
      state.loading = false;autoFailed=true;
      if (state._more) feedStatus(state._more,"error","加载失败，点击重试",0);
      if (state._more) state._more.onclick = function () { autoFailed=false;loadMore(); };
    });
  }

  function showSourceSheet() {
    var enabled = state._enabled || [];
    var body = el("<div></div>");
    var kindOf = function (m) { return (m.badge === "TVBOX" || (window.TvBox && TvBox.isTvBoxSource(m.id)) || (m._tvLinkId && !String(m.id).startsWith("mod_"))) ? "tvbox" : "youmu"; };
    var filter = Settings.get("sourceSheetFilter", "all"); if (["all", "youmu", "tvbox"].indexOf(filter) < 0) filter = "all";
    var gridMode = !!Settings.get("sourceSheetGrid", false);
    var tools = el('<div class="source-sheet-tools"><div class="source-filter source-sheet-filter" role="tablist">' +
      '<button class="chip" data-k="all">全部</button><button class="chip" data-k="youmu">优幕视频源</button><button class="chip" data-k="tvbox">TVBOX 视频源</button></div>' +
      '<button type="button" class="icon-btn small source-sheet-view" title="切换列表 / 网格视图" aria-label="切换列表 / 网格视图"></button></div>');
    var listWrap = el('<div class="source-sheet-list"></div>');
    var probeBtn = el('<button type="button" class="icon-btn small source-sheet-probe" aria-label="一键测延迟" title="一键测延迟">' + icon("speed") + '</button>');
    body.appendChild(tools); body.appendChild(listWrap);
    var viewBtn = tools.querySelector(".source-sheet-view");
    var filterBtns = Array.from(tools.querySelectorAll(".chip"));
    function probeLabel() {
      return filter === "tvbox" ? "一键测延迟 · TVBOX 全部数据源" : filter === "youmu" ? "一键测延迟 · 优幕全部视频源" : "一键测延迟 · 全部已启用视频源";
    }
    function paintProbeBtn() { var label = probeLabel(); probeBtn.title = label; probeBtn.setAttribute("aria-label", label); }
    function linkIdOf(m) {
      if (m._tvLinkId) return m._tvLinkId;
      if (window.TvBox && TvBox.isLinkSource(m.id)) return TvBox.linkIdOfModule(m.id);
      return "";
    }
    function isCurItem(m) {
      var lid = linkIdOf(m);
      if (lid && window.TvBox) {
        if (state.source === m.id || state.source === TvBox.linkModuleId(lid)) return true;
        var p = TvBox.parseSourceId(state.source);
        return !!(p && p.linkId === lid);
      }
      return m.id === state.source;
    }
    function probeTargets() {
      var out = [], seen = new Set();
      function add(x) { if (x && x.id && !seen.has(x.id)) { seen.add(x.id); out.push(x); } }
      orderedSourceItems().forEach(function (m) {
        if (filter !== "all" && filter !== kindOf(m)) return;
        var lid = linkIdOf(m);
        if (lid && window.TvBox) {
          var kids = (allItems || []).filter(function (c) { return c.implicit && c.parentId === (m.id || TvBox.linkModuleId(lid)); });
          if (kids.length) kids.forEach(function (c) { add({ id: c.id, name: c.displayName || c.name || c.id, sub: "TVBOX" }); });
          else add({ id: m.id, name: m.displayName || m.name, sub: "TVBOX" });
        } else add({ id: m.id, name: m.displayName || m.name || m.id, sub: "优幕视频源" });
      });
      return out;
    }
    probeBtn.onclick = function () {
      var targets = probeTargets();
      if (!targets.length) { toast("当前范围没有可测试的视频源"); return; }
      var scopeName = filter === "tvbox" ? "TVBOX 视频源" : filter === "youmu" ? "优幕视频源" : "全部已启用视频源";
      sh.close();
      showLatencyProbeSheet({ title: "一键测延迟", intro: "正在测试「" + scopeName + "」里面的 " + targets.length + " 个数据源延迟。", targets: targets });
    };
    function srcOrderList() { var o = Settings.get("srcRecentOrder", []); return Array.isArray(o) ? o : []; }
    function orderedSourceItems() {
      var merged = [], seen = new Set(), seenLink = new Set();
      function pushItem(m) {
        if (!m || m.implicit || !m.id || seen.has(m.id)) return;
        if (window.TvBox && TvBox.isTvBoxSource(m.id) && !TvBox.isLinkSource(m.id)) {
          var p = TvBox.parseSourceId(m.id);
          if (p && TvBox.findLink(p.linkId)) {
            var parentMid = TvBox.linkModuleId(p.linkId);
            if (seenLink.has(parentMid) || (allItems || []).some(function (x) { return x.id === parentMid; }) || true) return;
          }
        }
        var copy = Object.assign({}, m, { enabled: isCurItem(m) || m.enabled });
        var lid = linkIdOf(copy);
        if (lid) seenLink.add(TvBox.linkModuleId(lid));
        seen.add(copy.id); merged.push(copy);
      }
      (allItems || []).forEach(function (m) { if (m && !m.implicit) pushItem(m); });
      try {
        if (window.TvBox && TvBox.allLinks) {
          TvBox.allLinks().forEach(function (l) {
            var mid = TvBox.linkModuleId(l.id);
            if (!seenLink.has(mid)) pushItem({ id: mid, name: l.name, displayName: TvBox.linkDisplayName(l.id) || l.name, description: "TVBOX 影视仓", badge: "TVBOX", _tvLinkId: l.id });
          });
        }
      } catch (_) {}
      var order = srcOrderList();
      merged.sort(function (a, b) {
        var ac = isCurItem(a) ? 0 : 1, bc = isCurItem(b) ? 0 : 1;
        if (ac !== bc) return ac - bc;
        var ai = order.indexOf(a.id), bi = order.indexOf(b.id);
        if (ai < 0 && a._tvLinkId) ai = order.indexOf(TvBox.sourceId ? state.source : "") ;
        if (ai >= 0 || bi >= 0) return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
        return 0;
      });
      return merged;
    }
    var allItems = (state._allRaw || state._allMods || enabled || []).slice();

    function collectSites(lid) {
      var map = new Map();
      try {
        var cached = TvBox.linkSitesSync(lid) || [];
        cached.forEach(function (s) { if (s && s.idx != null) map.set(Number(s.idx), { idx: Number(s.idx), name: String(s.name || ("子源 " + (Number(s.idx) + 1))) }); });
      } catch (_) {}
      (allItems || []).forEach(function (x) {
        if (!x || !x.id || !window.TvBox) return;
        var p = TvBox.parseSourceId(x.id);
        if (p && p.linkId === lid && p.idx >= 0) {
          var prev = map.get(p.idx);
          map.set(p.idx, { idx: p.idx, name: String(x.displayName || x.name || (prev && prev.name) || ("子源 " + p.idx)) });
        }
      });
      var out = Array.from(map.values()).sort(function (a, b) { return a.idx - b.idx; });
      return out;
    }

    function rowElV6(m) {
      var kind = kindOf(m);
      var cur = isCurItem(m);
      var lid = linkIdOf(m);
      var badgeTxt = cur ? "当前使用" : "切换";
      var row = el('<div class="src-v6-item' + (cur ? " is-current" : "") + (cur ? " is-on" : " is-off") + '" role="button" tabindex="0">' +
        '<div class="src-v6-ico ' + (kind === "tvbox" ? "tv" : "ym") + '">' + esc((m.displayName || m.name || "?").charAt(0)) + '</div>' +
        '<div class="src-v6-body"><div class="src-v6-name">' + esc(m.displayName || m.name) + srcBadgeHtml(m) + '</div>' +
        '<div class="src-v6-desc">' + esc(m.description || (kind === "tvbox" ? "TVBOX 影视仓" : "优幕视频源")) + '</div></div>' +
        '<span class="src-v6-status ' + (cur ? "cur" : "off") + '">' + badgeTxt + '</span>' +
      '</div>');
      row.onclick = function () {
        if (lid && window.TvBox) {
          var sites = collectSites(lid);
          if (sites.length) {
            var p = TvBox.parseSourceId(state.source);
            var chosenIdx = (p && p.linkId === lid && p.idx >= 0) ? p.idx : sites[0].idx;
            var site = sites.filter(function (s) { return s.idx === chosenIdx; })[0] || sites[0];
            var sid = TvBox.sourceId(lid, site.idx);
            sh.close();
            switchHomeSource(sid, { name: site.name });
          } else {
            var mid = TvBox.linkModuleId(lid);
            sh.close();
            switchHomeSource(mid, { name: m.displayName || m.name });
          }
        } else {
          sh.close();
          switchHomeSource(m, { name: m.displayName || m.name });
        }
      };
      if (lid && window.TvBox) {
        var wrap = el('<div class="src-v6-with-kids"></div>');
        wrap.appendChild(row);
        var kidsBox = el('<div class="src-v6-kids-box"></div>');
        kidsBox.setAttribute("tabindex", "0");
        kidsBox.addEventListener("wheel", function (ev) {
          if (kidsBox.hidden || kidsBox.scrollHeight <= kidsBox.clientHeight + 2) return;
          var step = ev.deltaY * (ev.deltaMode === 1 ? 24 : 1);
          kidsBox.scrollTop += step;
          ev.preventDefault(); ev.stopPropagation();
        }, { passive: false });
        wrap.appendChild(kidsBox);
        kidsBox.hidden = false;
        var chev = el('<button type="button" class="src-v6-kids-toggle" title="展开 / 收起子源">收起子源</button>');
        chev.onclick = function (ev) { ev.stopPropagation(); kidsBox.hidden = !kidsBox.hidden; chev.classList.toggle("off", kidsBox.hidden); chev.textContent = kidsBox.hidden ? "展开子源" : "收起子源"; };
        row.querySelector(".src-v6-status").before(chev);

        function paintSites(sites) {
          kidsBox.replaceChildren();
          if (!sites.length) { kidsBox.innerHTML = '<div class="src-v6-kids-hint">正在获取子源列表…</div>'; return; }
          var grid = el('<div class="src-v6-kids-grid"></div>');
          sites.forEach(function (s) {
            var sid = TvBox.sourceId(lid, s.idx);
            var active = sid === state.source;
            var b = el('<button type="button" class="src-v6-kid-chip' + (active ? " active" : "") + '" title="' + esc(s.name) + '">' + esc(s.name) + '</button>');
            b.onclick = function (ev) {
              ev.stopPropagation();
              if (sid === state.source) { sh.close(); return; }
              sh.close();
              switchHomeSource(sid, { name: s.name });
            };
            grid.appendChild(b);
          });
          kidsBox.appendChild(grid);
        }
        paintSites(collectSites(lid));
        if (TvBox.inspectLink) {
          TvBox.inspectLink(lid, false).then(function (info) {
            if (!kidsBox.isConnected || !info || !Array.isArray(info.sites)) return;
            var list = info.sites.filter(function (s) { return s && s.idx != null; }).map(function (s) { return { idx: Number(s.idx), name: String(s.name || ("子源 " + s.idx)) }; }).sort(function (a, b) { return a.idx - b.idx; });
            if (list.length) paintSites(list);
          }).catch(function () {});
        }
        return wrap;
      }
      return row;
    }

    function draw() {
      filterBtns.forEach(function (b) { var on = b.getAttribute("data-k") === filter; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); });
      viewBtn.innerHTML = icon(gridMode ? "list" : "grid");
      viewBtn.setAttribute("aria-pressed", String(gridMode));
      listWrap.replaceChildren();
      var ordered = orderedSourceItems().filter(function (m) {
        var k = kindOf(m);
        return filter === "all" || k === filter;
      });
      if (ordered.length) {
        var boxList = el('<div class="src-v6-list' + (gridMode ? " is-grid" : "") + '"></div>');
        ordered.forEach(function (m) { boxList.appendChild(rowElV6(m)); });
        listWrap.appendChild(boxList);
      } else {
        listWrap.appendChild(el('<div class="source-sheet-empty">该分类下暂无视频源，点击下方「管理视频源」添加</div>'));
      }
      var first = listWrap.querySelector(".is-current");
      if (first) requestAnimationFrame(function () { if (listWrap.isConnected) listWrap.scrollTop = Math.max(0, first.getBoundingClientRect().top - listWrap.getBoundingClientRect().top + listWrap.scrollTop - 8); });
    }
    filterBtns.forEach(function (b) { b.onclick = function () { filter = b.getAttribute("data-k"); Settings.set("sourceSheetFilter", filter); paintProbeBtn(); draw(); }; });
    viewBtn.onclick = function () { gridMode = !gridMode; Settings.set("sourceSheetGrid", gridMode); draw(); if (sh.body) sh.body.scrollTop = 0; };
    var refresh = el('<button type="button" class="btn btn-block home-refresh-action" style="margin-top:10px">'+icon("refresh")+'刷新首页</button>');
    refresh.onclick=function(){sh.close();loadCats(true);loadCatalog(true);};
    body.appendChild(refresh);
    if(App.platform==="android"){
      var diagnostic=el('<button type="button" class="btn btn-block" style="margin-top:10px">'+icon("copy")+'复制封面诊断</button>');
      diagnostic.onclick=function(){call("device.posterDiagnostics").then(function(report){return call("device.copy",{text:String(report||"暂无封面诊断")});}).then(function(){toast("封面诊断已复制");},function(e){toast("无法读取诊断："+e.message);});};body.appendChild(diagnostic);
    }
    var manage = el('<button class="btn btn-block" style="margin-top:10px">' + icon("settings") + "管理视频源</button>");
    manage.onclick = function () { sh.close(); Router.push("sources"); };
    body.appendChild(manage);
    var sh = sheet({ title: "切换视频源", body: body });
    var closeBtn = sh.root.querySelector('.sheet-title [data-a="close"]');
    if (closeBtn && closeBtn.parentNode) closeBtn.parentNode.insertBefore(probeBtn, closeBtn);
    paintProbeBtn();
    draw();
    call("modules.list").then(function (ls) { if (sh.root && sh.root.isConnected) { allItems = (ls || []).slice(); state._allRaw = allItems; state._allMods = allItems.filter(function (m) { return !m.implicit; }); draw(); } }).catch(function () {});
  }

  infiniteScroll(root, function(){if(!autoFailed)loadMore();});
  pullRefresh(root, function () { if(!state.source)return false;HomeCache.data[catalogKey()] = null; return loadCatalog(true); });
  init();
};

function latencyGrade(ms){
  if(ms==null||!isFinite(ms))return {text:"不可用",state:"warn"};
  if(ms<600)return {text:"极快",state:"fast"};
  if(ms<1500)return {text:"流畅",state:"ok"};
  if(ms<3000)return {text:"一般",state:"ok"};
  return {text:"较慢",state:"warn"};
}

function showLatencyProbeSheet(opts){
  opts=opts||{};
  var targets=(opts.targets||[]).filter(function(t){return t&&t.id;});
  var title=opts.title||"一键测延迟";
  var body=el('<div class="source-probe latency-probe"><div class="probe-intro"><strong>'+esc(title)+'</strong><p>'+esc(opts.intro||"测试每个数据源的分类与首页目录响应延迟，数值越小越快；不代表每条播放线路均有效。")+'</p></div><div class="probe-progress" role="status"></div><div class="probe-results"></div><button class="btn btn-primary btn-block probe-run" type="button">重新测速</button></div>');
  var closed=false, runId=0;
  var sh=sheet({title:title,body:body,center:true,onClose:function(){closed=true;runId++;}});
  var status=body.querySelector(".probe-progress"), results=body.querySelector(".probe-results"), btn=body.querySelector(".probe-run");
  async function run(){
    var rev=++runId, list=targets.slice(), next=0, done=0, okCount=0, failCount=0;
    results.replaceChildren(); btn.disabled=true;
    if(!list.length){status.textContent="没有可测试的数据源";btn.disabled=false;return;}
    status.textContent="0 / "+list.length+" 已检测";
    var rows=list.map(function(t){
      var row=el('<article class="probe-row latency-row"><strong></strong><span class="probe-state">等待检测</span><div class="probe-metrics"></div></article>');
      row.querySelector("strong").textContent=t.name||t.id;
      row.querySelector(".probe-metrics").textContent=t.sub||"";
      results.appendChild(row);
      return {row:row,t:t};
    });
    async function worker(){
      while(!closed&&rev===runId&&next<list.length){
        var idx=next++, item=rows[idx], row=item.row, t=item.t;
        var badge=row.querySelector(".probe-state"), metrics=row.querySelector(".probe-metrics");
        badge.textContent="检测中…"; badge.removeAttribute("data-state");
        var started=Date.now();
        try{
          var r=await Promise.race([
            call("modules.probe",{id:t.id}),
            new Promise(function(_,reject){setTimeout(function(){reject(Error("响应超时"));},15000);})
          ]);
          if(closed||rev!==runId)return;
          var ms=(r&&typeof r.latencyMs==="number")?r.latencyMs:(Date.now()-started);
          var g=latencyGrade(ms);
          badge.textContent=g.text+" · "+ms+" ms"; badge.setAttribute("data-state",g.state);
          var extra=[];
          if(r&&r.catalogCount!=null)extra.push("目录 "+(r.catalogCount||0)+" 条");
          if(t.sub)extra.push(t.sub);
          metrics.textContent=extra.length?extra.join(" · "):"响应正常";
          okCount++;
        }catch(e){
          if(closed||rev!==runId)return;
          badge.textContent="不可用"; badge.setAttribute("data-state","warn");
          metrics.textContent=(t.sub?t.sub+" · ":"")+String(e&&e.message||e||"检测失败").slice(0,90);
          failCount++;
        }
        status.textContent=(++done)+" / "+list.length+" 已检测";
      }
    }
    await Promise.all(Array.from({length:Math.min(6,list.length)},worker));
    if(!closed&&rev===runId){btn.disabled=false;status.textContent="检测完成 · "+okCount+" 个可用"+(failCount?" · "+failCount+" 个失败":"");}
  }
  btn.onclick=run; run();
}


/* ================= TVBox folder drill-down (AVBox tag == "folder") ================= */
Pages.folder = function (root, params) {
  params = params || {};
  root.classList.add("folder-page");
  root.innerHTML = '<div class="topbar"><button class="icon-btn" id="back">' + icon("back") + '</button><span class="topbar-title">' + esc(params.title || "目录列表") + '</span></div><div id="folder-body" style="padding:12px"></div>';
  root.querySelector("#back").onclick = function () { Router.back(); };
  var st = { page: 1, items: [], hasMore: false, loading: false }, box = root.querySelector("#folder-body");
  function load(reset) {
    if (st.loading) return;
    if (reset) { st.page = 1; st.items = []; st.hasMore = false; box.innerHTML = '<div class="loading-box"><div class="spinner"></div></div>'; }
    st.loading = true;
    call("source.catalog", { source: params.source, category: params.folderId || "", page: st.page, filters: {} }).then(function (res) {
      st.loading = false;
      if (!root.__alive || !root.isConnected) return;
      var arr = Array.isArray(res) ? res : (res && res.items) || [];
      st.hasMore = !!(res && res.hasMore);
      if (reset) box.innerHTML = "";
      if (reset && !arr.length) {
        box.appendChild(emptyView("该目录暂时没有内容", "film", '<button class="btn btn-primary" id="f-retry">重试</button>'));
        var rb = box.querySelector("#f-retry"); if (rb) rb.onclick = function () { load(true); };
        return;
      }
      var grid = box.querySelector(".card-grid");
      if (!grid) { grid = el('<div class="card-grid"></div>'); box.appendChild(grid); }
      var seen = new Set(st.items.map(function (d) { return String(d.id); }));
      arr.forEach(function (d) { if (seen.has(String(d.id))) return; seen.add(String(d.id)); st.items.push(d); grid.appendChild(dramaCard(d, params.source)); });
      var foot = box.querySelector(".feed-status");
      if (!foot) { foot = el('<div class="load-more feed-status" style="text-align:center;padding:14px;color:var(--muted)"></div>'); box.appendChild(foot); }
      foot.textContent = st.hasMore ? "点击加载更多" : "没有更多了";
      foot.onclick = function () { if (st.hasMore && !st.loading) { st.page++; load(false); } };
    }).catch(function (e) {
      st.loading = false;
      if (!root.__alive) return;
      if (reset) { box.innerHTML = ""; box.appendChild(errorView("目录加载失败：" + e.message, function () { load(true); })); }
      else toast(e.message);
    });
  }
  load(true);
};

function dramaCard(d, source) {
  var card = el('<div class="card">' +
    '<div class="card-cover">' + coverImg(d.cover || d.coverUrl || d.poster || d.pic, coverBase(source,d.coverReferer || d.referer || ""), d.title || d.name) +
    (d.remark ? '<div class="card-remark">' + esc(d.remark) + "</div>" : "") +
    (d.onlineDate ? '<div class="card-badge">' + esc(String(d.onlineDate).slice(0, 4)) + "</div>" : "") +
    '<span class="card-hover-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.2v13.6c0 .8.9 1.3 1.6.8l10.4-6.8c.6-.4.6-1.2 0-1.6L9.6 4.4c-.7-.5-1.6 0-1.6.8z"/></svg></span>' +
    "</div>" +
    '<div class="card-title" title="'+esc(d.title || d.name || "")+'">' + esc(d.title || d.name || "") + "</div>" +
    '<small class="card-linear-meta">' + esc([d.remark, d.onlineDate ? String(d.onlineDate).slice(0,4) : "", d.subtitle || d.typeName || ""].filter(Boolean).join(" · ") || "查看影视详情") + "</small></div>");
  sourceCover(card.querySelector(".card-cover"),d,source);
  card.onclick = function () {
    if (window.TvBox && typeof window.tbOpenCard === "function" && (TvBox.isTvBoxSource(source) || d.action || (d.tag === "folder"))) {
      var openIt = function () {
        Promise.resolve(window.tbOpenCard(d, source)).then(function (handled) {
          if (handled) return;
          Router.push("detail", { source: source, sourceId: d.sourceId || String(d.id||"").replace(new RegExp("^"+source+":"),""), drama: d });
        }).catch(function (e) { toast((e && e.message) || String(e)); });
      };
      if (d.action || d.tag === "folder") openIt();
      else animateSharedCover(card.querySelector(".card-cover"), openIt);
      return;
    }
    animateSharedCover(card.querySelector(".card-cover"),function(){Router.push("detail", { source: source, sourceId: d.sourceId || String(d.id||"").replace(new RegExp("^"+source+":"),""), drama: d });});
  };
  return card;
}

/* ================= SEARCH ================= */
Pages.search = function(root,params){
  root.classList.add("search-page","search-pager-page");
  var modules=[], tabs=[], active=0, generation=0, keyword="", states=[], views=[], allBatch=false, ready, rawList=[], curLid="", curLinkName="", tvSites=[], forceGlobal=false, scopeSetting="";
  root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><div class="searchbar">'+icon("search")+'<input id="q" placeholder="搜索影视…" enterkeyhint="search"></div><button class="btn btn-primary btn-sm" id="go">搜索</button></div><div class="tv-scope-bar" hidden></div><div class="search-scope-row"><div class="search-scope-tabs" role="tablist" aria-label="搜索范围"></div><button class="scope-expand" hidden>展开全部 '+icon("chevDown")+'</button></div><div class="search-pager"><div class="search-track"></div><div class="search-history-pane"></div></div>';
  var input=root.querySelector("#q"), tabbar=root.querySelector(".search-scope-tabs"), viewport=root.querySelector(".search-pager"), track=root.querySelector(".search-track"), history=root.querySelector(".search-history-pane");
  root.querySelector("#back").onclick=function(){Router.back();};
  var tvBar=root.querySelector(".tv-scope-bar");
  var expand=root.querySelector(".scope-expand");expand.hidden=!isDesktop();expand.onclick=function(){showScopes(expand,false);};
  var jumpSelection=0;
  function currentGroupIndex(){if(!tabs[0]||!keyword)return -1;if(jumpSelection)return jumpSelection;var pane=tabs[0].pane,pr=pane.getBoundingClientRect(),line=pr.top+Math.min(32,pr.height/4),best=-1;if(pane.scrollTop>0&&pane.scrollTop+pane.clientHeight>=pane.scrollHeight-2){var last=allOrder().slice(-1)[0];return states.indexOf(last)+1;}allOrder().forEach(function(x){var i=states.indexOf(x),v=x.views.find(function(v){return pane.contains(v.box);});if(v){var r=v.box.getBoundingClientRect();if(r.top<=line&&r.bottom>pr.top)best=i+1;else if(best<0&&r.bottom>pr.top&&r.top<pr.bottom)best=i+1;}});return best;}
  function showScopes(anchor,jump){if(!tabs.length)return;var body=el('<div class="scope-menu"><div class="app-menu-caption">'+(jump?"定位到全部结果中的视频源":"切换搜索范围")+'</div><div class="scope-menu-list"></div></div>');var list=body.lastChild,highlight=jump?currentGroupIndex():active;
    (jump?allOrder().map(function(x){return tabs[states.indexOf(x)+1];}):tabs).forEach(function(t,j){var i=jump?tabs.indexOf(t):j,x=states[i-1];var b=el('<button class="app-menu-option'+(highlight===i?' chosen':'')+'"><span>'+esc(t.name)+(t.m?srcBadgeHtml(t.m):"")+'</span>'+ (jump&&x?'<small>'+x.items.length+' 部</small>':(!jump&&active===i?icon("check"):icon("chevRight")))+'</button>');b.onclick=function(){sh.close();if(!jump){select(i,true);return;}if(!keyword||!states[i-1])return;build(0);var pane=tabs[0].pane,group=states[i-1].views.find(function(v){return pane.contains(v.box);});if(group){jumpSelection=i;pane.scrollTo({top:pane.scrollTop+group.box.getBoundingClientRect().top-pane.getBoundingClientRect().top-8,behavior:"smooth"});}};list.appendChild(b);});
    var sh=sheet({title:jump?"跳转到视频源":"全部搜索范围",body:body,menuAnchor:anchor});var selected=list.querySelector(".chosen");if(selected)requestAnimationFrame(function(){var sc=sh.body;sc.scrollTop+=selected.getBoundingClientRect().top-sc.getBoundingClientRect().top-(sc.clientHeight-selected.offsetHeight)/2;});}
  function alive(id){return root.__alive!==false&&id===generation;}
  function select(index,animate,remote){
    if(!tabs.length)return; active=Math.max(0,Math.min(tabs.length-1,index));
    track.classList.toggle("no-slide",!animate);track.style.transform="translateX("+(-active*100)+"%)";
    tabs.forEach(function(t,i){t.button.classList.toggle("active",i===active);t.button.setAttribute("aria-selected",String(i===active));t.button.tabIndex=i===active?0:-1;t.pane.setAttribute("aria-hidden",String(i!==active));t.pane.inert=i!==active;});
    var b=tabs[active].button;tabbar.scrollLeft=Math.max(0,b.offsetLeft+(b.offsetWidth-tabbar.clientWidth)/2);
    if(keyword){ensureActive();scheduleSearchFill();}if(root.__syncTop)root.__syncTop();if(animate&&!remote&&window.WatchTogether)WatchTogether.view("search",{scope:active===0?"all":tabs[active].m.id});
  }
  function linkKeyOf(m){
    if(!m||!window.TvBox)return "";
    try{
      if(TvBox.isLinkSource(m.id))return TvBox.linkIdOfModule(m.id);
      if(TvBox.isTvBoxSource(m.id)){var p=TvBox.parseSourceId(m.id);return p?p.linkId:"";}
    }catch(_){}
    return m.linkId||m._tvLinkId||"";
  }
  function paintTvBar(){
    if(!tvBar)return;
    if(!curLid||scopeMode!=="repo"){tvBar.hidden=true;tvBar.innerHTML="";return;}
    tvBar.hidden=false;
    tvBar.innerHTML='<div class="tv-scope-title" title="'+esc(curLinkName)+'">'+icon("grid")+'<span>'+esc(curLinkName||"当前 TVBOX 源")+'</span><em>'+tvSites.length+' 个子源</em></div>'+
      '<div class="tv-scope-switch" role="group" aria-label="搜索视频源范围"><button type="button" class="'+(scopeMode==="repo"?"on":"")+'" data-m="repo">本柜子源</button><button type="button" class="'+(scopeMode==="global"?"on":"")+'" data-m="global">全部视频源</button></div>';
    tvBar.querySelectorAll("[data-m]").forEach(function(b){b.onclick=function(){var next=b.getAttribute("data-m");if(next===scopeMode)return;switchScope(next);};});
  }
  function switchScope(next){
    scopeMode=next==="repo"?"repo":"global";forceGlobal=scopeMode==="global";
    setup(rawList,true);
    if(keyword)search();
  }
  root.__searchScopeInfo=function(){return {mode:scopeMode,linkId:curLid,linkName:curLinkName,moduleIds:modules.map(function(m){return m.id;}),active:active,activeName:tabs[active]&&tabs[active].name,tabsCount:tabs.length,statesCount:states.length,groupNames:states.map(function(x){return x.m.displayName||x.m.name;})};};
  function setup(list,keepMode){
    rawList=list||rawList||[];
    var __pluginMid=(window.PluginHub&&PluginHub.activeModuleId)?PluginHub.activeModuleId():"";
    if(__pluginMid){rawList=rawList.filter(function(m){return m.id===__pluginMid;}).map(function(m){var c=Object.assign({},m);c.enabled=true;c.searchable=true;return c;});if(!rawList.length)rawList=[{id:__pluginMid,name:__pluginMid==="hongguo"?"红果短剧":__pluginMid,displayName:__pluginMid==="hongguo"?"红果短剧":__pluginMid,enabled:true,searchable:true}]};
    var allEnabled=rawList.filter(function(m){return m.enabled;});
    allEnabled.forEach(function(m){SourceInfo[m.id]=m;});
    var parents=allEnabled.filter(function(m){return !m.implicit;});
    // Search targets the actual sub-sources inside each enabled TVBOX repository, not the repository shell itself.
    var expanded=[], seenIds=new Set();
    parents.forEach(function(m){
      function add(x){if(x&&!seenIds.has(x.id)){seenIds.add(x.id);expanded.push(x);}}
      if(m.kind==="tvbox-link"||m.isGroup){
        var kids=allEnabled.filter(function(c){return c.implicit&&c.parentId===m.id;});
        if(kids.length){kids.forEach(add);return;}
      }
      add(m);
    });
    var repoModules=expanded.filter(function(m){return m.searchable!==false&&m.searchable!==0;});
    var current=(params&&params.source)||Settings.get("currentSource", "");
    scopeSetting=current;
    // Resolve the current TVBOX repository link from either a link id or one of its child sub-source ids.
    var curTv=null, detectedLid="";
    if(current&&window.TvBox){try{var tp=TvBox.parseSourceId(current);if(tp&&tp.linkId)detectedLid=tp.linkId;}catch(_){}}
    if(!detectedLid){for(var ci=0;ci<allEnabled.length;ci++){var am=allEnabled[ci];if(am.id===current){var lk=linkKeyOf(am);if(lk&&(am.kind==="tvbox-link"||am.isGroup||am.kind==="tvbox-site"||am.kind==="tvbox")){detectedLid=lk;curTv=am;break;}}}}
    curLid=detectedLid;curLinkName="";tvSites=[];
    if(curLid){
      var linkMod=allEnabled.find(function(m){return (m.kind==="tvbox-link"||m.isGroup)&&linkKeyOf(m)===curLid;})||allEnabled.find(function(m){return linkKeyOf(m)===curLid;});
      curLinkName=(linkMod&&(linkMod.displayName||linkMod.name))||(curTv&&(curTv.parentName))||"TVBOX 影视仓";
      if(window.TvBox){try{curLinkName=TvBox.linkDisplayName(curLid)||curLinkName;}catch(_){}}
      var siteMap=new Map();
      try{(TvBox.linkSitesSync(curLid)||[]).forEach(function(st){if(st&&st.idx!=null){var ix=Number(st.idx);siteMap.set(ix,{idx:ix,site:st});}});}catch(_){}
      allEnabled.forEach(function(c){var k=linkKeyOf(c);if(k!==curLid)return;var p=(window.TvBox&&TvBox.isTvBoxSource(c.id))?TvBox.parseSourceId(c.id):null;var ix=p&&p.idx>=0?p.idx:c.idx;if(ix==null||ix<0)return;if(!siteMap.has(ix))siteMap.set(ix,{idx:Number(ix),mod:c});else if(!siteMap.get(ix).mod)siteMap.get(ix).mod=c;});
      tvSites=Array.from(siteMap.values()).sort(function(a,b){return a.idx-b.idx;}).map(function(it){
        var m=it.mod||{},st=it.site||{},ix=it.idx;
        var id=m.id||(window.TvBox&&TvBox.sourceId(curLid,ix));
        var nm=m.displayName||m.name||(st&&st.name)||("子源 "+(ix+1));
        var o=Object.assign({badge:"TVBOX",sourceType:"tvbox",kind:"tvbox-site",enabled:true},st,m,{id:id,name:nm,displayName:nm,parentId:m.parentId||TvBox.linkModuleId(curLid),parentName:curLinkName,searchable:st.searchable===0||st.searchable===false?false:true});
        SourceInfo[o.id]=o;return o;
      }).filter(function(x){return !!x.id;});
    }
    if(curLid&&tvSites.length&&(!forceGlobal||(scopeMode==="repo"&&keepMode))){scopeMode="repo";}
    else if(forceGlobal){scopeMode="global";}
    else{scopeMode=curLid&&tvSites.length?"repo":"global";}
    if(scopeMode==="repo"){modules=tvSites.slice();}
    else{
      modules=repoModules;
      var idx=modules.findIndex(function(m){return m.id===current||m.parentId===current;});
      if(idx>0)modules.unshift(modules.splice(idx,1)[0]);
    }
    modules.forEach(function(m){SourceInfo[m.id]=m;});
    tabs=[{name:scopeMode==="repo"?"全部子源":"全部"}].concat(modules.map(function(m){return {name:m.displayName||m.name||m.id,m:m};}));
    tabbar.innerHTML="";track.innerHTML="";
    tabs.forEach(function(t,i){
      t.button=el('<button class="scope-tab" role="tab" id="scope-'+i+'" aria-controls="scope-pane-'+i+'">'+esc(t.name)+(t.m?srcBadgeHtml(t.m):"")+(i===0?'<span class="scope-all-arrow" aria-hidden="true">'+icon("chevDown")+'</span>':"")+'</button>');
      t.button.onclick=function(){if(i===0&&active===0){showScopes(t.button,true);return;}select(i,true);};t.button.onkeydown=function(e){if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();select(active+(e.key==="ArrowRight"?1:-1),true);tabs[active].button.focus();}};tabbar.appendChild(t.button);
      t.pane=el('<div class="search-result-pane" role="tabpanel" id="scope-pane-'+i+'" aria-labelledby="scope-'+i+'"></div>');track.appendChild(t.pane);
      infiniteScroll(t.pane,function(){if(keyword&&!allBatch&&!states.some(function(x){return x.loading;}))next(i);},function(){return active===i&&!!keyword;});
      if(i===0){["wheel","touchstart","pointerdown","keydown"].forEach(function(k){t.pane.addEventListener(k,function(){jumpSelection=0;},{passive:true});});}
      t.pane.addEventListener("scroll",function(){if(queued)return;queued=true;requestAnimationFrame(function(){queued=false;if(active===i&&keyword&&t.pane.scrollTop>0&&t.pane.scrollTop+t.pane.clientHeight>=t.pane.scrollHeight-100)next(i);});},{passive:true});
      t.pane.addEventListener("wheel",function(e){if(active===i&&keyword&&e.deltaY>0&&t.pane.scrollTop+t.pane.clientHeight>=t.pane.scrollHeight-3)next(i);},{passive:true});
    });
    var defaultTab=(scopeMode==="repo"||params&&params.scope==="all")?0:(modules.length?1:0);
    select(defaultTab,false);
    paintTvBar();
  }
  function scheduleSearchFill(){var t=tabs[active];if(t&&t.pane.__checkPagination)t.pane.__checkPagination();}
  root.__checkPagination=scheduleSearchFill;
  function loadModules(){tabbar.innerHTML='<span class="scope-loading">正在读取视频源…</span>';return call("modules.list").then(setup).catch(function(e){tabbar.innerHTML="";tabbar.appendChild(errorView(e.message,function(){ready=loadModules();}));throw e;});}
  ready=loadModules();ready.catch(function(){});root.__watchView=function(v){ready.then(function(){if(!root.__alive||!root.isConnected)return;var i=v.scope==="all"?0:tabs.findIndex(function(t){return t.m&&t.m.id===v.scope;});if(i>=0)select(i,true,true);}).catch(function(){});};
  function renderHistory(){var id=generation;call("searchHistory.list").then(function(list){if(!alive(id)||keyword)return;history.innerHTML='<div class="search-history"><div class="hd">搜索历史 <span class="sp"></span><button class="btn btn-sm" id="clear-h">清空</button></div><div class="tag-cloud"></div></div>';var box=history.querySelector(".tag-cloud");(list||[]).forEach(function(q){var c=el('<div class="history-chip"><button class="chip">'+esc(q)+'</button><button class="history-delete" aria-label="删除搜索历史：'+esc(q)+'">'+icon("close")+'</button></div>');c.firstChild.onclick=function(){input.value=q;search();};c.lastChild.onclick=function(){call("searchHistory.remove",{query:q}).then(renderHistory).catch(function(e){toast(e.message);});};box.appendChild(c);});history.querySelector("#clear-h").onclick=function(){call("searchHistory.clear").then(renderHistory);};}).catch(function(){});}
  function group(x,all){
    var box=el('<section class="search-group"><div class="search-group-head"><strong>'+esc(x.m.displayName||x.m.name||x.m.id)+'</strong>'+srcBadgeHtml(x.m)+'<span class="search-count"></span></div><div class="card-grid"></div><div class="search-group-footer"><span class="search-status"></span><button class="btn btn-sm search-more">加载更多</button></div></section>');
    if(!all)box.classList.add("single-source");
    var v={box:box,grid:box.querySelector(".card-grid"),count:box.querySelector(".search-count"),status:box.querySelector(".search-status"),button:box.querySelector(".search-more"),rendered:0};
    v.button.onclick=function(){load(x,generation);};x.views.push(v);update(x);return box;
  }
  function update(x){
    x.views.forEach(function(v){while(v.rendered<x.items.length){v.grid.appendChild(dramaCard(x.items[v.rendered++],x.m.id));}v.count.textContent=x.items.length+" 部";v.status.textContent=x.loading?"正在搜索…":x.accountBlocked?"该来源需要账号或网站验证，搜索已暂停":x.error?"搜索失败："+x.error:x.page===0?"等待搜索":x.more?"还有更多结果":x.items.length?"已显示全部结果":"没有找到相关内容";if(x.warning&&!x.loading&&!x.error)v.status.textContent+=" · "+x.warning;v.status.classList.toggle("search-account-blocked",!!x.accountBlocked);v.status.setAttribute("role","status");v.button.hidden=x.accountBlocked||x.loading||(!x.more&&!x.error);v.button.textContent=x.error?"重试":x.page===0?"开始搜索":"加载更多";});
    var footer=views[0]&&views[0].footer;if(footer){sortAllGroups();var pending=states.some(function(s){return s.more&&!s.error&&!s.loading;});footer.disabled=allBatch||!pending;footer.hidden=!pending&&!allBatch;footer.textContent=allBatch?"正在加载各视频源…":"加载全部来源的更多结果";}
  }
  // Keep source tabs and single-source panes stable; reorder only the All results groups.
  function allOrder(){return states.slice().sort(function(a,b){function rank(x){return x.items.length?0:(x.loading||(!x.page&&!x.error&&!x.accountBlocked))?1:2;}return rank(a)-rank(b);});}
  function sortAllGroups(){var pane=tabs[0]&&tabs[0].pane,footer=views[0]&&views[0].footer;if(!pane||!footer)return;var ordered=allOrder().map(function(x){return x.views.find(function(v){return v.box.parentNode===pane;});}).filter(Boolean).map(function(v){return v.box;});var cursor=pane.firstElementChild;ordered.forEach(function(box){if(box!==cursor)pane.insertBefore(box,cursor||footer);cursor=box.nextElementSibling;});}
  function build(i){if(views[i])return;var pane=tabs[i].pane;pane.innerHTML="";var view=views[i]={};if(!states.length){pane.innerHTML=emptyView("没有已启用的视频源","search");return;}if(i===0){states.forEach(function(x){pane.appendChild(group(x,true));});view.footer=el('<button class="btn btn-primary search-all-more">加载全部来源的更多结果</button>');view.footer.onclick=function(){next(0);};pane.appendChild(view.footer);update(states[0]);}else pane.appendChild(group(states[i-1],false));}
  function load(x,id){
    if(!alive(id)||x.accountBlocked||x.loading||(!x.more&&!x.error))return Promise.resolve();
    x.loading=true;x.error="";update(x);
    return Promise.race([
      call("source.search",{source:x.m.id,query:keyword,page:x.page+1}),
      new Promise(function(_,reject){setTimeout(function(){reject(Error("该数据源响应超时"));},12000);})
    ]).then(function(res){if(!alive(id))return;var list=Array.isArray(res)?res:res&&res.items||[];var added=0;list.forEach(function(d){if(!d)return;var key=d.sourceId!=null?String(d.sourceId):d.id!=null?String(d.id):JSON.stringify([d.title||d.name,d.cover||d.coverUrl]);if(x.seen.has(key))return;x.seen.add(key);x.items.push(d);added++;});x.page++;x.more=!!(res&&res.hasMore)&&added>0;x.warning=res&&res.warning||"";if(res&&res.hasMore&&!added)x.warning="该来源未返回新结果，已停止重复分页";}).catch(function(e){if(alive(id)){if(e.loginRequired){x.accountBlocked=true;x.more=false;x.error="";}else x.error=e.message||String(e);}}).finally(function(){if(alive(id)){x.loading=false;update(x);scheduleSearchFill();}});
  }
  function batch(first){
    if(allBatch)return;var id=generation,pending=states.filter(function(x){return x.more&&!x.loading&&!x.error&&(!first||x.page===0);});if(!pending.length)return;
    allBatch=true;update(pending[0]);var cursor=0;
    function worker(){if(!alive(id)||cursor>=pending.length)return Promise.resolve();var x=pending[cursor++];if(first&&x.page>0)return worker();return load(x,id).then(worker);}
    Promise.all(Array.from({length:Math.min(6,pending.length)},worker)).finally(function(){if(alive(id)){allBatch=false;states.forEach(update);scheduleSearchFill();}});
  }
  function ensureActive(){build(active);if(active===0)batch(true);else{var x=states[active-1];if(x&&!x.accountBlocked&&!x.page&&!x.error)load(x,generation);}}
  function next(i){if(!keyword||!root.isConnected||i!==active)return;if(i===0)batch(false);else{var x=states[i-1];if(x&&x.more&&!x.error)load(x,generation);}}
  function search(){var q=input.value.trim();if(!q)return;if(window.WatchTogether)WatchTogether.search(q);var id=++generation;keyword=q;jumpSelection=0;states=[];views=[];allBatch=false;input.blur();ready.then(function(){if(!alive(id))return;states=modules.map(function(m){return {m:m,page:0,more:true,loading:false,accountBlocked:false,error:"",warning:"",items:[],seen:new Set(),views:[]};});views=[];allBatch=false;tabs.forEach(function(t){t.pane.innerHTML="";t.pane.scrollTop=0;});history.hidden=true;track.classList.add("results-on");ensureActive();if(root.__syncTop)root.__syncTop();}).catch(function(e){if(alive(id)){keyword="";history.hidden=false;history.innerHTML="";history.appendChild(errorView(e.message,function(){ready=loadModules();ready.then(search).catch(function(){});}));}});}
  // Horizontal gesture arbitration: vertical scrolling stays native, horizontal motion moves the pager.
  var drag=null,suppressClick=0;
  viewport.addEventListener("pointerdown",function(e){if(!keyword||e.button!==0||e.target.closest("button,input,textarea"))return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,axis:"",start:performance.now()};});
  viewport.addEventListener("pointermove",function(e){if(!drag||drag.id!==e.pointerId)return;var dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.axis&&Math.max(Math.abs(dx),Math.abs(dy))>10){drag.axis=Math.abs(dx)>Math.abs(dy)*1.25?"x":"y";if(drag.axis==="x"){try{viewport.setPointerCapture(e.pointerId);}catch(_){}track.classList.add("no-slide");if(active>0)build(active-1);if(active<tabs.length-1)build(active+1);}}if(drag.axis!=="x")return;drag.dx=dx;if((active===0&&dx>0)||(active===tabs.length-1&&dx<0))dx*=.23;track.style.transform="translateX(calc("+(-active*100)+"% + "+dx+"px))";if(e.cancelable)e.preventDefault();});
  function finish(e,cancel){if(!drag||drag.id!==e.pointerId)return;var d=drag;drag=null;if(d.axis!=="x")return;suppressClick=Date.now()+350;var threshold=Math.min(90,viewport.clientWidth*.23),swipe=Math.abs(d.dx)>threshold||(Math.abs(d.dx)>30&&Math.abs(d.dx)/Math.max(1,performance.now()-d.start)>.45);select(active+(!cancel&&swipe?(d.dx<0?1:-1):0),true);}
  viewport.addEventListener("pointerup",function(e){finish(e,false);});viewport.addEventListener("pointercancel",function(e){finish(e,true);});viewport.addEventListener("lostpointercapture",function(e){if(e.target===viewport)finish(e,true);});viewport.addEventListener("click",function(e){if(Date.now()<suppressClick){e.preventDefault();e.stopPropagation();}},true);
  // The pager scrolls internally, so save each panel before its DOM is detached.
  var savedScroll=null;
  root.__suspend=function(){savedScroll={panes:tabs.map(function(t){return t.pane.scrollTop;}),history:history.scrollTop,tabbar:tabbar.scrollLeft};};
  root.__resume=function(){var nowCur=Settings.get("currentSource", "");if(nowCur!==scopeSetting){setup(rawList,false);if(keyword){search();return;}}if(!savedScroll)return;var saved=savedScroll;function restore(){if(!root.isConnected)return;tabs.forEach(function(t,i){t.pane.scrollTop=saved.panes[i]||0;});history.scrollTop=saved.history;tabbar.scrollLeft=saved.tabbar;if(root.__syncTop)root.__syncTop();}restore();requestAnimationFrame(restore);};
  root.querySelector("#go").onclick=search;input.addEventListener("keydown",function(e){if(e.key==="Enter")search();});renderHistory();if(params&&params.query){input.value=params.query;search();}else setTimeout(function(){if(root.isConnected)input.focus();},150);
};

/* ================= DETAIL ================= */
Pages.detail = function (root, params) {
  var source = params.source, sourceId = params.sourceId;
  root.classList.add("detail-page");
  var summary = params.drama || {};
  var state = { drama: null, chapters: [], lines: [], activeLine: 0, epShort: true, lineLoading: false, fav: false, progress: {}, history: null, rangeStart: 0, result: null, curSeasonId: String(sourceId || "") };

  function detailWebUrl(d){
    var candidates=[d.pageUrl,d.detailUrl,d.webUrl,d.originalUrl,summary.pageUrl,summary.detailUrl,summary.webUrl,summary.originalUrl,sourceId];
    var base=coverBase(source,"");
    for(var i=0;i<candidates.length;i++){var v=candidates[i];if(typeof v!=="string"||!v.trim()||(!/^https?:\/\//i.test(v)&&!/^\/(?!\/)/.test(v)))continue;try{var u=new URL(v,base||undefined);if(/^https?:$/.test(u.protocol)&&!u.username&&!u.password&&!/^(localhost|127\.|0\.|\[::1\])/i.test(u.hostname))return u.href;}catch(_){} }
    return "";
  }
  function renderShell() {
    var d = state.drama || summary;
    var cover = d.cover || d.coverUrl || d.poster || d.pic || "";
    root.innerHTML =
       '<div class="topbar detail-topbar">' +
      '<button class="icon-btn" id="back">' + icon("back") + "</button>" +
      '<span class="topbar-title">影视详情</span><span class="sp"></span><button type="button" class="icon-btn detail-browser" id="detail-browser" title="在浏览器中打开" aria-label="在浏览器中打开影视详情">'+icon("external")+'</button></div>' +
      '<div class="detail-stage-wrap">' +
      '<div class="detail-hero"><div class="bg" style="background-image:url(\'' + esc(px(cover, d.coverReferer || d.referer || "")) + '\')"></div>' +
      '<div class="fg">' +
      '<div class="detail-cover">' + coverImg(cover, d.coverReferer || d.referer || "", d.title || d.name) + "</div>" +
      '<div class="detail-info"><div class="detail-kicker">优幕片库 · 高清在线观看</div><div class="detail-title">' + esc(d.title || d.name || "加载中…") + "</div>" +
      '<div class="detail-meta" id="meta"></div><div class="detail-tags" id="tags"></div></div></div></div>' +
      '<div class="detail-content"><div class="detail-actions detail-actions-v4" id="actions"></div>' +
      '<div class="detail-crew-wrap" id="overview"></div>' +
      '<div class="detail-desc" id="desc"></div>' +
      '<div id="hg-seasons-sec" class="hg-seasons-sec" style="display:none"></div>' +
      '<div id="hg-reserve-sec" class="hg-reserve-sec" style="display:none"></div>' +
      '<div class="detail-eps-card detail-eps-v4"><div class="eps-head-v4"><div class="eps-card-title"><span class="eps-bar"></span><span>剧集选集</span><small id="eps-count-tip"></small></div><div class="eps-tools-v4" id="ep-tools-v4"></div></div><div class="line-tabs-wrap" id="line-tabs" hidden></div><div id="eps"></div></div></div></div>';
    sourceCover(root.querySelector(".detail-cover"),d,source);bindTitleCopy(root.querySelector(".detail-title"),d.title||d.name);
    root.querySelector("#back").onclick = function () { Router.back(); };
    var browser=root.querySelector("#detail-browser");browser.onclick=function(){var url=detailWebUrl(state.drama||summary);if(!url){toast("该视频源未提供可访问的网页详情地址");return;}call("device.openExternal",{url:url}).catch(function(e){toast(e.message);});};
    topbarScrollWatch(root);
  }

  function clampBox(host, html, extraCls) {
    if (!host) return;
    if (!html) { host.innerHTML = ""; host.style.display = "none"; return; }
    host.style.display = "";
    host.innerHTML = '<div class="clamp-text' + (extraCls ? " " + extraCls : "") + '">' + html + '</div><button type="button" class="clamp-toggle" hidden>展开</button>';
    var txt = host.querySelector(".clamp-text"), btn = host.querySelector(".clamp-toggle");
    function sync() {
      if (!host.isConnected || !txt) return;
      var over = txt.scrollHeight > txt.clientHeight + 2;
      btn.hidden = !(over || host.classList.contains("open"));
      btn.textContent = host.classList.contains("open") ? "收起" : "展开";
    }
    btn.onclick = function (e) { e.preventDefault(); e.stopPropagation(); host.classList.toggle("open"); sync(); };
    requestAnimationFrame(sync); setTimeout(sync, 120); setTimeout(sync, 420);
    host.__syncClamp = sync;
  }
  function renderInfo() {
    var d = state.drama;
    var meta = [];
    if (d.onlineDate) meta.push(esc(d.onlineDate));
    if (d.categoryName) meta.push(esc(d.categoryName));
    if (d.totalEpisode || d.episodeCount) meta.push("共 " + (d.totalEpisode || d.episodeCount) + " 集");
    if (d.channelName) meta.push(esc(d.channelName));
    if (d.heat) meta.push("热度 " + esc(d.heat));
    clampBox(root.querySelector("#meta"), meta.join(" · "));

    var tagHtml = (d.tags || []).filter(Boolean).slice(0, 10).map(function (t) { return '<span class="t">' + esc(t) + "</span>"; }).join("");
    clampBox(root.querySelector("#tags"), tagHtml, "tag-clamp");

    var ov = root.querySelector("#overview");
    if (ov) {
      var fields = [["导演", d.director, 1], ["主演", d.actors, 1], ["地区", d.area], ["年份", d.year], ["语言", d.lang], ["类型", d.typeName || d.typeName === 0 ? d.typeName : ""], ["评分", d.score], ["状态", d.remark]];
      var cells = [];
      fields.forEach(function (f) { if (f[1] !== undefined && f[1] !== null && String(f[1]).trim() !== "") cells.push('<div class="crew-cell' + (f[2] ? " crew-wide" : "") + '"><span>' + f[0] + '</span><strong>' + esc(String(f[1])) + '</strong></div>'); });
      ov.hidden = !cells.length;
      ov.innerHTML = cells.length ? '<div class="crew-grid">' + cells.join("") + '</div>' : "";
    }

    var descText = d.desc || d.intro || "";
    var desc = root.querySelector("#desc");
    if (descText) {
      desc.innerHTML = '<div class="detail-section-label">故事简介</div><div class="txt">' + esc(descText) + '</div><button type="button" class="more">展开</button>';
      var dMore = desc.querySelector(".more"), dTxt = desc.querySelector(".txt");
      function syncDesc() {
        if (!desc.isConnected || !dTxt) return;
        var over = dTxt.scrollHeight > dTxt.clientHeight + 2;
        dMore.hidden = !(over || desc.classList.contains("open"));
        dMore.textContent = desc.classList.contains("open") ? "收起" : "展开";
      }
      dMore.onclick = function () { desc.classList.toggle("open"); syncDesc(); };
      requestAnimationFrame(syncDesc); setTimeout(syncDesc, 120); setTimeout(syncDesc, 420);
    } else if (desc) desc.innerHTML = "";
    renderActions();
    renderEps();
    try { renderSeasonsAndReserve(); } catch (_) {}
  }

  function hgReserveMap() {
    try { return JSON.parse(localStorage.getItem("hg-reserve-map") || "{}") || {}; } catch (_) { return {}; }
  }
  function selectDetailSeason(seId) {
    seId = String(seId || "");
    var res = state.result || {};
    var groups = res.seasonGroups || [];
    var summaries = state.drama && state.drama.seasons || res.seasons || [];
    var sumItem = null;
    for (var i = 0; i < summaries.length; i++) if (String(summaries[i].id) === seId) sumItem = summaries[i];
    if (sumItem && sumItem.isReserve) {
      var rc = root.querySelector('#hg-reserve-sec [data-rsid="' + seId + '"]');
      if (rc) { rc.scrollIntoView({ behavior: "smooth", block: "center" }); rc.classList.add("pulse"); setTimeout(function () { rc.classList.remove("pulse"); }, 900); }
      return;
    }
    if (seId === String(state.curSeasonId)) return;
    var grp = null;
    for (var j = 0; j < groups.length; j++) if (String(groups[j].sourceId) === seId) grp = groups[j];
    function applyGroup(g) {
      var prevSummary = (state.drama && state.drama.seasons) || summaries;
      state.curSeasonId = seId;
      state.drama = Object.assign({}, g.drama || state.drama, { seasons: prevSummary, channelName: (g.drama && g.drama.channelName) || state.drama.channelName || "红果短剧" });
      state.chapters = g.chapters || [];
      state.lines = [];
      state.rangeStart = 0;
      state.history = null;
      renderShell(); renderInfo();
      renderSeasonsAndReserve();
      var card = root.querySelector('#eps');
      if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (grp && grp.chapters && grp.chapters.length) { applyGroup(grp); return; }
    var sec = root.querySelector("#hg-seasons-sec");
    if (sec) sec.classList.add("switching");
    call("source.detail", { source: source, sourceId: seId, title: sumItem && sumItem.title || "" }).then(function (r2) {
      if (root.disposed) return;
      var g = grp || { sourceId: seId, source: source, name: sumItem && sumItem.name || "" };
      g.chapters = r2.chapters || [];
      g.drama = r2.drama || g.drama || { id: "hongguo:" + seId, sourceId: seId, title: seTitleFallback(seId) };
      // Cache chapters in result.seasonGroups for player switching too
      var found = false;
      for (var k = 0; k < groups.length; k++) if (String(groups[k].sourceId) === seId) { groups[k].chapters = g.chapters; groups[k].drama = g.drama; found = true; }
      if (!found) groups.push(g);
      if (Array.isArray(r2.seasonGroups)) {
        for (var a = 0; a < r2.seasonGroups.length; a++) {
          var rg = r2.seasonGroups[a], has = false;
          for (var b = 0; b < groups.length; b++) if (String(groups[b].sourceId) === String(rg.sourceId)) { if (rg.chapters && rg.chapters.length) groups[b] = rg; has = true; break; }
          if (!has) groups.push(rg);
        }
      }
      applyGroup(g);
    }).catch(function (e) { if (!root.disposed) toast(e.message || "分季加载失败"); }).finally(function () { if (sec) sec.classList.remove("switching"); });
  }
  function seTitleFallback(seId) {
    var ss = state.drama && state.drama.seasons || [];
    for (var i = 0; i < ss.length; i++) if (String(ss[i].id) === String(seId)) return ss[i].title || ss[i].name || "";
    return state.drama && state.drama.title || "";
  }

  function renderSeasonsAndReserve() {
    var sec = root.querySelector("#hg-seasons-sec"), rsec = root.querySelector("#hg-reserve-sec");
    if (!sec || !rsec) return;
    var res = state.result || {};
    var seasons = res.seasons || (state.drama && state.drama.seasons) || [];
    var curId = String(state.curSeasonId || (state.drama && (state.drama.sourceId || String(state.drama.id || "").replace(/^hongguo:/, ""))) || "");
    // Only show multi-season strip when multiple seasons exist
    if (seasons.length > 1) {
      var curSum = null;
      for (var si = 0; si < seasons.length; si++) if (String(seasons[si].id) === curId) curSum = seasons[si];
      var curLabel = curSum ? (curSum.name || ("第" + (curSum.index || 1) + "季")) : "当前季";
      sec.style.display = "";
      sec.innerHTML = '<div class="hg-sec-head-v"><div class="hg-sec-title"><span class="hg-sec-bar"></span><span>分季列表</span><em class="hg-sec-tag">' + seasons.length + ' 季 · 正在看 ' + esc(curLabel) + '</em></div><div class="hg-sec-sub">点击季数切换下方选集，进入播放后也可随时切换分季</div></div>' +
        '<div class="hg-season-strip"></div>';
      var strip = sec.querySelector(".hg-season-strip");
      seasons.forEach(function (s, idx) {
        var isCur = String(s.id) === curId;
        var card = el('<div role="button" tabindex="0" class="hg-season-card' + (isCur ? " on" : "") + (s.isReserve ? " is-reserve" : "") + '" data-seid="' + esc(s.id) + '">' +
          '<div class="hg-sc-poster">' + (s.cover ? '<img src="' + esc(s.cover) + '" loading="lazy" alt=""/>' : '<span class="hg-sc-ph">' + esc(s.name || (idx + 1)) + '</span>') +
          (isCur ? '<span class="hg-sc-play">在看</span>' : '') + '</div>' +
          '<div class="hg-sc-info"><div class="hg-sc-name">' + esc(s.name || ("第" + (s.index || idx + 1) + "季")) + '</div>' +
          '<div class="hg-sc-meta">' + (s.isReserve ? '<span class="hg-sc-res-badge">预约</span>' : (s.count > 0 ? "共 " + s.count + " 集" : (s.title && s.title.length > 10 ? esc(s.title.slice(-8)) : "可播放"))) + '</div>' +
          (isCur ? '<div class="hg-sc-cur">当前选集季</div>' : '<div class="hg-sc-view">查看选集 ›</div>') + '</div></div>');
        card.onclick = function () { selectDetailSeason(s.id); };
        strip.appendChild(card);
      });
    } else {
      sec.style.display = "none"; sec.innerHTML = "";
    }
    var reserves = res.reserveCards || [];
    if (reserves.length) {
      var rm = hgReserveMap();
      rsec.style.display = "";
      rsec.innerHTML = '<div class="hg-sec-head-v"><div class="hg-sec-title"><span class="hg-sec-bar pink"></span><span>预约卡片</span><em class="hg-sec-tag pink">' + reserves.length + ' 部待上线</em></div><div class="hg-sec-sub">下一季筹备进度与预约人数实时同步，上线后即可直接观看</div></div>' +
        '<div class="hg-reserve-grid"></div>';
      var grid = rsec.querySelector(".hg-reserve-grid");
      reserves.forEach(function (x) {
        var booked = !!rm[String(x.id)];
        var c = el('<div class="hg-reserve-card' + (booked ? " booked" : "") + '" data-rsid="' + esc(x.id) + '">' +
          '<div class="hg-rc-cover">' + (x.cover ? '<img src="' + esc(x.cover) + '" loading="lazy" alt=""/>' : '') + '<span class="hg-rc-badge">' + esc(x.badge || "预约") + '</span></div>' +
          '<div class="hg-rc-body"><div class="hg-rc-title">' + esc(x.title || x.seasonName || "待上线") + '</div>' +
          '<div class="hg-rc-sub">' + esc(x.seasonName || "") + ' · ' + esc(x.note || "即将上线") + '</div>' +
          '<button type="button" class="hg-rc-btn' + (booked ? " done" : "") + '">' + (booked ? "✓ 已预约" : "立即预约") + '</button></div></div>');
        c.querySelector(".hg-rc-btn").onclick = function () {
          var mm = hgReserveMap(), k = String(x.id);
          if (mm[k]) { delete mm[k]; } else { mm[k] = Date.now(); }
          try { localStorage.setItem("hg-reserve-map", JSON.stringify(mm)); } catch (_) {}
          renderSeasonsAndReserve();
          toast(mm[k] ? ("已预约「" + (x.seasonName || "下一季") + "」，上线后将优先更新") : "已取消预约提醒");
        };
        grid.appendChild(c);
      });
    } else { rsec.style.display = "none"; rsec.innerHTML = ""; }
  }

  function renderActions() {
    var box = root.querySelector("#actions");
    if (!box) return;
    box.innerHTML = "";
    var resume = state.history;
    var label = "立即播放", subLabel = state.chapters.length ? ("全 " + state.chapters.length + " 集") : "加载中", idx = 0;
    if (resume && resume.chapterId) {
      for (var i = 0; i < state.chapters.length; i++) {
        if (state.chapters[i].id === resume.chapterId) {
          idx = i; label = "继续播放"; subLabel = "上次看到 · " + shortEpText(state.chapters[i], i);
          break;
        }
      }
    }
    var playBtn = el('<button type="button" class="d-play-btn"><span class="d-play-ico">' + icon("play") + '</span><span class="d-play-txt"><strong>' + esc(label) + '</strong><small>' + esc(String(subLabel).slice(0, 24)) + '</small></span></button>');
    playBtn.onclick = function () { openPlayer(idx); };
    if (!state.chapters.length) playBtn.disabled = true;
    box.appendChild(playBtn);
    var rightWrap = el('<div class="d-sub-btns"></div>');
    var favBtn = el('<button type="button" class="d-sub-btn' + (state.fav ? " is-fav" : "") + '">' + icon(state.fav ? "heart" : "heartO") + '<span>' + (state.fav ? "已收藏" : "收藏") + '</span></button>');
    favBtn.onclick = function () {
      var d = state.drama;
      if (state.fav) call("fav.remove", { ids: [d.id] }).then(function () { state.fav = false; renderActions(); toast("已取消收藏"); });
      else call("fav.add", { item: { dramaId: d.id, source: source, sourceId: sourceId, title: d.title || d.name, cover: d.cover || d.coverUrl || "", coverReferer: d.coverReferer || d.referer || "", sourceName: d.channelName || source, totalEpisode: d.totalEpisode || state.chapters.length } }).then(function () { state.fav = true; renderActions(); toast("已收藏"); });
    };
    rightWrap.appendChild(favBtn);
    if (state.chapters.length) {
      var dl = el('<button type="button" class="d-sub-btn">' + icon("download") + '<span>缓存</span></button>');
      dl.onclick = function () { cacheEpisodeSheet(source, state.drama, state.chapters); };
      rightWrap.appendChild(dl);
    }
    box.appendChild(rightWrap);
  }

  function shortEpNum(c, idx) {
    if (c.currentEpisode) return String(c.currentEpisode);
    var t = String(c.title || "");
    var m = t.match(/[Ss]\d{1,2}[Ee](\d{1,4})/);
    if (m) return String(parseInt(m[1], 10));
    if (/^\d{1,4}$/.test(t.trim())) return String(parseInt(t.trim(), 10));
    var nums = t.replace(/(?:19|20)\d{2}/g, " ").match(/\d{1,4}/g) || [];
    for (var k = 0; k < nums.length; k++) { var n = parseInt(nums[k], 10); if (n >= 1 && n <= 3000 && [1080, 2160, 720, 480, 264, 265].indexOf(n) < 0) return String(n); }
    return String(idx + 1);
  }
  function shortEpText(c, idx) { var v = shortEpNum(c, idx); return /^\d+$/.test(v) && Number(v) <= 500 ? ("第 " + v + " 集") : v; }

  function switchLine(li) {
    if (state.lineLoading || li === state.activeLine) return;
    state.lineLoading = true;
    var lt = root.querySelector("#line-tabs"); if (lt) lt.classList.add("is-switching");
    call("source.detail", { source: source, sourceId: sourceId, title: state.drama && (state.drama.title || state.drama.name) || "", lineIndex: li }).then(function (res) {
      state.lineLoading = false;
      if (lt) lt.classList.remove("is-switching");
      if (!root.__alive && !root.isConnected) return;
      if (res && res.chapters && res.chapters.length) {
        state.chapters = res.chapters;
        state.activeLine = li;
        state.rangeStart = 0;
        renderInfo();
        toast("已切换至线路 " + (li + 1));
      } else toast("该线路暂无选集数据");
    }).catch(function (e) { state.lineLoading = false; if (lt) lt.classList.remove("is-switching"); toast("切换线路失败：" + e.message); });
  }

  function renderEps() {
    var box = root.querySelector("#eps");
    if (!box) return;
    box.innerHTML = "";
    var lines = state.lines || [], lBox = root.querySelector("#line-tabs");
    if (lBox) {
      if (lines.length > 1) {
        lBox.hidden = false; lBox.innerHTML = '<div class="line-pills-track"></div>';
        var tr = lBox.querySelector(".line-pills-track");
        lines.forEach(function (ln, li) {
          var nm = (ln && (ln.name || ln.title)) || ("线路 " + (li + 1));
          var cnt = (ln && ln.count) ? ('<small>' + esc(String(ln.count)) + '</small>') : '';
          var b = el('<button type="button" class="line-pill' + (li === state.activeLine ? " active" : "") + '">' + esc(nm.length > 22 ? nm.slice(0, 21) + "…" : nm) + cnt + '</button>');
          b.onclick = function () { switchLine(li); };
          tr.appendChild(b);
        });
      } else { lBox.hidden = true; lBox.innerHTML = ""; }
    }
    var tip = root.querySelector("#eps-count-tip");
    if (tip) {
      var curS = null, allS = (state.result && state.result.seasons) || (state.drama && state.drama.seasons) || [];
      for (var si2 = 0; si2 < allS.length; si2++) if (String(allS[si2].id) === String(state.curSeasonId)) curS = allS[si2];
      tip.textContent = state.chapters.length ? ((curS && curS.name ? curS.name + " · " : "") + "共 " + state.chapters.length + " 集" + (state.lines && state.lines.length > 1 ? " · 线路 " + (state.activeLine + 1) : "")) : "";
    }
    var tools = root.querySelector("#ep-tools-v4");
    if (tools) {
      tools.innerHTML = "";
      var shBtn = el('<button type="button" class="eps-mini-btn' + (state.epShort ? " on" : "") + '">' + (state.epShort ? "集号视图" : "文件名视图") + '</button>');
      shBtn.onclick = function () { state.epShort = !state.epShort; renderEps(); };
      tools.appendChild(shBtn);
      tools.appendChild(episodeOrderButton(function (on) { state.episodeReversed = on; state.rangeStart = 0; renderEps(); }, state.episodeReversed));
    }
    if (!state.chapters.length) { if (!state.lineLoading) box.innerHTML = '<div class="ps-note">该线路暂无可播放剧集</div>'; return; }
    var GROUP = 36;
    var ids = state.chapters.map(function (_, i) { return i; }); if (state.episodeReversed) ids.reverse();
    if (state.chapters.length > GROUP) {
      var rt = el('<div class="range-tabs"></div>');
      for (var s0 = 0; s0 < state.chapters.length; s0 += GROUP) {
        (function (start) {
          var end = Math.min(start + GROUP, state.chapters.length);
          var b = el('<button type="button" class="rt' + (start === state.rangeStart ? " active" : "") + '">' + shortEpNum(state.chapters[ids[start]], ids[start]) + "-" + shortEpNum(state.chapters[ids[end - 1]], ids[end - 1]) + "</button>");
          b.onclick = function () { state.rangeStart = start; rt.querySelectorAll(".rt").forEach(function (x) { x.classList.remove("active"); }); b.classList.add("active"); renderGrid(); };
          rt.appendChild(b);
        })(s0);
      }
      box.appendChild(rt);
    }
    var grid = el('<div class="ep-grid ep-grid-v4"></div>');
    box.appendChild(grid);
    function renderGrid() {
      grid.innerHTML = "";
      var end = Math.min(state.rangeStart + GROUP, state.chapters.length);
      for (var i = state.rangeStart; i < end; i++) {
        (function (pos) {
          var idx = ids[pos], c = state.chapters[idx];
          var watched = state.drama && state.drama.id && !!state.progress[state.drama.id + "|" + c.id];
          var txt = state.epShort ? shortEpNum(c, idx) : (c.title || String(idx + 1));
          var b = el('<button type="button" title="' + esc(c.title || "") + '" class="ep-btn ep-btn-v4' + (state.epShort ? "" : " long") + (watched ? " watched" : "") + '">' + esc(txt) + "</button>");
          episodeCacheBadge(b, source, state.drama, c); b.onclick = function () { openPlayer(idx); };
          grid.appendChild(b);
        })(i);
      }
    }
    renderGrid(); pollEpisodeCache();
  }

  function doOpenPlayerNow(idx) {
    var res = state.result || {};
    var groups = Array.isArray(res.seasonGroups) ? res.seasonGroups.slice() : [];
    // Make sure current detail season's chapters are in groups
    var curSId = String(state.curSeasonId || sourceId);
    var foundCur = false;
    for (var gi = 0; gi < groups.length; gi++) if (String(groups[gi].sourceId) === curSId) { groups[gi].chapters = state.chapters; foundCur = true; }
    if (!foundCur && groups.length && source === "hongguo") groups.push({ source: source, sourceId: curSId, drama: state.drama, chapters: state.chapters, name: (state.drama && state.drama.title) || "" });
    Player.open({
      source: source, drama: state.drama, chapters: state.chapters, index: idx,
      history: state.history, seasonGroups: groups.length ? groups : (res.seasonGroups || null)
    });
  }
  function openPlayer(idx) {
    if (App.platform === "windows" && window.KernelCenter && typeof WindowsKernel !== "undefined" && WindowsKernel.selection() !== "web" && !params.cached) {
      KernelCenter.checkReady().then(function (r) {
        if (r && (r.selectedReady || r.nativeReady.length)) {
          KernelCenter.ensureSelectedReady();
          doOpenPlayerNow(idx);
        } else {
          KernelCenter.startMissingAll().catch(function () {});
          KernelCenter.openKernelDialog({
            mode: "gate",
            onReady: function (id) { doOpenPlayerNow(idx); }
          });
        }
      }).catch(function () { doOpenPlayerNow(idx); });
      return;
    }
    doOpenPlayerNow(idx);
  }

  function load() {
    renderShell();
    root.querySelector("#eps").innerHTML = '<div class="loading-box"><div class="spinner"></div></div>';
    Promise.all([
      call("source.detail", { source: source, sourceId: sourceId, title: (summary && (summary.title || summary.name)) || params.title || "" }),
      call("fav.contains", { dramaId: summary.id || source + ":" + sourceId }).catch(function () { return false; }),
      call("progress.all").catch(function () { return {}; }),
      call("history.list", {}).catch(function () { return []; })
    ]).then(function (rs) {
      var res = rs[0] || {};
      state.result = res;
      state.drama = res.drama || summary;
      state.chapters = res.chapters || [];
      if (typeof root.__onDetailLoaded === "function") {
        try { if (root.__onDetailLoaded(res)) { state.disposed = true; return; } } catch (_) {}
      }
      if (Array.isArray(res.lines) && res.lines.length) state.lines = res.lines;
      if (typeof res.activeLine === "number" && res.activeLine >= 0) state.activeLine = res.activeLine;
      state.fav = !!rs[1];
      state.progress = rs[2] || {};
      var dramaId = state.drama.id;
      state.history = (rs[3] || []).filter(function (h) { return h.dramaId === dramaId; })[0] || null;
      if (state.history && state.history.chapterId) {
        for (var i = 0; i < state.chapters.length; i++) {
          if (state.chapters[i].id === state.history.chapterId) {
            state.rangeStart = Math.floor(i / 30) * 30;
            break;
          }
        }
      }
      renderShell();
      renderInfo();
      if (res.warning) toast(res.warning, 3500);
    }).catch(function (e) {
      root.querySelector("#eps").innerHTML = "";
      root.querySelector("#eps").appendChild(errorView("详情加载失败：" + e.message, load));
      var kw = (summary && (summary.title || summary.name)) || params.title || "";
      if (kw) {
        var row = el('<div style="display:flex;justify-content:center;gap:10px;margin-top:10px;flex-wrap:wrap"></div>');
        var sw = el('<button class="btn btn-primary">同名搜索换源</button>');
        sw.onclick = function () { Router.push("search", { query: kw, source: source }); };
        row.appendChild(sw);
        root.querySelector("#eps").appendChild(row);
      }
    });
  }
  root.__resume=function(){
    if(!state.drama)return;
    var recent=Player.lastHistory;
    if(recent && recent.dramaId===state.drama.id){state.history=recent;state.progress[recent.dramaId+"|"+recent.chapterId]={position:recent.position,duration:recent.duration};renderActions();renderEps();}
  };
  load();
};

/* ================= HISTORY ================= */
Pages.history = function (root) {
  var state = { edit: false, selected: {}, items: [], allItems:[], query: "", day:"all" };
  root.innerHTML =
    '<div class="topbar"><span class="topbar-title">播放历史</span>' +
    '<button class="icon-btn lib-search" aria-label="搜索历史">' + icon("search") + "</button>" +
    '<button class="icon-btn lib-edit" aria-label="编辑历史">' + icon("edit") + "</button>" +
    '<button class="icon-btn danger lib-clear" aria-label="清空历史">' + icon("trash") + "</button></div>" +
    '<div id="searchrow" style="display:none;padding:0 14px 8px"><div class="searchbar">' + icon("search") +
    '<input id="q" placeholder="搜索历史…"></div></div>' +
    '<div id="manage"></div><div class="rowlist" id="list"></div>';
  topbarScrollWatch(root);
  var topbar=root.querySelector(".topbar"),btnSearch=topbar.querySelector(".lib-search"),btnEdit=topbar.querySelector(".lib-edit"),btnClear=topbar.querySelector(".lib-clear");
  var list = root.querySelector("#list");
  var dateTabs=installLibraryDates(root,state,"updatedAt",render);

  var requestId=0, savedPosition=null;
  function load() {
    var id=++requestId;
    call("history.list", { query: state.query }).then(function (items) {
      if(id!==requestId||root.__alive===false)return;
      var position=root.isConnected?root.scrollTop:savedPosition;
      state.allItems = items || [];
      render();
      if(root.isConnected&&position!=null)root.scrollTop=position;
    }).catch(function(e) { if(id!==requestId||root.__alive===false)return;if(state.allItems.length){toast(e.message);return;}list.innerHTML = ""; list.appendChild(errorView(e.message, load)); });
  }

  function render() {
    dateTabs.update();
    btnEdit.innerHTML = icon(state.edit ? "close" : "edit");
    var manage = root.querySelector("#manage");
    manage.innerHTML = "";
    if (state.edit) {
      var count = Object.keys(state.selected).length;
      var bar = el('<div class="manage-bar">' +
        '<button class="btn btn-sm" id="sel-all">全选</button>' +
        '<span class="count">已选 ' + count + " 项</span>" +
        '<button class="btn btn-sm btn-danger" id="del"' + (count ? "" : " disabled") + ">删除</button></div>");
      bar.querySelector("#sel-all").onclick = function () {
        var all = Object.keys(state.selected).length === state.items.length;
        state.selected = {};
        if (!all) state.items.forEach(function (it) { state.selected[it.dramaId] = 1; });
        render();
      };
      bar.querySelector("#del").onclick = function () {
        var ids = Object.keys(state.selected);
        confirmDlg({ title: "删除记录", body: "删除选中的 " + ids.length + " 条播放历史？", danger: true, okText: "删除" }).then(function (ok) {
          if (!ok) return;
          call("history.remove", { ids: ids }).then(function () { state.selected = {}; load(); });
        });
      };
      manage.appendChild(bar);
    }
    list.innerHTML = "";
    if (!state.items.length) {
      list.innerHTML = emptyView(state.query ? "没有匹配的记录" : "暂无播放历史", "history");
      return;
    }
    dateTabs.drawRows(list,historyRow,state.edit);
  }

  function historyRow(it) {
    var pct = it.duration > 0 ? Math.min(100, Math.round((it.position / it.duration) * 100)) : 0;
    var row = el('<div class="row' + (state.selected[it.dramaId] ? " selected" : "") + '">' +
      (state.edit ? '<div class="row-check">' + icon("check") + "</div>" : "") +
      '<div class="row-cover">' + coverImg(it.cover, it.coverReferer || "", it.title) +
      (it.duration ? '<span class="dur">' + fmtTime(it.position) + "</span>" : "") + "</div>" +
      '<div class="row-body"><div class="row-title">' + esc(it.title) + "</div>" +
      '<div class="row-sub">' + esc((it.chapterTitle || "") + (it.sourceName ? " · " + it.sourceName : "")) + "</div>" +
      '<div class="progress-mini"><i style="width:' + pct + '%"></i></div>' +
      '<div class="row-meta">' + fmtAgo(it.updatedAt) + " · " + (it.completed?"已看完":"看到 " + pct + "%") + "</div></div>" +
      (state.edit ? '<div class="move-btns">' +
        '<button class="icon-btn" data-mv="up">' + icon("up") + "</button>" +
        '<button class="icon-btn" data-mv="down">' + icon("down") + "</button></div>" : "") +
      "</div>");
    sourceCover(row.querySelector(".row-cover"),it,it.source);
    if (state.edit) {
      row.onclick = function (e) {
        var mv = e.target.closest("[data-mv]");
        if (mv) {
          moveItem(it.dramaId, mv.getAttribute("data-mv") === "up" ? -1 : 1);
          return;
        }
        if (state.selected[it.dramaId]) delete state.selected[it.dramaId];
        else state.selected[it.dramaId] = 1;
        render();
      };
    } else {
      row.onclick = function () { resumePlay(it); };
    }
    bindLongReorder(row,it.dramaId,list,function(from,to){var ids=movedIds(state.items,"dramaId",from,to);if(ids){Settings.set("historyManualOrder",true);call("history.reorder",{ids:ids}).then(load).catch(function(e){toast(e.message);});}});
    return row;
  }

  function moveItem(id, dir) {
    var ids = state.items.map(function (x) { return x.dramaId; });
    var i = ids.indexOf(id);
    var j = i + dir;
    if (j < 0 || j >= ids.length) return;
    ids.splice(i, 1);
    ids.splice(j, 0, id);
    Settings.set("historyManualOrder", true);
    call("history.reorder", { ids: ids }).then(load);
  }

  btnEdit.onclick = function () {
    state.edit = !state.edit;
    state.selected = {};
    render();
  };
  btnClear.onclick = function () {
    if (!state.allItems.length) return;
    confirmDlg({ title: "清空历史", body: "删除全部播放历史？此操作不可恢复。", danger: true, okText: "全部删除" }).then(function (ok) {
      if (ok) call("history.clear").then(function () { state.selected = {}; load(); toast("已清空"); });
    });
  };
  btnSearch.onclick = function () {
    var row = root.querySelector("#searchrow");
    var show = row.style.display === "none";
    row.style.display = show ? "" : "none";
    if (show) root.querySelector("#q").focus();
    else { state.query = ""; load(); }
  };
  root.querySelector("#q").addEventListener("input", debounce(function () {
    state.query = this.value;
    load();
  }, 300));
  root.__suspend=function(){savedPosition=root.scrollTop;};
  root.__resume=function(){if(savedPosition!==null){root.scrollTop=savedPosition;requestAnimationFrame(function(){if(root.isConnected&&savedPosition!==null){root.scrollTop=savedPosition;savedPosition=null;}});}load();};load();
};

function resumePlay(it) {
  function online(){Player.open({source:it.source,drama:{id:it.dramaId,sourceId:it.sourceId,title:it.title,cover:it.cover,coverReferer:it.coverReferer},history:it,loadHistory:true});}
  if(!it.cached){online();return;}
  call("downloads.list").then(function(items){var available=(items||[]).filter(function(t){return t.status==="completed"&&t.source===it.source&&watchDramaKey(t.source,t.drama)===String(it.dramaId);}).sort(cacheEpisodeOrder);var index=available.findIndex(function(t){return t.id===it.offlineCacheId||(it.chapterId!=null&&String(t.chapter.id)===String(it.chapterId));});if(index<0){online();return;}var t=available[index];Player.open(Object.assign(offlineLibraryOptions(items,t.id),{history:it}));}).catch(online);
}
function libraryDay(ts){var d=new Date(Number(ts));if(!Number.isFinite(d.getTime())||!ts)return "unknown";return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function installLibraryDates(root,state,field,render){
 root.classList.add("library-timeline-page");
 var header=el('<div class="library-sticky-head"></div>'),top=root.querySelector(".topbar");top.before(header);header.appendChild(top);
 var bar=el('<div class="library-date-tabs library-date-tabs-v4" role="tablist" aria-label="观看日期时间轴"></div>');header.appendChild(bar);if(!isDesktop()){var measure=function(){header.style.setProperty("--library-title-height",top.getBoundingClientRect().height+"px");};requestAnimationFrame(measure);if(window.ResizeObserver)new ResizeObserver(measure).observe(top);}var days=["all"],touch=null,raf=0,scrollLock=0;
 function label(k){var now=new Date(),y=new Date(now),p=new Date(now);y.setDate(y.getDate()-1);p.setDate(p.getDate()-2);return k==="all"?"全部":k===libraryDay(now.getTime())?"今天":k===libraryDay(y.getTime())?"昨天":k===libraryDay(p.getTime())?"前天":k==="unknown"?"日期未知":k.replace(/-/g,"/");}
 function setActive(k,center){state.day=k;bar.querySelectorAll("button").forEach(function(b){var on=b.dataset.day===k;b.classList.toggle("active",on);b.setAttribute("aria-selected",String(on));if(on&&center){var x=b.offsetLeft+b.offsetWidth/2-bar.clientWidth/2;bar.scrollTo({left:x,behavior:"smooth"});}});}
 function target(k){return Array.from(root.querySelectorAll("[data-library-day]")).find(function(n){return n.dataset.libraryDay===k;});}
 function pick(k,remote){if(!days.includes(k))return;if(state.edit){state.edit=false;state.selected={};render();}var n=target(k);if(k!=="all"&&!n){toast("这一天没有记录");return;}setActive(k,true);if(!remote&&window.WatchTogether&&Router.current)WatchTogether.view(Router.current.page,{day:k});scrollLock=Date.now()+700;var y=k==="all"?0:root.scrollTop+n.getBoundingClientRect().top-(isDesktop()?header.getBoundingClientRect().bottom:root.getBoundingClientRect().top+bar.offsetHeight);root.scrollTo({top:Math.max(0,y),behavior:"smooth"});}
 root.__watchView=function(v){if(v&&typeof v.day==="string")pick(v.day,true);};
 function shift(d){var i=days.indexOf(state.day);pick(days[Math.max(0,Math.min(days.length-1,i+d))]);}
 function spy(){raf=0;if(state.edit||Date.now()<scrollLock||!root.isConnected)return;if(root.scrollTop<5){if(state.day!=="all")setActive("all",true);return;}var line=header.getBoundingClientRect().bottom+20,active="all";root.querySelectorAll("[data-library-day]").forEach(function(n){if(n.getBoundingClientRect().top<=line)active=n.dataset.libraryDay;});if(active!==state.day)setActive(active,true);}
 root.addEventListener("scroll",function(){if(!raf)raf=requestAnimationFrame(spy);},{passive:true});
 root.addEventListener("touchstart",function(e){if(!e.target.closest(".library-sticky-head"))scrollLock=0;},{passive:true});root.addEventListener("wheel",function(e){if(!e.target.closest(".library-sticky-head"))scrollLock=0;},{passive:true});
 bar.addEventListener("wheel",function(e){if(!isDesktop()||days.length<2)return;e.preventDefault();var n=e.deltaY||e.deltaX;if(n&&Date.now()-(bar.__lastWheel||0)>150){bar.__lastWheel=Date.now();shift(n>0?1:-1);}},{passive:false});
 bar.addEventListener("touchstart",function(e){if(e.touches.length===1)touch={x:e.touches[0].clientX,y:e.touches[0].clientY};},{passive:true});
 bar.addEventListener("touchmove",function(e){if(!touch||!e.touches.length)return;var t=e.touches[0];if(Math.abs(t.clientX-touch.x)>15&&Math.abs(t.clientX-touch.x)>Math.abs(t.clientY-touch.y)*1.4&&e.cancelable)e.preventDefault();},{passive:false});
 bar.addEventListener("touchend",function(e){if(!touch)return;var t=e.changedTouches[0],dx=t.clientX-touch.x,dy=t.clientY-touch.y;touch=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.4){if(e.cancelable)e.preventDefault();shift(dx<0?1:-1);}},{passive:false});bar.addEventListener("touchcancel",function(){touch=null;});
 function drawRows(list,row,edit){if(edit){state.items.forEach(function(it){list.appendChild(row(it));});return;}var groups=new Map();state.items.forEach(function(it){var k=libraryDay(it[field]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(it);});days.slice(1).forEach(function(k){var entries=groups.get(k)||[];var grp=el('<section class="library-day-group" data-library-day="'+esc(k)+'"></section>');var h=el('<div class="library-day-heading"><i></i><strong></strong><span></span></div>');h.querySelector("strong").textContent=label(k);h.querySelector("span").textContent=entries.length+" 项";grp.appendChild(h);var wrap=el('<div class="library-day-items"></div>');if(!entries.length)wrap.appendChild(el('<div class="library-day-empty">当天没有记录</div>'));entries.forEach(function(it){wrap.appendChild(row(it));});grp.appendChild(wrap);list.appendChild(grp);});var pad=el('<div class="library-end-space" aria-hidden="true"></div>');list.appendChild(pad);requestAnimationFrame(function(){if(!root.isConnected)return;var last=Array.from(list.querySelectorAll("[data-library-day]")).pop();if(last)pad.style.height=Math.max(0,root.clientHeight-header.offsetHeight-(list.getBoundingClientRect().bottom-last.getBoundingClientRect().top)+pad.offsetHeight-15)+"px";});}
 return {drawRows:drawRows,update:function(){var now=new Date(),y=new Date(now);y.setDate(y.getDate()-1);days=["all"].concat(Array.from(new Set([libraryDay(now.getTime()),libraryDay(y.getTime())].concat(state.allItems.map(function(it){return libraryDay(it[field]);})))).sort(function(a,b){if(a==="unknown")return 1;if(b==="unknown")return -1;return b.localeCompare(a);}));if(!days.includes(state.day))state.day="all";state.items=state.allItems.slice();var sig=days.join("|");if(bar.dataset.signature!==sig){bar.dataset.signature=sig;bar.replaceChildren();days.forEach(function(k){var b=el('<button class="library-node" role="tab"><span></span><i></i></button>');b.dataset.day=k;b.querySelector("span").textContent=label(k);b.onclick=function(){pick(k);};bar.appendChild(b);});}setActive(state.day,false);}};
}

/* ================= FAVORITES ================= */
Pages.favorites = function (root) {
  var state = { edit: false, selected: {}, items: [], allItems:[], query: "", day:"all" };
  root.innerHTML =
    '<div class="topbar"><span class="topbar-title">我的收藏</span>' +
    '<button class="icon-btn lib-search" aria-label="搜索收藏">' + icon("search") + "</button>" +
    '<button class="icon-btn lib-edit" aria-label="编辑收藏">' + icon("edit") + "</button>" +
    '<button class="icon-btn danger lib-clear" aria-label="清空收藏">' + icon("trash") + "</button></div>" +
    '<div id="searchrow" style="display:none;padding:0 14px 8px"><div class="searchbar">' + icon("search") +
    '<input id="q" placeholder="搜索收藏…"></div></div>' +
    '<div id="manage"></div><div class="rowlist" id="list"></div>';
  topbarScrollWatch(root);
  var topbar=root.querySelector(".topbar"),btnSearch=topbar.querySelector(".lib-search"),btnEdit=topbar.querySelector(".lib-edit"),btnClear=topbar.querySelector(".lib-clear");
  var list = root.querySelector("#list");
  var dateTabs=installLibraryDates(root,state,"addedAt",render);

  var requestId=0, savedPosition=null;
  function load() {
    var id=++requestId;
    call("fav.list", { query: state.query }).then(function (items) {
      if(id!==requestId||root.__alive===false)return;
      var position=root.isConnected?root.scrollTop:savedPosition;
      state.allItems = items || [];
      render();
      if(root.isConnected&&position!=null)root.scrollTop=position;
    }).catch(function(e) { if(id!==requestId||root.__alive===false)return;if(state.allItems.length){toast(e.message);return;}list.innerHTML = ""; list.appendChild(errorView(e.message, load)); });
  }
  function render() {
    dateTabs.update();
    btnEdit.innerHTML = icon(state.edit ? "close" : "edit");
    var manage = root.querySelector("#manage");
    manage.innerHTML = "";
    if (state.edit) {
      var count = Object.keys(state.selected).length;
      var bar = el('<div class="manage-bar">' +
        '<button class="btn btn-sm" id="sel-all">全选</button>' +
        '<span class="count">已选 ' + count + " 项</span>" +
        '<button class="btn btn-sm btn-danger" id="del"' + (count ? "" : " disabled") + ">删除</button></div>");
      bar.querySelector("#sel-all").onclick = function () {
        var all = Object.keys(state.selected).length === state.items.length;
        state.selected = {};
        if (!all) state.items.forEach(function (it) { state.selected[it.dramaId] = 1; });
        render();
      };
      bar.querySelector("#del").onclick = function () {
        var ids = Object.keys(state.selected);
        confirmDlg({ title: "取消收藏", body: "移除选中的 " + ids.length + " 部收藏？", danger: true, okText: "移除" }).then(function (ok) {
          if (!ok) return;
          call("fav.remove", { ids: ids }).then(function () { state.selected = {}; load(); });
        });
      };
      manage.appendChild(bar);
    }
    list.innerHTML = "";
    if (!state.items.length) {
      list.innerHTML = emptyView(state.query ? "没有匹配的收藏" : "暂无收藏\n在详情页点击收藏即可添加", "heart");
      return;
    }
    dateTabs.drawRows(list,function (it) {
      var row = el('<div class="row' + (state.selected[it.dramaId] ? " selected" : "") + '">' +
        (state.edit ? '<div class="row-check">' + icon("check") + "</div>" : "") +
        '<div class="row-cover portrait">' + coverImg(it.cover, it.coverReferer || "", it.title) + "</div>" +
        '<div class="row-body"><div class="row-title">' + esc(it.title) + "</div>" +
        '<div class="row-sub">' + esc(it.sourceName || it.source) + (it.totalEpisode ? " · 共 " + it.totalEpisode + " 集" : "") + "</div>" +
        '<div class="row-meta">收藏于 ' + fmtAgo(it.addedAt) + "</div></div>" +
        (state.edit ? '<div class="move-btns">' +
          '<button class="icon-btn" data-mv="up">' + icon("up") + "</button>" +
          '<button class="icon-btn" data-mv="down">' + icon("down") + "</button></div>" :
          '<button class="icon-btn small" data-a="del">' + icon("close") + "</button>") +
        "</div>");
      sourceCover(row.querySelector(".row-cover"),it,it.source);
      if (state.edit) {
        row.onclick = function (e) {
          var mv = e.target.closest("[data-mv]");
          if (mv) {
            var ids = state.items.map(function (x) { return x.dramaId; });
            var i = ids.indexOf(it.dramaId);
            var j = i + (mv.getAttribute("data-mv") === "up" ? -1 : 1);
            if (j < 0 || j >= ids.length) return;
            ids.splice(i, 1); ids.splice(j, 0, it.dramaId);
            call("fav.reorder", { ids: ids }).then(load);
            return;
          }
          if (state.selected[it.dramaId]) delete state.selected[it.dramaId];
          else state.selected[it.dramaId] = 1;
          render();
        };
      } else {
        row.onclick = function (e) {
          if (e.target.closest('[data-a="del"]')) {
            call("fav.remove", { ids: [it.dramaId] }).then(function () { load(); toast("已移除"); });
            return;
          }
          Router.push("detail", { source: it.source, sourceId: it.sourceId, drama: { id: it.dramaId, title: it.title, cover: it.cover } });
        };
      }
      bindLongReorder(row,it.dramaId,list,function(from,to){var ids=movedIds(state.items,"dramaId",from,to);if(ids)call("fav.reorder",{ids:ids}).then(load).catch(function(e){toast(e.message);});});
      return row;
    },state.edit);
  }
  btnEdit.onclick = function () { state.edit = !state.edit; state.selected = {}; render(); };
  btnClear.onclick = function () {
    if (!state.allItems.length) return;
    confirmDlg({ title: "清空收藏", body: "移除全部收藏？此操作不可恢复。", danger: true, okText: "全部移除" }).then(function (ok) {
      if (ok) call("fav.clear").then(function () { state.selected = {}; load(); toast("已清空"); });
    });
  };
  btnSearch.onclick = function () {
    var row = root.querySelector("#searchrow");
    var show = row.style.display === "none";
    row.style.display = show ? "" : "none";
    if (show) root.querySelector("#q").focus();
    else { state.query = ""; load(); }
  };
  root.querySelector("#q").addEventListener("input", debounce(function () { state.query = this.value; load(); }, 300));
  root.__suspend=function(){savedPosition=root.scrollTop;};
  root.__resume=function(){if(savedPosition!==null){root.scrollTop=savedPosition;requestAnimationFrame(function(){if(root.isConnected&&savedPosition!==null){root.scrollTop=savedPosition;savedPosition=null;}});}load();};load();
};

/* ================= SETTINGS ================= */
function setItem(opts) {
  var item = el('<div class="set-item' + (opts.onClick ? " clickable" : "") + '">' +
    (opts.icon ? '<div class="set-icon">' + icon(opts.icon) + "</div>" : "") +
    '<div class="set-body"><div class="set-label">' + esc(opts.label) + "</div>" +
    (opts.sub ? '<div class="set-sub">' + esc(opts.sub) + "</div>" : "") + "</div>" +
    (opts.value ? '<span class="set-value">' + esc(opts.value) + "</span>" : "") +
    (opts.arrow ? icon("chevRight", "set-arrow") : "") + "</div>");
  item.querySelectorAll(".set-sub,.set-value").forEach(function(n){if(/https?:\/\//i.test(n.textContent)){n.classList.add("set-link-ellipsis");n.title=n.textContent;}});
  if (opts.onClick) item.onclick = opts.onClick;
  if (opts.control) item.appendChild(opts.control);
  return item;
}
function makeSwitch(key, def, onChange) {
  var on = !!Settings.get(key, def);
  var sw = el('<div class="switch' + (on ? " on" : "") + '"></div>');
  sw.onclick = function () {
    on = !on;
    sw.classList.toggle("on", on);
    Settings.set(key, on);
    if (onChange) onChange(on);
  };
  return sw;
}
function chooseSheet(title, options, current, onPick) {
  var body = el('<div class="choice-list"></div>');
  options.forEach(function (o) {
    var row = el('<button type="button" class="choice-option set-item clickable'+(String(o.v)===String(current)?" chosen":"")+'">' +
      '<div class="set-body"><div class="set-label">' + esc(o.label) + "</div>" +
      (o.sub ? '<div class="set-sub">' + esc(o.sub) + "</div>" : "") + "</div>" +
      (String(o.v) === String(current) ? icon("check", "set-icon") : "") + "</button>");
    row.onclick = function () { sh.close(); onPick(o.v); };
    body.appendChild(row);
  });
  var sh = sheet({ title: title, body: body });
}
function sliderBlock(label, key, def, min, max, step, fmt) {
  var val = Settings.get(key, def);
  var box = el('<div class="set-slider"><div class="lbl"><span>' + esc(label) + '</span><span class="v">' +
    (fmt ? fmt(val) : val) + '</span></div><input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></div>');
  var input = box.querySelector("input");
  input.addEventListener("input", function () {
    var v = parseFloat(this.value);
    box.querySelector(".v").textContent = fmt ? fmt(v) : v;
    Settings.set(key, v);
  });
  return box;
}

// Both Windows entry points use the same native chooser and persistent destination.
var downloadFolderChoosing=false;
function migrationSize(n){n=Number(n)||0;return n>=1073741824?(n/1073741824).toFixed(2)+" GB":n>=1048576?(n/1048576).toFixed(1)+" MB":(n/1024).toFixed(1)+" KB";}
function migrationPanel(inline){
  var panel=el('<div class="local-migration-panel"><div class="migration-header"><strong>本地下载迁移</strong><span class="migration-phase">读取中…</span></div><div class="migration-target ps-note"></div><progress max="100" value="0"></progress><div class="migration-detail ps-note"></div><div class="migration-current ps-note"></div><div class="migration-error ps-note"></div><div class="migration-actions search-filters"><button class="btn btn-sm btn-primary" data-m="start">迁移已完成视频</button><button class="btn btn-sm" data-m="pause">暂停</button><button class="btn btn-sm" data-m="resume">继续</button><button class="btn btn-sm" data-m="cancel">取消迁移</button></div></div>');
  if(inline){panel.hidden=true;panel.classList.add("migration-inline");}
  var timer=0,waiting=false,pollBusy=false,serial=0,stopped=false,state=null,buttons=Array.from(panel.querySelectorAll('[data-m]'));
  function draw(v){if(!v||typeof v.phase!=="string")return;state=v;if(inline)panel.hidden=v.phase==="idle";var active=!v.finished,pct=v.total?Math.min(100,100*(Number(v.copied)||0)/v.total):0;
    panel.querySelector('.migration-phase').textContent=({idle:"未开始",preparing:"检查文件与磁盘空间",copying:"迁移 / 校验中",paused:"已暂停",cancelling:"正在取消",cancelled:"已取消",completed:"迁移完成",error:"迁移失败"})[v.phase]||v.phase;
    panel.querySelector('.migration-target').textContent="目标位置 · "+((active?v.target:v.destination)||v.target||"");
    panel.querySelector('progress').value=v.phase==="completed"?100:pct;
    panel.querySelector('.migration-detail').textContent=v.phase==="idle"?"有 "+(v.remaining||0)+" 集保存在其他目录":(v.done||0)+" / "+(v.count||0)+" 集已迁移 · "+migrationSize(v.copied)+" / "+migrationSize(v.total)+" · "+pct.toFixed(1)+"%（复制字节）";
    panel.querySelector('.migration-current').textContent=active&&v.current?"当前 · "+v.current:!active?"其他目录尚有 "+(v.remaining||0)+" 集；已迁移的剧集不会回退":"";
    panel.querySelector('.migration-error').textContent=[v.error,v.warning].filter(Boolean).join("；");
    buttons.forEach(function(b){var a=b.dataset.m;b.hidden=a==="start"?active||!(v.remaining>0):a==="pause"?!active||!["copying","preparing"].includes(v.phase):a==="resume"?!active||v.phase!=="paused":!active||v.phase==="cancelling";b.disabled=waiting;});
  }
  function refresh(){if(stopped||waiting||pollBusy||!panel.isConnected)return;pollBusy=true;var seq=++serial;call("downloads.migration.status").then(function(v){if(!stopped&&seq===serial)draw(v);}).catch(function(e){if(!stopped&&seq===serial)panel.querySelector('.migration-error').textContent=e.message;}).finally(function(){pollBusy=false;});}
  function perform(a){if(waiting)return;waiting=true;++serial;buttons.forEach(function(b){b.disabled=true;});var confirm=a==="cancel"?confirmDlg({title:"取消迁移？",body:"已经迁移完成的剧集保留在新目录，未迁移的剧集保留在原目录。",okText:"取消迁移",cancelText:"返回"}):a==="start"?confirmDlg({title:"迁移已完成视频",body:"将其他目录中的所有已完成视频迁移到当前下载位置。每集校验成功后才删除原文件。",okText:"开始迁移",cancelText:"暂不迁移"}):Promise.resolve(true);
    confirm.then(function(ok){if(ok)return call(a==="start"?"downloads.migration.start":"downloads.migration.action",a==="start"?{}:{action:a}).then(draw);}).catch(function(e){toast(e.message);}).finally(function(){waiting=false;if(state)draw(state);refresh();});}
  buttons.forEach(function(b){b.onclick=function(){perform(b.dataset.m);};b.hidden=true;});
  panel.startPolling=function(){stopped=false;refresh();if(!timer)timer=setInterval(refresh,350);};panel.stopPolling=function(){stopped=true;serial++;clearInterval(timer);timer=0;};return panel;
}
function openMigrationPanel(){var panel=migrationPanel();var sh=sheet({title:"下载文件迁移",body:panel,center:true,onClose:function(){panel.stopPolling();}});panel.startPolling();return sh;}
function chooseDownloadFolder(onChanged){
  if(downloadFolderChoosing)return;
  downloadFolderChoosing=true;
  call("device.chooseDownloadFolder").then(function(path){
    if(typeof path!=="string"||!path)return;
    onChanged(path);toast("下载位置已更新，新任务将保存到此处");
    return call("downloads.migration.status").then(function(v){if(v&&v.remaining>0)return confirmDlg({title:"迁移原来的视频？",body:"有 "+v.remaining+" 集已完成视频仍在其他目录，是否全部迁移到新下载位置？",okText:"迁移全部",cancelText:"暂不迁移"}).then(function(yes){if(yes)return call("downloads.migration.start").then(openMigrationPanel);});});
  }).catch(function(e){toast(e.message);}).finally(function(){downloadFolderChoosing=false;});
}
function readDownloadFolder(show){return call("downloads.path").then(function(path){if(typeof path==="string")show(path);}).catch(function(){show("暂时无法读取下载位置");});}

Pages.winKernels = function (root) {
  if (App.platform !== "windows") { root.innerHTML = '<div class="topbar"><span class="topbar-title">播放内核</span></div><div class="empty"><div class="msg">播放内核管理仅支持 Windows 端</div></div>'; return; }
  root.classList.add("win-kernels-page");
  root.innerHTML = '<div class="topbar"><button class="icon-btn" id="back" aria-label="返回">' + icon("back") + '</button><span class="topbar-title">播放内核</span><button class="icon-btn wk-top-refresh" aria-label="刷新内核状态" title="刷新内核状态">' + icon("refresh") + '</button></div>' +
    '<div class="wk-page-body">' +
      '<div class="wk-hero-card"><div class="wk-hero-badge">WINDOWS NATIVE KERNELS</div><h3>原生解码内核管理</h3><p>内置 libVLC、MPV、VLC 按需下载并自动解压安装。软件启动时若未安装内核会自动后台下载全部，最先下载完成的内核将自动设为默认。</p>' +
        '<div class="wk-hero-actions"><button type="button" class="wk-pill-btn wk-primary wk-add-btn">' + icon("plus") + '<span>添加外部内核</span></button><button type="button" class="wk-pill-btn wk-ghost wk-download-all">' + icon("download") + '<span>下载缺失内核</span></button><button type="button" class="wk-pill-btn wk-ghost wk-open-dialog">' + icon("settings") + '<span>下载任务管理</span></button></div>' +
      '</div>' +
      '<div class="wk-summary-row"><span class="wk-sum-pill wk-sum-main">检测中…</span><span class="wk-cur-label"></span></div>' +
      '<div class="wk-cards-host"></div>' +
      '<div class="wk-tips">' +
        '<div class="wk-tip-row">' + icon("check") + '<span>点击已就绪卡片或其「使用」按钮即可设为当前默认内核；点击右上角「⋯」菜单可重新下载或删除内核。</span></div>' +
        '<div class="wk-tip-row">' + icon("folder") + '<span>外部内核支持选择文件夹、libvlc.dll / libmpv-2.dll 文件，添加后在播放器「设置 → 解码」中同样可切换使用。</span></div>' +
      '</div>' +
    '</div>';
  root.querySelector("#back").onclick = function () { Router.back(); };
  var ctrl = KernelCenter.renderListInto(root.querySelector(".wk-cards-host"), { context: "page" });
  function updateSum() {
    var list = KernelCenter.engines();
    var n = list.filter(function (k) { return !k.external && k.downloaded && k.available !== false; }).length;
    var ex = list.filter(function (k) { return k.external; }).length;
    var p = root.querySelector(".wk-sum-main");
    if (p) p.textContent = "已就绪内置内核 " + n + "/3" + (ex ? " · 外部内核 " + ex + " 个" : "");
    var cur = WindowsKernel.selection();
    var kObj = list.filter(function (k) { return k.id === cur; })[0];
    var cl = root.querySelector(".wk-cur-label");
    if (cl) cl.textContent = "当前默认内核：" + (cur === "web" ? "WebView2 兼容模式" : ((kObj && kObj.name) || cur));
  }
  root.querySelector(".wk-top-refresh").onclick = function () { toast("正在刷新内核状态…", 1100); KernelCenter.refresh().then(function () { ctrl.build(); updateSum(); }); };
  root.querySelector(".wk-add-btn").onclick = function () { KernelCenter.openAddExternalMenu(function () { ctrl.refresh().then(updateSum); updateSum(); }); };
  root.querySelector(".wk-download-all").onclick = function () { KernelCenter.startMissingAll().then(function () { toast("已开始下载未安装的内核", 1800); ctrl.refresh(); }); };
  root.querySelector(".wk-open-dialog").onclick = function () { KernelCenter.openKernelDialog({ mode: "manage" }); };
  updateSum();
  KernelCenter.subscribe(root.querySelector(".wk-cards-host"), function () { updateSum(); });
  KernelCenter.refresh().then(function () { if (root.isConnected) { ctrl.build(); updateSum(); } });
};

Pages.settings = function (root) {
  root.innerHTML = '<div class="topbar"><span class="topbar-title">设置</span></div><div id="groups"></div>';

  var g = root.querySelector("#groups");

  var g1 = el('<div class="set-group"><div class="set-group-title">内容</div></div>');
  g1.appendChild(setItem({ icon: "grid", label: "视频源", sub: "安装、更新、编辑、排序视频源", arrow: true, onClick: function () { Router.push("sources"); } }));
  g1.appendChild(setItem({ icon: "grid", label: "插件中心", sub: "下载专属插件与扩展源，自动检测版本更新", arrow: true, onClick: function () { Router.push("pluginCenter"); } }));
  g1.appendChild(setItem({icon:"monitor",label:"直播源",sub:"添加、编辑、导入与导出直播源",arrow:true,onClick:function(){Router.push("liveSources");}}));
  g1.appendChild(setItem({icon:"download",label:"下载管理",sub:"下载、暂停、继续、离线播放",arrow:true,onClick:function(){Router.push("downloads");}}));
  if(App.platform==="windows"){
    var folderItem=setItem({icon:"download",label:"视频下载保存位置",sub:"读取中…",arrow:true,onClick:function(){chooseDownloadFolder(showFolder);}});
    folderItem.classList.add("download-folder-setting");
    function showFolder(path){folderItem.querySelector(".set-sub").textContent=path+" · 点击更改，可迁移旧视频";}
    g1.appendChild(folderItem);readDownloadFolder(showFolder);
    g1.appendChild(setItem({icon:"download",label:"下载文件迁移",sub:"实时进度 · 暂停、继续、取消",arrow:true,onClick:openMigrationPanel}));
  }
  g1.appendChild(setItem({icon:"history",label:"数据管理",sub:"备份、导入、导出历史、收藏与播放进度",arrow:true,onClick:function(){Router.push("dataManagement");}}));
  g.appendChild(g1);

  var gPan = el('<div class="set-group pan-settings-group"><div class="set-group-title">网盘登录与插件 Cookie</div></div>');
  var panSumItem = setItem({ icon: "cloud", label: "网盘账号与 Cookie 设置", sub: "扫码登录、APP 授权、手动输入 Cookie（夸克 / UC / 百度 / 阿里云盘等）", value: "管理", arrow: true, onClick: function () {
    if (typeof window.openPanCenterModal === "function") window.openPanCenterModal();
  } });
  gPan.appendChild(panSumItem);
  panQrNative({ op: "status" }).then(function (st) {
    var n = 0, ps = (st && st.pans) || {};
    Object.keys(ps).forEach(function (k) { if (ps[k] && ps[k].configured) n++; });
    var v = panSumItem.querySelector(".set-val");
    if (v) v.textContent = n + " / 7 已登录";
  }).catch(function () {});
  var panQuick = el('<div class="pan-quick-grid"></div>');
  [["quark","夸克网盘"],["uc","UC 网盘"],["baidu","百度网盘"],["bili","B站"],["ali","阿里云盘"],["pan123","123 云盘"]].forEach(function (pair) {
    var b = el('<button type="button" class="pan-quick-chip" data-p="' + pair[0] + '">' + pair[1] + '</button>');
    b.onclick = function () { if (typeof window.openPanQrLoginModal === "function") window.openPanQrLoginModal(pair[0], {}); };
    panQuick.appendChild(b);
  });
  gPan.appendChild(panQuick);
  g.appendChild(gPan);

  var gCloud = el('<div class="set-group"><div class="set-group-title">云备份</div></div>');
  gCloud.appendChild(setItem({icon:"cloud",label:"备份中心",sub:"蓝奏云备份 · 视频源、直播源、历史与收藏",arrow:true,onClick:function(){Router.push("cloudBackup");}}));
  g.appendChild(gCloud);

  var g2 = el('<div class="set-group"><div class="set-group-title">播放</div></div>');
  g2.appendChild(setItem({ icon: "play", label: "播放设置", sub: "倍速、手势、解码、画质增强、定时关闭等", arrow: true, onClick: function () { Router.push("playback"); } }));
  if (App.platform === "windows") {
    var pkItem = setItem({ icon: "monitor", label: "播放内核", sub: "libVLC / MPV / VLC 远程下载与解压管理 · 添加外部内核", value: "查看", arrow: true, onClick: function () { Router.push("winKernels"); } });
    g2.appendChild(pkItem);
    call("winPlayer.engines").then(function (r) {
      var n = ((r && r.kernels) || []).filter(function (k) { return !k.external && k.downloaded; }).length;
      var ex = ((r && r.kernels) || []).filter(function (k) { return k.external; }).length;
      var v = pkItem.querySelector(".set-val"); if (v) v.textContent = n + "/3 已下载" + (ex ? " · " + ex + " 外部" : "");
    }).catch(function () {});
  }
  appendPlayerDisplaySettings(g2);
  g2.appendChild(setItem({icon:"people",label:"一起看",sub:"局域网房间 · 双向同步播放与界面",arrow:true,onClick:function(){Router.push("watchTogether");}}));
  g2.appendChild(setItem({icon:"monitor",label:"投屏控制",sub:"继续控制已连接的电视",arrow:true,onClick:function(){Cast.open();}}));
  g2.appendChild(setItem({ icon: "danmaku", label: "弹幕设置", sub: "显示类型、区域、样式与颜色", arrow: true, onClick: function () { Router.push("danmakuSettings"); } }));
  g2.appendChild(setItem({icon:"danmaku",label:"弹幕配置 · LogVar",sub:"运行时下载、自动匹配、双源搜索",arrow:true,onClick:function(){LogVar.settingsPanel();}}));
  if (isDesktop()) g2.appendChild(setItem({icon:"settings",label:"快捷键设置",sub:"自定义键盘、鼠标及实时编辑快捷键",arrow:true,onClick:function(){Router.push("shortcuts");}}));
  g.appendChild(g2);

  var g3 = el('<div class="set-group"><div class="set-group-title">外观</div></div>');
  var themeNames = { dark: "深色", light: "浅色", system: "跟随系统" };
  var themeItem = setItem({
    icon: "brightness", label: "主题", value: themeNames[Settings.get("theme", "system")], arrow: true,
    onClick: function () {
      chooseSheet("主题", [
        { v: "dark", label: "深色" }, { v: "light", label: "浅色" }, { v: "system", label: "跟随系统" }
      ], Settings.get("theme", "system"), function (v) {
        Settings.set("theme", v);
        applyTheme();
        Pages.settings(root);
      });
    }
  });
  var settingsAppearances=allAppearances(),curAppId=Settings.get("appearance","studio"),curExtApp=settingsAppearances.filter(function(o){return o.id===curAppId;})[0];
  var appValue=curExtApp?curExtApp.name.split(" · ")[0]:(Settings.get("remoteThemeActive")?"远程主题":"优幕视频平台默认");
  g3.appendChild(setItem({icon:"grid",label:"外观主题",sub:"主题导入与导出 · 远程主题同步",value:appValue,arrow:true,onClick:function(){Router.push("appearance");}}));
  g3.appendChild(themeItem);
  g3.appendChild(setItem({icon:"grid",label:"网格视图设置",sub:"首页、分类、搜索 · 单列列表、尺寸与标题",arrow:true,onClick:function(){Router.push("gridLayout");}}));
  var fps=softwareFrameRate();g3.appendChild(setItem({icon:"monitor",label:"软件帧率",value:fps?fps+" FPS":"跟随系统",sub:"弹幕与画质增强渲染 · 不改变视频原始帧率",arrow:true,onClick:function(){Router.push("softwareFrameRate");}}));
  var filterSetting=setItem({icon:"grid",label:"横向列表显示",sub:"默认展开 / 收起；开启后单行横滑（电脑端支持滚轮）",control:makeSwitch("categoryHorizontalFilters",false)});
  g3.appendChild(filterSetting);
  g3.appendChild(setItem({icon:"grid",label:"整体布局宽度",value:Settings.get("layoutWidth",100)+"%",sub:"实时预览 · 应用后生效",arrow:true,onClick:function(){Router.push("layoutWidth");}}));
  g3.appendChild(setItem({icon:"edit",label:"调整界面",sub:"实时调整布局、按钮样式、备份及设备互传",arrow:true,onClick:function(){Router.push("layoutEditor");}}));
  if(isDesktop())g3.appendChild(setItem({label:"关闭时隐藏到托盘",sub:"关闭窗口而不中止应用进程",control:makeSwitch("closeToTray",false)}));
  g.appendChild(g3);

  var g4 = el('<div class="set-group"><div class="set-group-title">其他</div></div>');
  g4.appendChild(setItem({ icon: "info", label: "关于", arrow: true, onClick: function () { Router.push("about"); } }));
  g4.appendChild(setItem({icon:"info",label:"检查软件更新",sub:"获取远程公告与最新版本",arrow:true,onClick:function(){RemoteApp.check(true);}}));
  g4.appendChild(setItem({icon:"heart",label:"赞助",sub:"支持优幕的开发与维护",arrow:true,onClick:openSponsorSheet}));
  g.appendChild(g4);
  root.__resume=function(){Pages.settings(root);};
};

/* Live appearance preview: local HTML components rendered with the very same app.css.
   No live source requests, video playback, or external preview assets. */
Pages.appearance = function(root){
  root.classList.add("appearance-page","appearance-page-v2");
  var current=Settings.get("appearance","__default")||"__default",selected=current,view="widgets",previewOpen=true;
  var previewLight=document.body.classList.contains("light"),previewMobile=false;
  root.innerHTML=
    '<div class="topbar appearance-topbar"><button class="icon-btn" id="back" aria-label="返回">'+icon("back")+'</button><span class="topbar-title">外观主题</span><div class="appearance-topbar-actions"><button class="btn btn-sm" id="appearance-export-top" type="button">'+icon("download")+'<span>导出当前</span></button><button class="btn btn-sm btn-primary appearance-import-top" id="appearance-import" type="button">'+icon("plus")+'<span>导入主题</span></button></div></div>'+
    '<div class="appearance-wrap appearance-wrap-v2">'+
      '<div class="appearance-current">'+
        '<div class="appearance-current-art" id="ac-art"></div>'+
        '<div class="appearance-current-copy"><span class="appearance-eyebrow">CURRENT APPEARANCE</span><strong id="ac-name"></strong><small id="ac-desc"></small></div>'+
        '<div class="appearance-current-side"><span class="appearance-current-tag" id="ac-tag"></span><div class="ac-side-btns"><button class="btn btn-sm appearance-reset-now-btn" id="appearance-reset-now" type="button">'+icon("refresh")+'<span>恢复默认主题</span></button><button class="btn btn-sm appearance-toggle-preview" id="appearance-toggle-preview" type="button"></button></div></div>'+
      '</div>'+
      '<div class="remote-theme-note" id="remote-theme-note" style="margin:0 0 14px;padding:10px 14px;border-radius:14px;font-size:12px;display:none;background:rgba(91,140,255,.12);border:1px solid rgba(91,140,255,.25);color:var(--text)"></div>'+
      '<section class="ot-section" id="online-theme-section">'+
        '<div class="ot-section-head">'+
          '<div class="ot-section-title"><strong id="ot-title">在线主题库</strong><small id="ot-sub">正在读取主题数据…</small></div>'+
          '<div class="ot-section-tools"><span class="ot-switch-badge" id="ot-switch-badge" hidden></span><button class="btn btn-sm" id="online-theme-refresh" type="button">'+icon("refresh")+'<span>刷新</span></button></div>'+
        '</div>'+
        '<div class="ot-grid" id="online-theme-grid"><div class="ot-loading-box"><i class="ot-spin"></i><span>正在获取主题列表…</span></div></div>'+
      '</section>'+
      '<div class="appearance-gallery">'+
        '<div class="appearance-selector">'+
          '<div class="appearance-selector-head" style="flex-wrap:wrap;gap:8px">'+
            '<div><strong>我的主题库</strong><small id="appearance-count"></small></div>'+
            '<div class="appearance-filter-chips">'+
              '<button class="chip" id="appearance-reset-default" type="button">默认液态玻璃</button>'+
            '</div>'+
          '</div>'+
          '<div class="appearance-grid" role="group" aria-label="已导入外观"></div>'+
        '</div>'+
        '<div class="appearance-live" id="appearance-live">'+
          '<div class="appearance-preview-head"><strong>实时预览</strong><span>真实样式渲染 · 即点即看</span></div>'+
          '<div class="appearance-preview-tools">'+
            '<div class="pv-tool-group" role="group" aria-label="预览深浅色"><button class="chip" type="button" data-pvlight="1">浅色</button><button class="chip" type="button" data-pvlight="0">深色</button></div>'+
            '<div class="pv-tool-group" role="group" aria-label="预览屏幕宽度"><button class="chip" type="button" data-pvmode="desktop">桌面宽屏</button><button class="chip" type="button" data-pvmode="mobile">手机竖屏</button></div>'+
          '</div>'+
          '<div class="appearance-view-tabs" role="group"></div>'+
          '<div class="appearance-frame-shell"><iframe title="实时外观预览" sandbox="allow-same-origin" class="appearance-frame"></iframe></div>'+
        '</div>'+
      '</div>'+
      '<div class="appearance-apply appearance-dock"><div class="appearance-dock-copy"><strong id="appearance-dock-name"></strong><span id="appearance-status"></span></div><div class="appearance-dock-actions"><button class="btn" id="appearance-export-sel" type="button">导出</button><button class="btn btn-primary" id="appearance-apply" type="button">应用外观</button></div></div>'+
    '</div>';
  var grid=root.querySelector(".appearance-grid"),viewTabs=root.querySelector(".appearance-view-tabs"),frame=root.querySelector("iframe"),apply=root.querySelector("#appearance-apply"),status=root.querySelector("#appearance-status"),livePanel=root.querySelector("#appearance-live"),acArt=root.querySelector("#ac-art"),acName=root.querySelector("#ac-name"),acDesc=root.querySelector("#ac-desc"),acTag=root.querySelector("#ac-tag"),dockName=root.querySelector("#appearance-dock-name"),countEl=root.querySelector("#appearance-count"),togglePreviewBtn=root.querySelector("#appearance-toggle-preview");
  var otGrid=root.querySelector("#online-theme-grid"),otTitle=root.querySelector("#ot-title"),otSub=root.querySelector("#ot-sub"),otSwitch=root.querySelector("#ot-switch-badge"),frameShell=root.querySelector(".appearance-frame-shell");
  var options=[],busy=false,exportBusy=false,remoteData=null,remoteLoading=false,remoteError="",remoteStates={},previewCssMap={},paletteMap={};
  var alive=function(){return root.__alive!==false&&root.isConnected;};
  function isRemoteId(id){return !!(Settings.get("remoteThemeActive")&&Settings.get("remoteThemeId")===id);}
  function isRemoteSel(id){return typeof id==="string"&&id.indexOf("remote:")===0;}
  function findOpt(id){for(var i=0;i<options.length;i++)if(options[i].id===id)return options[i];return null;}
  function isInstalledLocal(localId){return !!InstalledThemes.find(localId)||!!findOpt(localId);}
  function findRemoteItem(localId){if(!remoteData||!remoteData.items)return null;for(var i=0;i<remoteData.items.length;i++)if(remoteData.items[i].localId===localId)return remoteData.items[i];return null;}
  function defOpt(){return {id:"__default",name:"默认液态玻璃 · LumiGlass",desc:"优幕原生默认液态玻璃视觉，柔和毛玻璃层与轻盈光感",builtin:false,downloaded:false,defaultCard:true};}
  function localIdFromCurrent(c){return c==="lumiglass"?"__default":c;}
  function curInfo(){
    var c=current==="__default"?"__default":current,ext=c==="__default"?null:findOpt(c);if(ext)return ext;
    if(c!=="__default"&&Settings.get("remoteThemeActive")){return {id:c,name:"远程主题外观",desc:"由远程配置下发的主题外观",builtin:false,downloaded:true};}
    return defOpt();
  }
  function selInfo(){
    if(selected==="__default")return defOpt();
    if(isRemoteSel(selected)){var lid=selected.slice(7),ri=findRemoteItem(lid),lo=findOpt(lid);if(lo)return {id:lid,name:lo.name,desc:lo.desc,palette:lo.palette,remoteLocalId:lid};return {id:lid,name:ri?ri.title:"在线主题预览",desc:ri?(ri.desc||""):"在线主题配色预览",palette:paletteMap[lid]||null,remoteLocalId:lid};}
    return findOpt(selected)||defOpt();
  }
  function swatchHtml(o){
    var idForClass=o.defaultCard?"lumiglass":(o.localId||o.id||"lumiglass"),style="";
    var p=o.palette;
    if(p){var bg=p.bg||"#1b2029",sf=p.surface||"#2a3240",pr=p.primary||"#5b8cff";style=' style="--pv-bg:'+esc(bg)+';--pv-surface:'+esc(sf)+';--pv-primary:'+esc(pr)+';background:'+esc(bg)+'"';}
    return '<span class="appearance-swatch custom-theme '+esc(idForClass)+'"'+style+'><i style="background:'+esc(p&&p.primary?p.primary:"#5b8cff")+'"></i><i style="background:'+esc(p&&p.surface?p.surface:"#354664")+'"></i><i style="background:'+esc(p&&p.primary2?p.primary2:(p&&p.primary?p.primary:"#5b8cff"))+'"></i></span>';
  }
  function updateSummary(){
    var cur=curInfo(),sel=selInfo();
    acArt.innerHTML=swatchHtml(cur);
    acName.textContent=cur.name;
    acDesc.textContent=cur.desc||"";
    acTag.textContent=isRemoteId(cur.id)?"远程主题":(cur.defaultCard?"默认外观":"外部主题");
    acTag.classList.toggle("custom",!cur.defaultCard);
    countEl.textContent=options.length+" 套已下载/导入 · 在线主题库 "+((remoteData&&remoteData.items)||[]).length+" 套";
    var note=root.querySelector("#remote-theme-note");
    if(Settings.get("remoteThemeActive")){note.style.display="block";note.textContent="远程主题外观已开启（目标主题："+(Settings.get("remoteThemeId")||cur.id)+"）。手动切换或应用其他主题后，将按你的个人选择保存。";}else{note.style.display="none";}
    dockName.textContent=sel?sel.name:"";
    livePanel.hidden=!previewOpen;
    togglePreviewBtn.textContent=previewOpen?"收起预览":"展开预览";
    var curIsDef=current==="__default"||current==="lumiglass",isCurSel=(selected==="__default"&&curIsDef)||selected===current;
    apply.disabled=busy||((!isRemoteSel(selected))&&isCurSel&&selected!=="__default")||(selected==="__default"&&curIsDef);
    apply.textContent=busy?"正在处理…":(selected==="__default"&&!curIsDef?"恢复默认外观":(isCurSel?"正在使用":"应用外观"));
    status.textContent=isCurSel?"当前正在使用的外观":(isRemoteSel(selected)?"在线主题预览 · 应用时自动下载并生效":"预览中 · 尚未保存");
  }
  function buildGrid(){
    grid.replaceChildren();
    options.forEach(function(o){
      var remote=isRemoteId(o.id),badge=o.id===current?(remote?"远程使用":"当前使用"):(remote?"远程主题":"已安装");
      var card=el('<div class="appearance-card'+(o.id===selected?' active':'')+(o.id===current?' is-current':'')+'"><button type="button" class="appearance-card-main" data-appearance="'+esc(o.id)+'" aria-pressed="'+(o.id===selected)+'"><div class="appearance-card-preview">'+swatchHtml(o)+'<span class="appearance-card-badge">'+esc(badge)+'</span><span class="appearance-check">'+icon("check")+'</span></div><div class="appearance-card-body"><strong>'+esc(o.name)+'</strong><small>'+esc(o.desc||"")+'</small></div></button><div class="appearance-card-tools" style="position:absolute;top:10px;right:10px;display:flex;gap:6px"><button type="button" class="appearance-export icon-btn" aria-label="导出主题 '+esc(o.name)+'" title="导出主题包" style="width:30px;height:30px">'+icon("download")+'</button><button type="button" class="appearance-delete icon-btn" aria-label="删除主题 '+esc(o.name)+'" title="删除主题" style="position:static;width:30px;height:30px">'+icon("trash")+'</button></div></div>');
      card.querySelector(".appearance-card-main").onclick=function(){selected=o.id;buildGrid();updateSummary();draw();};
      card.querySelector(".appearance-export").onclick=function(e){e.stopPropagation();exportTheme(o);};
      card.querySelector(".appearance-delete").onclick=function(e){e.stopPropagation();deleteTheme(o);};
      grid.appendChild(card);
    });
    var imp=el('<button type="button" class="appearance-card appearance-import-card"><span class="appearance-import-plus">'+icon("plus")+'</span><strong>导入外部主题</strong><small>支持 .zip 主题包、.json 主题或 HTTPS 链接</small></button>');
    imp.onclick=openImportSheet;grid.appendChild(imp);
    var defBtn=root.querySelector("#appearance-reset-default");if(defBtn)defBtn.classList.toggle("active",selected==="__default");
  }
  function buildChoices(){
    options=allAppearances();
    var c=current;
    if(selected!=="__default"&&!isRemoteSel(selected)&&!options.some(function(o){return o.id===selected;}))selected=(c!=="__default"&&options.some(function(o){return o.id===c;}))?c:"__default";
    buildGrid();updateSummary();draw();
  }

  // ---------- Online theme store (themecolor.json) ----------
  function remoteStateOf(localId){
    if(!remoteStates[localId])remoteStates[localId]={status:"idle",pct:0,received:0,total:0,error:""};
    var st=remoteStates[localId];
    if(st.status!=="downloading"){
      var nowInstalled=isInstalledLocal(localId)||!!(findRemoteItem(localId)||{}).installed;
      if(isRemoteId(localId)||current===localId)st.status=nowInstalled?"active":"installed";
      else st.status=nowInstalled?"installed":"idle";
    }
    return st;
  }
  function paletteDots(p){
    if(!p)return "";
    return '<div class="ot-dots">'+[p.primary,p.primary2,p.surface,p.bg,p.text].filter(Boolean).slice(0,5).map(function(c){return '<i style="background:'+esc(c)+'" title="'+esc(c)+'"></i>';}).join("")+'</div>';
  }
  function fmtMb(n){n=Number(n)||0;return n>=1048576?(n/1048576).toFixed(2)+" MB":(n/1024).toFixed(0)+" KB";}
  function cardHtml(it){
    var lid=it.localId,st=remoteStateOf(lid),p=paletteMap[lid],isCur=current===lid,themeOff=remoteData&&remoteData.themeSwitch===false;
    var badge=st.status==="active"?"使用中":st.status==="installed"?"已下载":st.status==="downloading"?"下载中":"未下载";
    var bannerStyle=p?(' style="--ot-bg:'+esc(p.bg||"#1b2029")+';--ot-sf:'+esc(p.surface||"#2a3240")+';--ot-pr:'+esc(p.primary||"#5b8cff")+'"'):"";
    var mainBtn=st.status==="active"?'<button type="button" class="btn btn-sm ot-btn-main" disabled>'+icon("check")+'<span>使用中</span></button>'
      :st.status==="installed"?'<button type="button" class="btn btn-sm btn-primary ot-btn-main" data-a="apply">'+icon("check")+'<span>应用主题</span></button>'
      :'<button type="button" class="btn btn-sm btn-primary ot-btn-main" data-a="download"'+((st.status==="downloading"||themeOff)?' disabled':'')+'><span>'+(st.status==="downloading"?"下载中…":themeOff?"暂停下载":"下载主题")+'</span></button>';
    var progVisible=st.status==="downloading"||st.pct===100&&st.showDone||st.error;
    var progText=st.error?("下载失败："+st.error):(st.status==="downloading"?("正在下载安装"+(st.total>0?(" "+fmtMb(st.received)+" / "+fmtMb(st.total)):"…")+" · "+st.pct+"%"):(st.pct===100?"下载安装完成 100%":""));
    return '<article class="ot-card'+(st.status==="active"?" is-active":"")+(selected==="remote:"+lid?" is-sel":"")+'" data-otid="'+esc(lid)+'">'+
      '<button type="button" class="ot-preview-hit" data-a="preview" aria-label="预览 '+esc(it.title)+'"></button>'+
      '<div class="ot-banner"'+bannerStyle+'><div class="ot-mini-win"><div class="ot-mini-side"></div><div class="ot-mini-body"><i></i><i></i><i></i><b></b></div></div><span class="ot-ver">'+esc(it.version||"1.0.0")+'</span><span class="ot-badge '+st.status+'">'+badge+'</span></div>'+
      '<div class="ot-body"><div class="ot-title-row"><strong>'+esc(it.title)+'</strong>'+paletteDots(p)+'</div><p class="ot-desc">'+esc(it.desc||"主题配色外观包")+'</p>'+
      '<div class="ot-progress'+(progVisible?" show":"")+'"><div class="ot-bar"><i style="width:'+(st.error?100:st.status==="downloading"?Math.max(6,st.pct):st.pct)+'%"></i></div><small>'+esc(progText)+'</small></div>'+
      '<div class="ot-actions"><button type="button" class="btn btn-sm ot-btn-sub" data-a="preview">'+icon("monitor")+'<span>预览</span></button>'+mainBtn+'</div></div></article>';
  }
  function bindCard(card){
    if(!card)return;
    var lid=card.getAttribute("data-otid"),it=findRemoteItem(lid);if(!it)return;
    card.querySelectorAll("[data-a]").forEach(function(b){
      b.onclick=function(e){
        e.stopPropagation();
        var act=b.getAttribute("data-a");
        if(act==="preview")previewRemoteItem(it);
        else if(act==="download")downloadRemote(it,false);
        else if(act==="apply")applyLocalTheme(it.localId);
      };
    });
  }
  function paintOnline(){
    otSwitch.hidden=false;otSwitch.textContent=remoteData&&remoteData.themeSwitch===false?"主题库维护中":"在线主题已开启";
    otSwitch.classList.toggle("off",!!(remoteData&&remoteData.themeSwitch===false));
    otTitle.textContent=(remoteData&&remoteData.title)||"在线主题库";
    otSub.textContent=remoteData?("共 "+remoteData.items.length+" 套主题配色 · 支持在线预览、下载与应用"):("正在读取主题数据…");
    if(remoteLoading&&!remoteData){otGrid.innerHTML='<div class="ot-loading-box"><i class="ot-spin"></i><span>正在获取主题列表…</span></div>';return;}
    if(remoteError&&!remoteData){otGrid.innerHTML='<div class="ot-error-box">'+esc(remoteError)+'<button class="btn btn-sm" type="button" id="ot-retry-btn">重新加载</button></div>';var rb=root.querySelector("#ot-retry-btn");if(rb)rb.onclick=loadRemoteCatalog;return;}
    if(!remoteData){otGrid.innerHTML="";return;}
    otGrid.innerHTML=remoteData.items.map(cardHtml).join("");
    otGrid.querySelectorAll(".ot-card").forEach(bindCard);
  }
  function updateOnlineCard(localId){
    if(!alive()||!otGrid)return;
    var old=otGrid.querySelector('.ot-card[data-otid="'+localId+'"]');
    if(!old){paintOnline();return;}
    var it=findRemoteItem(localId);if(!it)return;
    var tmp=el('<div>'+cardHtml(it)+'</div>').firstElementChild;old.replaceWith(tmp);bindCard(tmp);
  }
  function loadRemoteCatalog(){
    if(remoteLoading)return;
    remoteLoading=true;remoteError="";
    if(!remoteData)otGrid.innerHTML='<div class="ot-loading-box"><i class="ot-spin"></i><span>正在获取主题列表…</span></div>';
    call("themes.remoteCatalog").then(function(res){
      if(!alive())return;
      remoteData=res&&Array.isArray(res.items)?res:{title:"在线主题库",themeSwitch:true,items:[]};
      (remoteData.items||[]).forEach(function(it){if(isInstalledLocal(it.localId))it.installed=true;});
      remoteLoading=false;paintOnline();updateSummary();
      // Warm up CSS palettes & preview CSS (backend caches zip bytes, so no repeated downloads).
      remoteData.items.forEach(function(it){ensureRemoteCss(it,false).then(function(){if(alive())updateOnlineCard(it.localId);}).catch(function(){});});
    }).catch(function(e){remoteLoading=false;remoteError=(e&&e.message)||"主题列表加载失败";if(alive())paintOnline();});
  }
  function ensureRemoteCss(it,force){
    var lid=it.localId;
    if(!force&&previewCssMap[lid])return Promise.resolve(previewCssMap[lid]);
    if(it.installed||isInstalledLocal(lid)){
      return call("themes.css",{id:lid}).then(function(css){if(typeof css==="string"&&css.trim()){previewCssMap[lid]=css;paletteMap[lid]=extractPalette(css);}return previewCssMap[lid]||"";}).catch(function(){return call("themes.previewCss",{url:it.url,localId:lid}).then(function(r){var css=r&&r.css||"";if(css){previewCssMap[lid]=css;paletteMap[lid]=extractPalette(css);}return css;});});
    }
    return call("themes.previewCss",{url:it.url,localId:lid}).then(function(r){var css=r&&r.css||"";if(css){previewCssMap[lid]=css;paletteMap[lid]=extractPalette(css);}return css;});
  }
  function extractPalette(css){
    return {bg:themeCssVar(css,"--bg"),surface:themeCssVar(css,"--surface"),surface2:themeCssVar(css,"--surface2"),primary:themeCssVar(css,"--primary"),primary2:themeCssVar(css,"--primary2"),text:themeCssVar(css,"--text")};
  }
  function previewRemoteItem(it){
    selected="remote:"+it.localId;
    ensureRemoteCss(it,false).then(function(){if(!alive())return;buildGrid();updateSummary();draw();}).catch(function(){});
    buildGrid();updateSummary();draw();
    if(!previewOpen){previewOpen=true;updateSummary();}
    livePanel.scrollIntoView&&setTimeout(function(){if(alive())try{livePanel.scrollIntoView({block:"nearest",behavior:"smooth"});}catch(_){}},80);
  }
  function applyLocalTheme(localId){
    if(busy)return Promise.resolve();
    busy=true;draw();updateOnlineCard(localId);
    return call("settings.set",{key:"appearance",value:localId}).then(function(){
      Settings.data.appearance=localId;current=localId;applyTheme();
      return InstalledThemes.refresh();
    }).then(function(){
      busy=false;if(!isRemoteSel(selected))selected=localId;buildGrid();updateSummary();draw();paintOnline();
      var it=findRemoteItem(localId);toast("已应用「"+(it?it.title:localId)+"」");
    }).catch(function(e){busy=false;draw();paintOnline();toast("应用失败："+(e.message||e));});
  }
  function downloadRemote(it,thenApply){
    var lid=it.localId,st=remoteStateOf(lid);
    if(st.status==="downloading")return Promise.resolve();
    if(remoteData&&remoteData.themeSwitch===false){toast("在线主题库当前处于关闭状态，暂不能下载");return Promise.resolve();}
    st.status="downloading";st.pct=6;st.received=0;st.total=0;st.error="";st.showDone=false;
    var lastEventAt=Date.now();
    var onProg=function(d){if(!d||String(d.id)!==lid)return;lastEventAt=Date.now();st.received=Number(d.received)||0;st.total=Number(d.total)||0;if(st.total>0)st.pct=Math.max(6,Math.min(94,Math.round(st.received/st.total*94)));updateOnlineCard(lid);};
    if(window.Events&&Events.on)Events.on("themeDownload",onProg);
    var timer=setInterval(function(){if(Date.now()-lastEventAt>250){st.pct=Math.min(90,st.pct+3);}updateOnlineCard(lid);},300);
    function finish(){clearInterval(timer);if(window.Events&&Events.map){Events.map.themeDownload=(Events.map.themeDownload||[]).filter(function(f){return f!==onProg;});}}
    return call("themes.installRemote",{url:it.url,title:it.title,desc:it.desc,localId:lid}).then(function(meta){
      finish();st.status="installed";st.pct=100;st.showDone=true;it.installed=true;
      if(meta&&meta.id)previewCssMap[lid]=null;
      return InstalledThemes.refresh().then(function(){return ensureRemoteCss(it,true).catch(function(){return "";});}).then(function(){
        if(!alive())return;
        setTimeout(function(){if(!alive())return;st.showDone=false;st.pct=0;updateOnlineCard(lid);},2600);
        buildChoices();paintOnline();
        if(thenApply){applyLocalTheme(lid);}else toast("「"+it.title+"」下载完成，可直接应用");
      });
    }).catch(function(e){
      finish();st.status="idle";st.pct=0;st.error=(e&&e.message)||"下载异常";
      if(alive()){updateOnlineCard(lid);setTimeout(function(){if(!alive())return;st.error="";updateOnlineCard(lid);},5000);}
      toast("主题下载失败："+st.error);
    });
  }
  root.querySelector("#online-theme-refresh").onclick=function(){loadRemoteCatalog();};
  root.querySelector("#appearance-reset-now").onclick=function(){restoreDefault();};

  // ---------- Preview views & real CSS rendering ----------
  [{id:"widgets",name:"组件大全"},{id:"home",name:"首页"},{id:"search",name:"搜索"},{id:"detail",name:"详情"},{id:"player",name:"播放"},{id:"settings",name:"设置"},{id:"library",name:"收藏 / 历史"},{id:"menus",name:"菜单 / 气泡"},{id:"dialogs",name:"确认弹窗"},{id:"playerSettings",name:"播放器设置"}].forEach(function(o){var b=el('<button class="chip" data-preview="'+o.id+'" type="button">'+o.name+'</button>');b.onclick=function(){view=o.id;draw();};viewTabs.appendChild(b);});
  root.querySelectorAll("[data-pvlight]").forEach(function(b){b.onclick=function(){previewLight=b.getAttribute("data-pvlight")==="1";draw();};});
  root.querySelectorAll("[data-pvmode]").forEach(function(b){b.onclick=function(){previewMobile=b.getAttribute("data-pvmode")==="mobile";draw();};});
  function posters(){return '<div class="card-grid">'+["远山来信","海风与夜","光影纪行","冬日回声","城市之间","慢慢走"].map(function(t,i){return '<div class="card"><div class="card-cover preview-poster poster-'+i+'"><span>0'+(i+1)+'</span><div class="preview-poster-title">'+t+'</div></div><div class="card-title">'+t+'</div></div>';}).join("")+'</div>';}
  function eps(){return '<div class="section-head"><span class="t">集数</span><span class="s">12 集</span></div><div class="ep-grid">'+Array.from({length:12},function(_,i){return '<button class="ep-btn'+(i===1?' active':'')+'">'+(i+1)+'</button>';}).join("")+'</div>';}
  function top(title){return '<div class="topbar"><button class="icon-btn">'+icon("back")+'</button><span class="topbar-title">'+title+'</span></div>';}
  function nav(){return '<nav class="tabbar">'+NAV.map(function(n){return '<button class="nav-item'+(n.id===(view==="settings"?"settings":view==="library"?"favorites":"home")?' active':'')+'">'+icon(n.icon)+'<span>'+n.label+'</span></button>';}).join("")+'</nav>';}
  function widgets(){
    var p=paletteOfPreview();
    var sw=p?'<div class="pv-pal-strip">'+[p.primary,p.primary2,p.bg,p.surface,p.text].map(function(c,i){return '<div class="pv-pal-cell"><i style="background:'+esc(c||"#888")+'"></i><small>'+["主色","辅色","背景","卡片","文字"][i]+'</small></div>';}).join("")+'</div>':"";
    return top("组件预览")+'<div class="pv-widgets">'+
      '<section class="set-group"><div class="set-group-title">主题色板</div>'+(p?sw:'<div class="hint" style="padding:4px 0 10px">默认液态玻璃原生色板 · 切换任意在线或已下载主题可查看其专属色板</div>')+'</section>'+
      '<section class="set-group"><div class="set-group-title">按钮与标签</div><div class="pv-wrow"><button class="btn btn-primary">主要按钮</button><button class="btn">普通按钮</button><button class="btn btn-sm">小号按钮</button><button class="btn" disabled>禁用</button></div><div class="chips" style="margin-top:10px"><button class="chip active">选中标签</button><button class="chip">默认标签</button><button class="chip">更多筛选</button></div><div class="tabs" style="margin-top:10px"><button class="tab active">推荐</button><button class="tab">电影</button><button class="tab">剧集</button></div></section>'+
      '<section class="set-group"><div class="set-group-title">开关 / 输入 / 进度</div><div class="ps-row"><span class="lbl">自动播放下一集</span><div class="switch on"></div></div><div class="ps-row"><span class="lbl">深色画面增强</span><div class="switch"></div></div><input class="text-input" value="远山来信 · 主题输入框" readonly style="margin:8px 0 12px;width:100%;box-sizing:border-box"><div class="custom-range" style="--range-pct:62%"><div class="custom-range-track"><i></i><b></b></div></div></section>'+
      '<section class="set-group"><div class="set-group-title">下拉菜单与消息</div><div class="scope-menu-list" style="padding:6px;border-radius:14px;background:var(--surface);border:1px solid var(--line)"><button class="app-menu-option chosen">'+icon("check")+'<span>液态玻璃主题</span></button><button class="app-menu-option">'+icon("spark")+'<span>应用配色效果</span></button><button class="app-menu-option">'+icon("settings")+'<span>更多主题设置</span></button></div><div class="pv-toast-mock">已应用主题配色效果</div></section>'+
      '<section class="set-group"><div class="set-group-title">海报卡片</div>'+posters()+'</section>'+
    '</div>';
  }
  function paletteOfPreview(){
    var localId=previewLocalId();
    if(paletteMap[localId])return paletteMap[localId];
    if(selected==="__default")return null;
    var o=findOpt(previewLocalId());return o&&o.palette?o.palette:null;
  }
  function previewLocalId(){
    if(isRemoteSel(selected))return selected.slice(7);
    return selected==="__default"?"lumiglass":selected;
  }
  function sample(){
    if(view==="widgets")return widgets();
    if(view==="menus")return top("菜单预览")+'<div style="padding:12px">'+posters()+'</div><div class="sheet center player-anchor-v12 app-anchor-menu open" style="--menu-left:12px;--menu-width:calc(100% - 24px);--anchor-edge:55px;--menu-max-height:75%;--arrow-x:65%;--menu-opacity:1"><div class="sheet-title"><span>影视菜单</span><span class="sp"></span><button class="icon-btn">'+icon("close")+'</button></div><div class="sheet-body"><div class="scope-menu-list">'+[["download","保存图片"],["copy","复制名称"],["heartO","收藏影视"],["settings","更多设置"]].map(function(x){return '<button class="app-menu-option">'+icon(x[0])+'<span>'+x[1]+'</span></button>';}).join("")+'</div></div></div>';
    if(view==="dialogs")return top("弹窗预览")+posters()+'<div class="dialog-mask"><div class="dialog"><div class="dialog-title">保存外观设置？</div><div class="dialog-body">新外观会应用到所有页面、菜单和播放器组件。</div><div class="dialog-actions"><button class="btn">取消</button><button class="btn btn-primary">确定</button></div></div></div>';
    if(view==="playerSettings")return '<div class="preview-video" style="height:100%;background:var(--bg)"></div><div class="sheet center player-anchor-v12 player-settings-v7 player-settings-v8 open" style="--menu-left:8px;--menu-width:calc(100% - 16px);--anchor-edge:14px;--menu-max-height:95%;--menu-opacity:1;--arrow-x:75%"><div class="sheet-title"><span>播放设置</span><span class="sp"></span><button class="icon-btn">'+icon("close")+'</button></div><div class="category-filter" role="tablist">'+[["grid","操作"],["play","播放"],["cpu","解码"],["spark","画质"],["volume","音效"],["list","弹幕"]].map(function(x,i){return '<button class="chip'+(i===1?' active':'')+'" role="tab">'+icon(x[0])+'<span>'+x[1]+'</span></button>';}).join("")+'</div><div class="sheet-body"><div class="category-panel"><section class="ps-section"><div class="ps-label">播放选项</div><div class="ps-row"><span class="lbl">自动播放下一集</span><div class="switch on"></div></div><div class="ps-row"><span class="lbl">记忆播放进度</span><div class="switch"></div></div><div class="ps-label">默认倍速</div><div class="chips"><button class="chip">0.75×</button><button class="chip active">1.0×</button><button class="chip">1.5×</button></div></section><section class="ps-section"><div class="ps-label">跳过片头</div><div class="custom-range" style="--range-pct:38%"><div class="custom-range-track"><i></i><b></b></div></div></section></div></div></div>';
    if(view==="home")return '<div class="topbar home-topbar"><button class="source-chip">示例视频源 '+icon("chevDown")+'</button><span class="home-topbar-spacer"></span><div class="home-topbar-actions"><button class="btn btn-sm home-search-button">'+icon("search")+'<span>搜索</span></button><button class="btn btn-sm home-category-button">全部分类</button></div></div><div class="catalog-nav"><div class="tabs"><button class="tab active">推荐</button><button class="tab">电影</button><button class="tab">剧集</button><button class="tab">动漫</button></div></div>'+posters();
    if(view==="search")return '<div class="topbar"><div class="searchbar">'+icon("search")+'<input value="光影" readonly></div><button class="btn btn-primary">搜索</button></div><div class="search-scope-tabs"><button class="scope-tab">全部</button><button class="scope-tab active">当前源</button><button class="scope-tab">视频源 B</button></div><section class="search-group"><div class="search-group-head"><strong>当前源</strong><span>6 部</span></div>'+posters()+'</section>';
    if(view==="detail")return top("影视详情")+'<div class="detail-hero"><div class="fg"><div class="detail-cover preview-poster poster-0"><span>01</span></div><div class="detail-info"><div class="detail-kicker">影视详情 / FILM</div><div class="detail-title">远山来信</div><div class="detail-meta">2026 · 剧情 · 12 集</div><div class="detail-tags"><span class="t">温暖</span><span class="t">旅行</span></div></div></div></div><div class="detail-content"><div class="detail-actions"><button class="btn btn-primary" style="flex:1">'+icon("play")+' 播放</button><button class="btn">'+icon("heartO")+' 收藏</button></div><div class="detail-desc"><div class="detail-section-label">故事简介</div><div class="txt">沿着山间小路，一段关于重逢与远方的故事缓缓展开。</div></div><div id="eps">'+eps()+'</div></div>';
    if(view==="player")return '<div class="player-page portrait" style="height:auto;min-height:100%"><div class="player-stage preview-video"><div class="preview-scene">'+icon("play")+'</div><div class="preview-progress"><i></i></div></div><div class="player-info"><div class="pi-head"><div class="pi-kicker"><i></i> 正在观看 <span>NOW PLAYING</span></div><div class="pi-title">远山来信 '+icon("chevRight")+'</div><div class="pi-sub">第 2 集 · 示例视频源</div><div class="player-title-actions"><button class="title-action">'+icon("heartO")+'收藏</button><button class="title-action">'+icon("monitor")+'投屏</button><button class="title-action">'+icon("download")+'缓存</button></div></div><div class="ep-panel-embed"><div class="episode-label">播放线路 <span>2 条</span></div><div class="line-chips route-list"><button class="route-choice active"><span class="route-number">01</span><span class="route-name">高清线路</span></button><button class="route-choice"><span class="route-number">02</span><span class="route-name">备用线路</span></button></div>'+eps()+'</div></div></div>';
    if(view==="settings")return top("设置")+'<div id="groups"><div class="set-group"><div class="set-group-title">内容</div>'+setItem({icon:"grid",label:"视频源",sub:"安装、更新和管理",arrow:true}).outerHTML+setItem({icon:"download",label:"下载管理",arrow:true}).outerHTML+'</div><div class="set-group"><div class="set-group-title">播放</div>'+setItem({icon:"play",label:"播放设置",sub:"手势、倍速、画质",arrow:true}).outerHTML+'</div><div class="set-group"><div class="set-group-title">外观</div>'+setItem({icon:"brightness",label:"外观主题",value:selected==="__default"?"优幕默认":selInfo().name.split(" · ")[0],arrow:true}).outerHTML+'</div></div>';
    return top("我的片单")+'<div class="rowlist">'+["远山来信","海风与夜","光影纪行"].map(function(t,i){return '<div class="row"><div class="row-cover portrait preview-poster poster-'+i+'"></div><div class="row-body"><div class="row-title">'+t+'</div><div class="row-sub">示例视频源 · 第 '+(i+1)+' 集</div></div><button class="icon-btn">'+icon("play")+'</button></div>';}).join("")+'</div>';
  }
  function draw(){
    grid.querySelectorAll(".appearance-card-main").forEach(function(b){var yes=b.dataset.appearance===selected;b.setAttribute("aria-pressed",String(yes));var card=b.closest(".appearance-card");if(card)card.classList.toggle("active",yes);});
    viewTabs.querySelectorAll("button").forEach(function(b){b.classList.toggle("active",b.dataset.preview===view);});
    root.querySelectorAll("[data-pvlight]").forEach(function(b){b.classList.toggle("active",(b.getAttribute("data-pvlight")==="1")===previewLight);});
    root.querySelectorAll("[data-pvmode]").forEach(function(b){b.classList.toggle("active",(b.getAttribute("data-pvmode")==="mobile")===previewMobile);});
    frameShell.classList.toggle("pv-mobile",previewMobile);
    var sel=selInfo();dockName.textContent=sel?sel.name:"";
    var lid=previewLocalId();
    var isDef=selected==="__default";
    var designId=isDef?"lumiglass":lid;
    var cls=(previewLight?"light ":"")+((isDef||!lid)?"":"appearance-"+designId+" ")+((view==="player"||view==="playerSettings")?"player-open":"");
    var extCss="";
    if(!isDef){
      extCss=previewCssMap[lid]||"";
      if(!extCss){var stEl=document.getElementById("theme-css-"+lid);if(stEl)extCss=stEl.textContent||"";}
      if(isRemoteSel(selected)&&!previewCssMap[lid]){var it=findRemoteItem(lid);if(it)ensureRemoteCss(it,false).then(function(){if(!alive())return;previewCssMap[lid]&&(draw());}).catch(function(){});}
    }
    var links=Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(function(l){return l.href;}).filter(function(h){return !!h;});
    var linkHtml=links.map(function(h){return '<link rel="stylesheet" href="'+esc(h)+'">';}).join("");
    var baseCss='<style>html,body{margin:0;overflow:hidden}#app{pointer-events:none}.preview-page{position:absolute;inset:0;overflow:auto;padding-bottom:70px;box-sizing:border-box}.player-open .preview-page{padding-bottom:0}.preview-page .topbar{position:relative}.preview-page #eps{margin-bottom:16px}.tabbar{display:flex!important}.preview-page .detail-hero{margin-top:8px}.pv-widgets{padding:0 12px 24px}.pv-widgets .set-group{margin:12px 0;padding:14px;border-radius:16px;background:var(--surface);border:1px solid var(--line)}.pv-wrow{display:flex;flex-wrap:wrap;gap:8px}.pv-pal-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;padding:6px 0}.pv-pal-cell{text-align:center;font-size:10px;color:var(--text2)}.pv-pal-cell i{display:block;height:34px;border-radius:10px;margin-bottom:5px;border:1px solid rgba(128,128,128,.2)}.pv-toast-mock{display:inline-block;margin-top:12px;padding:8px 14px;border-radius:99px;background:var(--surface2);color:var(--text);border:1px solid var(--line);font-size:12px}</style>';
    var themeTag=extCss?'<style data-preview-theme="'+esc(lid)+'">'+extCss.replace(/<\/style/gi,"<\\/style")+'</style>':"";
    var html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base href="'+esc(location.href)+'">'+linkHtml+baseCss+themeTag+'</head><body data-design="'+esc(designId)+'" class="'+esc(cls)+'"><div id="app"><div class="preview-page '+(view==="home"?"home-page":view==="search"?"search-pager-page":"")+'">'+sample()+'</div>'+(view!=="player"&&view!=="playerSettings"?nav():"")+'</div></body></html>';
    frame.srcdoc=html;
    updateSummary();
  }
  function buildCurrentThemeCss(){
    var cs=getComputedStyle(document.body),pairs=[],seen={};
    for(var i=0;i<cs.length;i++){var k=cs[i];if(typeof k==="string"&&k.indexOf("--")===0&&!seen[k]){seen[k]=true;var v=String(cs.getPropertyValue(k)||"").trim();if(v&&v.length<=160)pairs.push(k+": "+v+";");}}
    return 'body[data-design="__THEME_ID__"], body.appearance-__THEME_ID__ {\n  '+pairs.join("\n  ")+'\n}';
  }
  function exportTheme(o){
    if(exportBusy)return;
    if(isRemoteSel(selected)){toast("请先下载该主题到本地后再导出");return;}
    exportBusy=true;
    var isDef=!o||o.defaultCard||o.id==="__default";
    var name=isDef?"优幕液态玻璃主题":(o.name||"优幕主题");
    var payload=isDef?{name:name,css:buildCurrentThemeCss()}:{id:o.id};
    call("themes.export",payload).then(function(res){
      if(!res||!res.base64)throw Error("导出数据为空");
      return call("device.exportThemeZip",{base64:res.base64,name:res.name||name+".zip"});
    }).then(function(r){exportBusy=false;if(r&&r.path)toast("主题包已导出："+r.path);}).catch(function(e){exportBusy=false;if(e&&e.message!=="已取消")toast("导出失败："+(e.message||e));});
  }
  function restoreDefault(){
    if(busy)return Promise.resolve();
    busy=true;selected="__default";draw();
    return call("settings.set",{key:"appearance",value:"__default"}).then(function(){
      Settings.data.appearance="__default";current="__default";applyTheme();
      return InstalledThemes.refresh();
    }).then(function(){busy=false;buildChoices();paintOnline();toast("已恢复默认液态玻璃主题");})
      .catch(function(e){busy=false;draw();toast("恢复默认失败："+(e.message||e));});
  }
  function deleteTheme(o){
    if(busy)return;
    confirmDlg({title:"删除主题",body:"确认删除「"+o.name+"」？删除后该主题包会从本机移除"+(current===o.id?"，并恢复默认液态玻璃外观":"")+"。",danger:true,okText:"删除"}).then(function(ok){
      if(!ok)return;
      busy=true;draw();
      return call("themes.delete",{id:o.id}).then(function(){
        if(current===o.id){return call("settings.set",{key:"appearance",value:"__default"}).then(function(){current="__default";Settings.data.appearance="__default";applyTheme();});}
      }).then(function(){return InstalledThemes.refresh();}).then(function(){if(selected===o.id)selected=current;busy=false;buildChoices();paintOnline();toast("已删除主题");}).catch(function(e){busy=false;draw();toast("删除失败："+e.message);});
    });
  }
  function openImportSheet(){
    var body=el('<div class="theme-import-panel"><div class="theme-import-block"><div class="theme-import-title">'+icon("folder")+'<div><strong>本地主题包</strong><small>支持 .zip（theme.json + theme.css）或 .json（含 name 与 css / palette）</small></div></div><div style="display:flex;gap:8px"><button type="button" class="btn btn-primary" id="theme-pick" style="flex:1">选择 .zip 主题包</button><button type="button" class="btn" id="theme-pick-json">选择 .json</button></div></div><div class="theme-import-divider"><span>或</span></div><div class="theme-import-block"><div class="theme-import-title">'+icon("link")+'<div><strong>从网络链接导入</strong><small>仅支持 HTTPS 地址，最大 8 MB</small></div></div><input class="text-input" id="theme-url" type="url" placeholder="https://example.com/theme.zip" autocomplete="off"><button type="button" class="btn btn-block" id="theme-url-go">从链接导入</button></div><p class="hint theme-import-status" role="status"></p></div>');
    var sh=sheet({title:"导入外部主题",body:body,center:true}),pick=body.querySelector("#theme-pick"),pickJson=body.querySelector("#theme-pick-json"),urlInput=body.querySelector("#theme-url"),urlGo=body.querySelector("#theme-url-go"),msg=body.querySelector(".theme-import-status");
    var working=false;
    function setWorking(v,text){working=v;pick.disabled=v;pickJson.disabled=v;urlGo.disabled=v;urlInput.disabled=v;if(text)msg.textContent=text;}
    function done(meta){
      return InstalledThemes.refresh().then(function(){
        var id=meta&&meta.id?String(meta.id):"";
        sh.close();busy=false;if(id){selected=id;current=id;}buildChoices();paintOnline();
        if(id){var card=grid.querySelector('.appearance-card-main[data-appearance="'+id.replace(/"/g,"")+'"]');if(card&&card.scrollIntoView)try{card.scrollIntoView({block:"nearest"});}catch(_){}}
        toast("主题已导入，可预览后应用");
      });
    }
    pick.onclick=function(){
      if(working)return;setWorking(true,"正在选择主题包…");
      pickFile(".zip",false,{kind:"themeImport"}).then(function(f){if(!f||!f.base64)throw Error("请选择 .zip 格式的主题包");setWorking(true,"正在安装「"+(f.name||"主题包")+"」…");return call("themes.install",{base64:f.base64,name:f.name||""});}).then(done).catch(function(e){if(e&&e.message!=="已取消")msg.textContent="导入失败："+(e.message||"请检查主题包");}).then(function(){setWorking(false);});
    };
    pickJson.onclick=function(){
      if(working)return;setWorking(true,"正在选择 .json 主题…");
      pickFile(".json,application/json",false,{kind:"themeImportJson"}).then(function(f){
        if(!f||!f.text)throw Error("主题 JSON 内容为空");
        var j=JSON.parse(f.text),css="",name=String(j.name||j.title||(f.name||"").replace(/\.json$/i,"")||"导入主题");
        if(typeof j.css==="string"&&j.css.trim())css=j.css;else if(j.theme&&typeof j.theme.css==="string")css=j.theme.css;
        else {var pal=j.palette||j.colors||j.tokens;if(pal&&typeof pal==="object"){var lines=[];Object.keys(pal).forEach(function(k){var key=k.indexOf("--")===0?k:"--"+k;lines.push(key+": "+String(pal[k])+";");});css='body[data-design="__THEME_ID__"], body.appearance-__THEME_ID__ {\n'+lines.join("\n")+'\n}';}}
        if(!css.trim())throw Error("JSON 中未找到 css 或 palette 颜色配置");
        return call("themes.installCss",{name:name,css:css});
      }).then(done).catch(function(e){if(e&&e.message!=="已取消")msg.textContent="导入失败："+(e.message||"JSON 格式错误");}).then(function(){setWorking(false);});
    };
    urlGo.onclick=function(){
      if(working)return;var url=urlInput.value.trim();if(!/^https:\/\//i.test(url)){msg.textContent="请输入以 https:// 开头的主题包链接";return;}
      setWorking(true,"正在下载并安装主题…");
      call("themes.installUrl",{url:url}).then(done).catch(function(e){msg.textContent="导入失败："+((e&&e.message)||"请检查链接或主题包");}).then(function(){setWorking(false);});
    };
  }
  apply.onclick=function(){
    if(busy)return;
    if(selected==="__default"){restoreDefault();return;}
    if(isRemoteSel(selected)){
      var lid=selected.slice(7),it=findRemoteItem(lid);
      if(!it){applyLocalTheme(lid);return;}
      if(isInstalledLocal(lid))applyLocalTheme(lid);
      else downloadRemote(it,true);
      return;
    }
    applyLocalTheme(selected);
  };
  root.querySelector("#back").onclick=function(){Router.back();};
  root.querySelector("#appearance-import").onclick=openImportSheet;
  root.querySelector("#appearance-export-top").onclick=function(){var s=selInfo();exportTheme(s.defaultCard||s.id==="__default"?defOpt():s);};
  root.querySelector("#appearance-export-sel").onclick=function(){var s=selInfo();exportTheme(s.defaultCard?defOpt():s);};
  root.querySelector("#appearance-reset-default").onclick=function(){selected="__default";previewOpen=true;buildGrid();updateSummary();draw();};
  togglePreviewBtn.onclick=function(){previewOpen=!previewOpen;updateSummary();};
  buildChoices();
  loadRemoteCatalog();
  if(window.InstalledThemes)InstalledThemes.refresh().then(function(){if(alive())buildChoices();});
  root.__appearanceTest={selectRemote:function(lid){selected="remote:"+lid;return ensureRemoteCss(findRemoteItem(lid)||{localId:lid,url:""},false).then(function(){draw();});},selected:function(){return selected;}};
};

function openSponsorSheet(){
  var b=el('<div class="sponsor-panel"><div class="sponsor-tabs" role="tablist" aria-label="支付方式"><button role="tab" data-pay="wechat">微信支付</button><button role="tab" data-pay="alipay">支付宝</button></div><div class="sponsor-image"><img alt=""/></div><p class="sponsor-hint">自愿赞助 · 请核对收款人后付款</p><div class="sponsor-error" hidden>收款码加载失败，请确认软件资源完整。</div></div>');
  var img=b.querySelector("img"),error=b.querySelector(".sponsor-error");
  img.onload=function(){error.hidden=true;};img.onerror=function(){error.hidden=false;};
  function select(pay){b.querySelectorAll("[data-pay]").forEach(function(t){var on=t.dataset.pay===pay;t.classList.toggle("active",on);t.setAttribute("aria-selected",String(on));});error.hidden=true;img.alt=pay==="wechat"?"微信收款码":"支付宝收款码";img.src=pay==="wechat"?"wechat-pay.png":"alipay-pay.jpg";}
  b.querySelectorAll("[data-pay]").forEach(function(t){t.onclick=function(){select(t.dataset.pay);};});select("wechat");sheet({title:"赞助",body:b,center:true});
}
Pages.about = function (root) {
  root.innerHTML = '<div class="topbar"><button class="icon-btn" id="back">' + icon("back") +
    '</button><span class="topbar-title">关于</span></div>' +
    '<div class="about-box"><div class="logo-big"><img src="youmu.svg" alt="优幕" width="64" height="64"><div>优幕</div></div>' +
    "<div>版本 " + esc(App.info.version || "1.1.0") + " · " + (isDesktop() ? "Windows" : "Android") + "</div>" +
    "<div>数据目录：" + esc(App.info.dataDir || "") + "</div>" +
    '<div style="margin-top:16px;text-align:left;line-height:1.9">' +
    "本应用为开源学习项目，不存储、不上传、不分发任何影视内容，所有内容均来自用户自行安装的第三方视频源模块。" +
    "视频源模块会访问其清单中声明的第三方站点，请只安装可信来源的模块。" +
    "观看内容仅供个人学习交流，请支持正版。模块中的广告、链接等均由第三方提供，请自行鉴别。" +
    "</div></div>";
  [["官方网站","https://uaoan.github.io/UYouMuPlayer/","link"],["开源地址","https://github.com/uaoan/UYouMuPlayer","link"],["QQ群 · 913067425","https://qm.qq.com/q/AEPKLYf7A4","info"]].forEach(function(o){root.querySelector(".about-box").appendChild(setItem({icon:o[2],label:o[0],arrow:true,onClick:function(){externalLink(o[1]);}}));});
  root.querySelector(".about-box").appendChild(setItem({icon:"history",label:"更新日志",sub:"查看各版本的更新内容",arrow:true,onClick:function(){Router.push("updateLog");}}));
  if(App.platform==="android"||App.platform==="windows")root.querySelector(".about-box").appendChild(setItem({icon:"list",label:"软件日志",sub:"查看闪退、异常与运行日志",arrow:true,onClick:function(){Router.push("logs");}}));
  var support=el('<section class="about-support"><h3>支持作者</h3><p>优幕永久免费。赞助完全自愿，不影响任何功能，所得用于持续开发与维护。</p></section>');
  var donate=setItem({icon:"heart",label:"赞助",sub:"查看微信 / 支付宝收款码",arrow:true,onClick:openSponsorSheet});support.appendChild(donate);
  support.appendChild(setItem({icon:"link",label:"爱发电赞助",sub:"其他赞助方式（浏览器打开）",arrow:true,onClick:function(){externalLink("https://afdian.com/a/uaoan");}}));
  root.querySelector(".about-box").appendChild(support);
  root.querySelector("#back").onclick = function () { Router.back(); };
};

/* ================= SOFTWARE LOGS ================= */
Pages.logs = function (root) {
  root.classList.add("logs-page");
  root.innerHTML = '<div class="logs-sticky-head"><div class="topbar"><button class="icon-btn" id="logs-back" aria-label="返回">' + icon("back") +
    '</button><span class="topbar-title">软件日志</span><button class="icon-btn" id="logs-refresh" aria-label="刷新日志" title="刷新日志">' + icon("refresh") +
    '</button><button class="icon-btn" id="logs-clear" aria-label="清空日志" title="清空日志">' + icon("trash") + '</button></div></div>' +
    '<div class="logs-wrap">' +
      '<div class="logs-summary"><div class="logs-summary-ico">' + icon("list") + '</div><div class="logs-summary-copy"><strong>诊断与崩溃日志</strong><small id="logs-summary-text">正在读取本地日志…</small></div></div>' +
      '<div class="logs-layout">' +
        '<aside class="logs-side"><div class="logs-side-head"><span>日志文件</span><b id="logs-count">0</b></div><div class="logs-list" id="logs-list" role="listbox" aria-label="日志文件列表"></div></aside>' +
        '<section class="logs-viewer"><div class="logs-viewer-head"><div class="logs-viewer-title"><strong id="logs-file-name">请选择日志</strong><small id="logs-file-meta">崩溃、异常与运行记录都保存在本机，不会上传。</small></div><button class="btn btn-sm logs-copy" id="logs-copy" disabled>' + icon("copy") + '<span>复制</span></button></div><pre class="logs-text" id="logs-text" tabindex="0">选择左侧日志文件查看详细内容。</pre></section>' +
      '</div>' +
    '</div>';
  var back = root.querySelector("#logs-back"), refresh = root.querySelector("#logs-refresh"), clear = root.querySelector("#logs-clear"),
    listEl = root.querySelector("#logs-list"), textEl = root.querySelector("#logs-text"), fileName = root.querySelector("#logs-file-name"),
    fileMeta = root.querySelector("#logs-file-meta"), countEl = root.querySelector("#logs-count"), summary = root.querySelector("#logs-summary-text"), copyBtn = root.querySelector("#logs-copy");
  var logs = [], currentId = "", loading = false, alive = function () { return root.__alive !== false && root.isConnected; };
  function fmtSize(n) { n = Number(n) || 0; if (n >= 1048576) return (n / 1048576).toFixed(2) + " MB"; if (n >= 1024) return (n / 1024).toFixed(1) + " KB"; return n + " B"; }
  function fmtTime(ms) { if (!ms) return ""; var d = new Date(Number(ms)); if (isNaN(d.getTime())) return ""; function p(v) { return String(v).padStart(2, "0"); } return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); }
  function kindInfo(k) {
    if (k === "crash") return { label: "崩溃", cls: "crash", ico: "alert" };
    if (k === "startup") return { label: "启动", cls: "startup", ico: "update" };
    if (k === "lifecycle") return { label: "生命周期", cls: "lifecycle", ico: "history" };
    return { label: "运行", cls: "runtime", ico: "list" };
  }
  function paintEmpty(msg) {
    listEl.innerHTML = '<div class="logs-empty">' + icon("folder") + '<strong>暂无日志</strong><small>' + esc(msg || "软件运行、异常或闪退后会自动在这里留下日志。") + '</small></div>';
  }
  function renderList() {
    countEl.textContent = String(logs.length);
    if (!logs.length) { paintEmpty(); return; }
    listEl.innerHTML = "";
    logs.forEach(function (f) {
      var ki = kindInfo(f.kind);
      var btn = el('<button type="button" class="logs-item ' + ki.cls + (f.id === currentId ? " active" : "") + '" role="option" aria-selected="' + (f.id === currentId) + '"><span class="logs-item-ico">' + icon(ki.ico) + '</span><span class="logs-item-copy"><strong>' + esc(f.name) + '</strong><small>' + esc(ki.label + " · " + fmtTime(f.mtime) + " · " + fmtSize(f.size)) + '</small></span></button>');
      btn.onclick = function () { selectLog(f.id); };
      listEl.appendChild(btn);
    });
  }
  function selectLog(id) {
    if (!id || loading) return; currentId = id; renderList(); copyBtn.disabled = true;
    var item = logs.find(function (f) { return f.id === id; });
    fileName.textContent = item ? item.name : "读取中…"; fileMeta.textContent = "正在加载日志内容…"; textEl.textContent = "";
    loading = true;
    call("logs.read", { id: id }).then(function (r) {
      loading = false; if (!alive() || currentId !== id) return;
      var ki = kindInfo(r.kind || (item && item.kind));
      fileName.textContent = r.name || id;
      fileMeta.textContent = ki.label + " · " + fmtTime(r.mtime) + " · " + fmtSize(r.size) + (r.truncated ? " · 仅显示末尾部分" : "");
      textEl.textContent = r.text || "（日志内容为空）";
      textEl.scrollTop = textEl.scrollHeight;
      copyBtn.disabled = !(r.text || "");
    }).catch(function (e) {
      loading = false; if (!alive()) return;
      fileMeta.textContent = "读取失败"; textEl.textContent = (e && e.message) || "无法读取该日志文件";
    });
  }
  function load(keepSelection) {
    if (loading) return; loading = true; refresh.classList.add("spinning");
    if (!keepSelection) { textEl.textContent = "正在读取日志列表…"; }
    call("logs.list").then(function (rows) {
      loading = false; refresh.classList.remove("spinning"); if (!alive()) return;
      logs = Array.isArray(rows) ? rows.filter(function (f) { return f && f.id; }) : [];
      var crashes = logs.filter(function (f) { return f.kind === "crash"; }).length;
      summary.textContent = logs.length ? ("共 " + logs.length + " 个日志文件" + (crashes ? "，其中 " + crashes + " 个崩溃日志" : "") + " · 保存于本机") : "暂无日志文件，运行异常或闪退时会自动记录";
      if (currentId && !logs.some(function (f) { return f.id === currentId; })) currentId = "";
      renderList();
      if (!logs.length) { fileName.textContent = "暂无日志"; fileMeta.textContent = "崩溃、异常与运行记录都保存在本机，不会上传。"; textEl.textContent = "暂无日志文件。\n\n软件发生异常、闪退或重要运行事件后会写入这里。"; copyBtn.disabled = true; return; }
      var target = (currentId && logs.some(function (f) { return f.id === currentId; })) ? currentId : logs[0].id;
      selectLog(target);
    }).catch(function (e) {
      loading = false; refresh.classList.remove("spinning"); if (!alive()) return;
      logs = []; currentId = ""; summary.textContent = "读取日志失败：" + ((e && e.message) || "请重试"); paintEmpty("读取日志列表失败：" + ((e && e.message) || "请重试"));
      fileName.textContent = "读取失败"; fileMeta.textContent = ""; textEl.textContent = "读取日志列表失败：" + ((e && e.message) || "请重试"); copyBtn.disabled = true;
    });
  }
  back.onclick = function () { Router.back(); };
  refresh.onclick = function () { load(true); };
  clear.onclick = function () {
    if (!logs.length) { toast("暂无日志可清空"); return; }
    confirmDlg({ title: "清空软件日志？", body: "将删除本机保存的 " + logs.length + " 个运行与崩溃日志文件，此操作不可恢复。", okText: "清空日志", cancelText: "取消" }).then(function (ok) {
      if (!ok) return;
      call("logs.clear").then(function (r) { logs = []; currentId = ""; toast("已清空 " + ((r && r.removed) || 0) + " 个日志文件"); load(false); }, function (e) { toast((e && e.message) || "清空失败"); });
    });
  };
  copyBtn.onclick = function () {
    var t = textEl.textContent || ""; if (!t) return;
    var done = function () { toast("已复制日志内容"); };
    var fail = function () { toast("复制失败"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { call("device.copy", { text: t }).then(done, fail); });
    else call("device.copy", { text: t }).then(done, fail);
  };
  load(false);
};

/* ================= UPDATE LOG ================= */
Pages.updateLog = function(root){
  root.classList.add("library-timeline-page","update-log-page");
  root.innerHTML='<div class="library-sticky-head"><div class="topbar"><button class="icon-btn" id="back" aria-label="返回">'+icon("back")+'</button><span class="topbar-title">更新日志</span><button class="icon-btn" id="update-log-refresh" aria-label="刷新更新日志" title="刷新更新日志">'+icon("update")+'</button></div><div class="library-date-tabs update-log-tabs" role="tablist" aria-label="版本时间轴" hidden></div></div><div class="rowlist update-log-list" aria-busy="true"></div>';
  var header=root.querySelector(".library-sticky-head"),bar=root.querySelector(".update-log-tabs"),list=root.querySelector(".update-log-list"),refresh=root.querySelector("#update-log-refresh");
  var sections=[],nodes=[],active=-1,raf=0,lockUntil=0,requestId=0,pad=null,observer=null;
  function behavior(){return matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth";}
  function current(id){return root.__alive!==false&&id===requestId;}
  function setActive(i,center){
    if(i<0||i>=nodes.length)return;
    if(active!==i){active=i;nodes.forEach(function(b,j){var on=j===i;b.classList.toggle("active",on);b.setAttribute("aria-selected",String(on));b.tabIndex=on?0:-1;sections[j].classList.toggle("active",on);});}
    if(center){var b=nodes[i],x=bar.scrollLeft+b.getBoundingClientRect().left-bar.getBoundingClientRect().left+(b.offsetWidth-bar.clientWidth)/2;bar.scrollTo({left:Math.max(0,x),behavior:behavior()});}
  }
  function resizePad(){if(!pad||!sections.length||!root.isConnected)return;var last=sections[sections.length-1];pad.style.height=Math.max(0,root.clientHeight-header.offsetHeight-last.offsetHeight-parseFloat(getComputedStyle(list).paddingBottom||0)-2)+"px";}
  function pick(i){if(!sections[i])return;setActive(i,true);lockUntil=Date.now()+850;var y=root.scrollTop+sections[i].getBoundingClientRect().top-header.getBoundingClientRect().bottom;root.scrollTo({top:Math.max(0,y),behavior:behavior()});}
  function spy(){raf=0;if(!sections.length||!root.isConnected||Date.now()<lockUntil)return;var line=header.getBoundingClientRect().bottom+24,i=0;sections.forEach(function(n,j){if(n.getBoundingClientRect().top<=line)i=j;});if(root.scrollTop>0&&root.scrollTop+root.clientHeight>=root.scrollHeight-3)i=sections.length-1;if(i!==active)setActive(i,true);}
  function scheduleSpy(){if(!raf)raf=requestAnimationFrame(spy);}
  function unlock(){lockUntil=0;scheduleSpy();}
  root.addEventListener("scroll",scheduleSpy,{passive:true});
  root.addEventListener("scrollend",function(){if(Date.now()<lockUntil){lockUntil=0;scheduleSpy();}},{passive:true});
  ["wheel","touchstart","pointerdown"].forEach(function(type){root.addEventListener(type,function(e){if(!header.contains(e.target))unlock();},{passive:true});});
  bar.addEventListener("keydown",function(e){var i=active;if(e.key==="ArrowRight")i++;else if(e.key==="ArrowLeft")i--;else if(e.key==="Home")i=0;else if(e.key==="End")i=nodes.length-1;else return;e.preventDefault();i=Math.max(0,Math.min(nodes.length-1,i));pick(i);if(nodes[i])nodes[i].focus({preventScroll:true});});
  bar.addEventListener("wheel",function(e){if(bar.scrollWidth<=bar.clientWidth||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;e.preventDefault();bar.scrollLeft+=e.deltaY;},{passive:false});
  function stopObserver(){if(observer){observer.disconnect();observer=null;}}
  function draw(data){
    stopObserver();sections=[];nodes=[];active=-1;lockUntil=0;pad=null;bar.replaceChildren();list.replaceChildren();
    if(!Array.isArray(data))throw new Error("更新日志格式错误");
    var entries=data.filter(function(v){return v&&typeof v.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v.date)&&typeof v.title==="string"&&v.title.trim()&&typeof v.content==="string";}).sort(function(a,b){return b.date.localeCompare(a.date);});
    if(data.length&&!entries.length)throw new Error("更新日志中没有有效的版本记录");
    bar.hidden=!entries.length;
    if(!entries.length){list.innerHTML=emptyView("暂无更新日志","history");return;}
    entries.forEach(function(v,i){
      var b=el('<button type="button" class="library-node update-log-node" role="tab"><span class="update-log-date"></span><span class="update-log-version"></span><i></i></button>');
      var version=v.title.match(/(?:^|\s)(v?\d+(?:\.\d+)+(?:[-+][\w.]+)?)/i);
      b.querySelector(".update-log-date").textContent=v.date;
      b.querySelector(".update-log-version").textContent=version?version[1]:v.title;b.title=v.title;b.id="update-log-tab-"+i;b.setAttribute("aria-controls","update-log-entry-"+i);b.onclick=function(){pick(i);};bar.appendChild(b);nodes.push(b);
      var section=el('<article class="update-log-entry"><div class="library-day-heading"><i></i><strong></strong></div><div class="update-log-card"><h2></h2><div class="update-log-content"></div></div></article>');
      section.id="update-log-entry-"+i;section.setAttribute("aria-labelledby",b.id);section.querySelector("strong").textContent=v.date;section.querySelector("h2").textContent=v.title;section.querySelector(".update-log-content").textContent=v.content;list.appendChild(section);sections.push(section);
    });
    pad=el('<div class="library-end-space" aria-hidden="true"></div>');list.appendChild(pad);root.scrollTop=0;setActive(0,false);resizePad();requestAnimationFrame(resizePad);
    if(window.ResizeObserver){observer=new ResizeObserver(resizePad);observer.observe(root);observer.observe(header);observer.observe(sections[sections.length-1]);}
  }
  function load(){var id=++requestId;stopObserver();sections=[];nodes=[];pad=null;bar.hidden=true;refresh.disabled=true;list.setAttribute("aria-busy","true");list.innerHTML='<div class="loading-box"><div class="spinner"></div></div>';return call("app.updateLog").then(function(data){if(current(id))draw(data);}).catch(function(e){if(current(id)){bar.hidden=true;list.replaceChildren(errorView("更新日志加载失败："+e.message,load));}}).finally(function(){if(current(id)){refresh.disabled=false;list.setAttribute("aria-busy","false");}});}
  root.querySelector("#back").onclick=function(){Router.back();};refresh.onclick=load;
  root.__suspend=function(){stopObserver();if(raf)cancelAnimationFrame(raf);raf=0;};root.__resume=function(){resizePad();scheduleSpy();if(pad&&window.ResizeObserver&&!observer){observer=new ResizeObserver(resizePad);observer.observe(root);observer.observe(header);observer.observe(sections[sections.length-1]);}};load();
};

/* ================= SOURCES ================= */
Pages.sources = function (root) {
  var state = { items: [], query: "", selecting: false, chosen: new Set(), tbSelecting: false, tbChosen: new Set(), view: Settings.get("sourceViewTab", "youmu") === "tvbox" ? "tvbox" : "youmu", updates: {} };
  var expandedLinks = {}, inspectCache = {};
  root.innerHTML =
    '<div class="topbar"><button class="icon-btn" id="back">' + icon("back") + "</button>" +
    '<span class="topbar-title">视频源</span>' +
    '<button class="icon-btn" id="search">' + icon("search") + "</button>" +
    '<button class="icon-btn" id="manage">' + icon("trash") + "</button>" +
    '<button class="icon-btn" id="add">' + icon("plus") + "</button></div>" +
    '<div class="source-view-tabs" id="sourceViewTabs" role="tablist" aria-label="视频源类型">' +
      '<button class="source-view-tab" data-v="youmu" role="tab"><span class="svt-dot youmu"></span><span>优幕视频源</span><em class="svt-count" data-c="youmu"></em></button>' +
      '<button class="source-view-tab" data-v="tvbox" role="tab"><span class="svt-dot tvbox"></span><span>TVBOX 视频源</span><em class="svt-count" data-c="tvbox"></em></button>' +
      '<span class="source-view-ink" aria-hidden="true"></span>' +
    '</div>' +
    '<div id="searchrow" style="display:none;padding:0 14px 8px"><div class="searchbar">' + icon("search") +
    '<input id="q" placeholder="搜索视频源 / 影视仓…"></div></div>' +
    '<div class="source-pager" id="sourcePager">' +
      '<div class="source-track" id="sourceTrack">' +
        '<section class="source-pane" data-v="youmu"><div class="source-bulk" hidden></div><div class="rowlist" id="list"></div></section>' +
        '<section class="source-pane" data-v="tvbox"><div id="tvboxPanel"></div></section>' +
      '</div>' +
    '</div>';
  root.querySelector("#back").onclick = function () { Router.back(); };
  root.querySelector("#add").onclick = showAddSheet;
  root.classList.add("sources-page-v3");
  var fab = el('<button type="button" class="source-add-fab btn btn-primary" aria-label="添加视频源">' + icon("plus") + '<span>添加</span></button>');
  root.appendChild(fab);
  var scrollTimer = 0;
  function showFab() { if (!fab.isConnected) return; fab.classList.remove("is-scrolling"); fab.removeAttribute("aria-hidden"); fab.tabIndex = 0; }
  function hideFab() { if (!fab.isConnected) return; fab.classList.add("is-scrolling"); fab.setAttribute("aria-hidden", "true"); fab.tabIndex = -1; clearTimeout(scrollTimer); scrollTimer = setTimeout(showFab, 250); }
  if (root.__sourceFabScroll) root.removeEventListener("scroll", root.__sourceFabScroll);
  root.__sourceFabScroll = hideFab; root.addEventListener("scroll", hideFab, { passive: true });
  fab.onclick = showAddSheet;

  var manage = root.querySelector("#manage");
  var bulk = root.querySelector(".source-bulk");
  var list = root.querySelector("#list");
  var tvboxPanel = root.querySelector("#tvboxPanel");
  var pager = root.querySelector("#sourcePager");
  var track = root.querySelector("#sourceTrack");
  var tabs = root.querySelector("#sourceViewTabs");
  var tabBtns = Array.from(tabs.querySelectorAll(".source-view-tab"));
  var panes = Array.from(track.querySelectorAll(".source-pane"));
  var searchRow = root.querySelector("#searchrow");
  var qInput = root.querySelector("#q");

  var tabDrag = null, suppressClickUntil = 0;
  function setView(v, animate) {
    try { manage.classList.toggle("btn-primary", (v === "tvbox" ? !!state.tbSelecting : !!state.selecting)); } catch (_) {}
    state.view = v === "tvbox" ? "tvbox" : "youmu";
    Settings.set("sourceViewTab", state.view);
    root.dataset.sourceView = state.view;
    tabBtns.forEach(function (b) { var on = b.getAttribute("data-v") === state.view; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); });
    tabs.dataset.active = state.view;
    if (!animate) track.classList.add("no-slide");
    track.style.transform = "translateX(" + (state.view === "tvbox" ? "-100%" : "0%") + ")";
    panes.forEach(function (p) { var on = p.getAttribute("data-v") === state.view; p.classList.toggle("active", on); p.inert = !on; });
    manage.style.display = ""; manage.title = state.view === "tvbox" ? "管理 TVBOX 视频源" : "选择管理视频源"; manage.setAttribute("aria-label", manage.title);
    if (animate) requestAnimationFrame(function () { track.classList.remove("no-slide"); });
    if (state.view === "tvbox" && window.TvBox) TvBox.ensureLinks(false).then(function () { if (root.isConnected && state.view === "tvbox") drawTvBoxPanel(); }).catch(function () {});
    root.scrollTop = 0;
  }
  tabBtns.forEach(function (b) { b.onclick = function () { if (b.getAttribute("data-v") !== state.view) setView(b.getAttribute("data-v"), true); }; });
  pager.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    tabDrag = { x: e.clientX, y: e.clientY, dir: "", active: false, id: e.pointerId, dx: 0, t: Date.now() };
  });
  pager.addEventListener("pointermove", function (e) {
    if (!tabDrag || e.pointerId !== tabDrag.id) return;
    var dx = e.clientX - tabDrag.x, dy = e.clientY - tabDrag.y;
    if (!tabDrag.dir) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.25) { tabDrag.dir = "x"; tabDrag.active = true; try { pager.setPointerCapture(e.pointerId); } catch (_) {} track.classList.add("dragging"); }
      else { tabDrag.dir = "y"; return; }
    }
    if (!tabDrag.active) return;
    e.preventDefault();
    var w = pager.clientWidth || 1, base = state.view === "tvbox" ? -w : 0, off = base + dx;
    if ((state.view === "youmu" && dx > 0) || (state.view === "tvbox" && dx < 0)) off = base + dx * 0.23;
    track.style.transform = "translateX(" + off + "px)";
    tabDrag.dx = dx;
  }, { passive: false });
  function endTabDrag(e) {
    if (!tabDrag) return;
    var d = tabDrag; tabDrag = null;
    if (!d.active) return;
    track.classList.remove("dragging");
    suppressClickUntil = Date.now() + 320;
    var dx = d.dx, w = pager.clientWidth || 1, vel = Math.abs(dx) / Math.max(1, Date.now() - d.t);
    var next = state.view;
    if (state.view === "youmu" && (dx < -w * 0.18 || (dx < -46 && vel > 0.35))) next = "tvbox";
    else if (state.view === "tvbox" && (dx > w * 0.18 || (dx > 46 && vel > 0.35))) next = "youmu";
    setView(next, true);
  }
  pager.addEventListener("pointerup", endTabDrag);
  pager.addEventListener("pointercancel", endTabDrag);
  pager.addEventListener("click", function (e) { if (Date.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); } }, true);

  function showFabAdd() { fab.onclick = showAddSheet; }
  root.querySelector("#add").onclick = function () { showAddSheet(); };

  function deleteSources(ids) { if (!ids.length) return; confirmDlg({ title: "删除视频源", body: "确定卸载 " + ids.length + " 个视频源？" }).then(async function (ok) { if (!ok) return; var failed = 0; for (var id of ids) { try { await call("modules.uninstall", { id: id }); } catch (e) { failed++; } } state.selecting = false; state.chosen.clear(); HomeCache.cats = null; HomeCache.data = {}; invalidateSourceHome(); load(); toast(failed ? failed + " 个删除失败" : "删除完成"); }); }
  function selectedExportIds(ids) { var installed = new Set(state.items.map(function (m) { return m.id; })); var chosen = Array.from(new Set(ids)).filter(function (id) { return installed.has(id); }); if (!chosen.length) toast("请先选择视频源"); return chosen; }
  function exportSources(ids) { ids = selectedExportIds(ids); if (!ids.length) return; call("device.exportModules", { ids: ids }).catch(function (e) { toast(e.message); }); }
  function sourceLan(receive, ids) { if (!receive) { ids = selectedExportIds(ids); if (!ids.length) return; } openLanTransfer({ kind: "modules", receive: receive, ids: ids, onDone: function () { invalidateSourceHome(); if (root.isConnected) load(); } }); }
  function withSrcTimeout(p, ms) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(Error("检测超时")); }, ms); })]); }
  function cleanHomeHasItems(r) {
    var it = (r && (r.items || r.list)) || (Array.isArray(r) ? r : null) || [];
    return Array.isArray(it) && it.some(function (x) { return x && (x.title || x.name || x.vod_name); });
  }
  function cleanHomeCount(r) {
    var it = (r && (r.items || r.list)) || (Array.isArray(r) ? r : null) || [];
    return Array.isArray(it) ? it.length : 0;
  }
  // 优慕源：用优慕 API-1 首页/分类列表接口检测，带重试与多分类回退，避免弱网误判。
  async function probeYoumuHome(sourceId, cancelledFn) {
    for (var attempt = 0; attempt < 2; attempt++) {
      if (cancelledFn && cancelledFn()) return { ok: false, cancelled: true };
      try {
        var r = await withSrcTimeout(call("source.catalog", { source: sourceId, page: 1, category: "", filters: {} }), 15000);
        if (cleanHomeHasItems(r)) return { ok: true, count: cleanHomeCount(r), detail: "首页返回 " + cleanHomeCount(r) + " 条内容" };
      } catch (e) { if (attempt === 0) await new Promise(function (res) { setTimeout(res, 600); }); }
    }
    try {
      var cats = await withSrcTimeout(call("source.categories", { source: sourceId, force: false }), 10000);
      cats = Array.isArray(cats) ? cats : (cats && (cats.items || cats.list)) || [];
      var ids = [];
      for (var i = 0; i < cats.length && ids.length < 6; i++) {
        var c = cats[i], id = c && (c.id != null ? c.id : c.categoryId);
        if (id != null && String(id) !== "" && ids.indexOf(String(id)) < 0) ids.push(String(id));
      }
      for (var k = 0; k < ids.length; k++) {
        if (cancelledFn && cancelledFn()) return { ok: false, cancelled: true };
        try {
          var r2 = await withSrcTimeout(call("source.catalog", { source: sourceId, page: 1, category: ids[k], filters: {} }), 13000);
          if (cleanHomeHasItems(r2)) return { ok: true, count: cleanHomeCount(r2), detail: "分类「" + ids[k] + "」返回 " + cleanHomeCount(r2) + " 条内容" };
        } catch (_) {}
      }
      return { ok: false, count: 0, reason: "首页与分类列表均未返回视频数据" };
    } catch (e2) {
      return { ok: false, count: 0, reason: "首页接口异常：" + String((e2 && e2.message) || e2 || "请求失败").slice(0, 40) };
    }
  }
  // 单站点 TVBOX 源：直接用 TVBOX 原生首页列表方式检测。
  async function probeTvboxSingleSite(sourceId, cancelledFn) {
    var lastErr = "";
    for (var i = 0; i < 2; i++) {
      if (cancelledFn && cancelledFn()) return { ok: false, cancelled: true };
      try {
        var r = await withSrcTimeout(call("source.catalog", { source: sourceId, page: 1, category: "", filters: {} }), 16000);
        if (cleanHomeHasItems(r)) return { ok: true, count: cleanHomeCount(r), detail: "首页返回 " + cleanHomeCount(r) + " 条内容" };
      } catch (e) { lastErr = String((e && e.message) || e || ""); }
      try {
        var cats = await withSrcTimeout(call("source.categories", { source: sourceId }), 10000);
        cats = Array.isArray(cats) ? cats : (cats && (cats.items || cats.list)) || [];
        for (var k = 0; k < cats.length && k < 4; k++) {
          var cid = cats[k] && cats[k].id != null ? String(cats[k].id) : "";
          if (!cid) continue;
          try {
            var r2 = await withSrcTimeout(call("source.catalog", { source: sourceId, page: 1, category: cid, filters: {} }), 12000);
            if (cleanHomeHasItems(r2)) return { ok: true, count: cleanHomeCount(r2), detail: "分类列表返回 " + cleanHomeCount(r2) + " 条内容" };
          } catch (_) {}
        }
      } catch (_) {}
    }
    return { ok: false, count: 0, reason: lastErr ? ("TVBOX 首页接口异常：" + lastErr.slice(0, 36)) : "TVBOX 首页与分类列表均无数据" };
  }
  // TVBOX 链接源：展开真实子源，用 TVBOX 子源首页（homeVod）逐个并发检测；找到可用子源即判链接可用，绝不误杀整个仓库。
  async function probeTvboxLinkHome(t, cancelledFn) {
    var lid = t.link.id, sites = [];
    try { sites = TvBox.linkSitesSync(lid) || []; } catch (_) {}
    if (!sites.length) {
      try { await withSrcTimeout(TvBox.inspectLink(lid, false), 20000); } catch (_) {}
      try { sites = TvBox.linkSitesSync(lid) || []; } catch (_) {}
    }
    var ids = [], seen = {};
    sites.forEach(function (st) {
      if (!st) return;
      var sid = null;
      try { if (st.idx != null && TvBox.sourceId) sid = TvBox.sourceId(lid, st.idx); } catch (_) {}
      if (!sid && typeof st.source === "string" && st.source.indexOf("tvbox:") === 0 && !TvBox.isLinkSource(st.source)) sid = st.source;
      if (!sid) return;
      sid = String(sid);
      if (!seen[sid]) { seen[sid] = 1; ids.push(sid); }
    });
    if (!ids.length) {
      var r0 = await probeTvboxSingleSite(TvBox.linkModuleId(lid), cancelledFn);
      return { ok: r0.ok, count: r0.count || 0, reason: r0.reason, detail: r0.detail || "链接聚合首页检测" };
    }
    // 抽样顺序：先均匀交错抽取最多 30 个子源（兼顾首尾与中间站点），不足时早停判定。
    var maxFirst = Math.min(ids.length, 30), order = [], picked = {}, stride = ids.length / Math.max(1, Math.min(ids.length, 12));
    for (var i = 0; i < ids.length && order.length < Math.min(ids.length, 12); i++) {
      var idx = Math.floor(i * stride); if (idx < ids.length && !picked[idx]) { picked[idx] = 1; order.push(ids[idx]); }
    }
    for (var j = 0; j < ids.length && order.length < maxFirst; j++) if (!picked[j]) { picked[j] = 1; order.push(ids[j]); }
    var tested = 0, alive = 0, next = 0, done = false, lastReason = "";
    var batch = order.slice(), extra = [];
    for (var m = maxFirst; m < ids.length && extra.length < 30; m++) if (!picked[m]) { picked[m] = 1; extra.push(ids[m]); }
    async function worker(list) {
      while (next < list.length) {
        if (cancelledFn && cancelledFn()) return;
        if (done) return;
        var sid = list[next++];
        var okOne = false;
        try {
          var r = await withSrcTimeout(call("source.catalog", { source: sid, page: 1, category: "", filters: {} }), 12000);
          if (cleanHomeHasItems(r)) okOne = true;
        } catch (e) { lastReason = String((e && e.message) || ""); }
        if (cancelledFn && cancelledFn()) return;
        tested++;
        if (okOne) {
          alive++;
          if (alive >= 3 && batch === list) { done = true; return; }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(5, batch.length) }, function () { return worker(batch); }));
    // 若第一批 0 存活但仓库子源较多，再追加一批复核，排除瞬时网络抖动。
    if (alive === 0 && !done && extra.length && !(cancelledFn && cancelledFn())) {
      next = 0; batch = extra; done = false;
      await Promise.all(Array.from({ length: Math.min(5, extra.length) }, function () { return worker(extra); }));
    }
    if (cancelledFn && cancelledFn()) return { ok: false, cancelled: true };
    if (alive > 0) return { ok: true, count: alive, aliveSites: alive, testedSites: tested, totalSites: ids.length, detail: "子源检测 " + tested + " 个 · 首页可用 " + alive + " 个" };
    return { ok: false, count: 0, aliveSites: 0, testedSites: tested, totalSites: ids.length, reason: "已测 " + tested + " 个子源首页均未返回数据" + (lastReason ? "（" + lastReason.slice(0, 20) + "）" : "") };
  }
  function cleanDeadSources() {
    var viewIsTv = state.view === "tvbox";
    var labelScope = viewIsTv ? "TVBOX 视频源" : "优慕视频源";
    var targets = [];
    if (viewIsTv) {
      var linkLids = {};
      (TvBox.allLinks() || []).forEach(function (l) { linkLids[l.id] = 1; targets.push({ key: "tvlink:" + l.id, name: TvBox.linkDisplayName(l.id) || l.name || l.id, kind: "tvbox", link: l }); });
      state.items.filter(function (m) { return !m.implicit && !m.isGroup && m.kind !== "tvbox-link" && sourceKind(m) === "tvbox"; }).forEach(function (m) {
        var lkid = ""; try { if (window.TvBox && TvBox.linkIdOfModule) lkid = TvBox.linkIdOfModule(m.id) || ""; } catch (_) {}
        if (lkid && linkLids[lkid]) return;
        targets.push({ key: "tvsrc:" + m.id, name: m.displayName || m.name || m.id, sourceId: m.id, kind: "tvbox-site", moduleId: m.id });
      });
    } else {
      state.items.filter(function (m) { return sourceKind(m) === "youmu" && !m.implicit; }).forEach(function (m) {
        targets.push({ key: m.id, name: m.displayName || m.name || m.id, sourceId: m.id, kind: "youmu" });
      });
    }
    if (!targets.length) { toast("当前「" + labelScope + "」下没有可检测的视频源"); return; }

    var style = '<style>' +
      '.cd2{padding:2px 2px 0;color:var(--text,#e8edf7);display:flex;flex-direction:column;gap:14px;min-width:0}' +
      '.cd2-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}' +
      '.cd2-stat{padding:13px 14px;border-radius:14px;background:linear-gradient(145deg,rgba(255,255,255,.055),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.08);text-align:center}' +
      '.cd2-stat b{display:block;font-size:24px;line-height:1.2;font-weight:700}.cd2-stat span{display:block;font-size:12px;opacity:.68;margin-top:5px}' +
      '.cd2-stat.ok b{color:#34d399}.cd2-stat.bad b{color:#f87171}.cd2-stat.sel b{color:#fbbf24}' +
      '.cd2-step{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px}' +
      '.cd2-pill{padding:5px 11px;border-radius:999px;background:rgba(127,127,127,.08);border:1px solid rgba(127,127,127,.22);opacity:.75}' +
      '.cd2-pill.on{opacity:1;background:#dbeafe;border-color:#93c5fd;color:#1e40af;font-weight:600}' +
      '.cd2-pill.done{opacity:1;background:#dcfce7;color:#15803d;border-color:#86efac}' +
      '.cd2-bar{height:9px;border-radius:999px;background:rgba(127,127,127,.15);overflow:hidden}' +
      '.cd2-bar>i{display:block;height:100%;width:0;border-radius:999px;background:linear-gradient(90deg,#3b82f6,#60a5fa,#34d399);transition:width .25s ease}' +
      '.cd2-status{font-size:13px;opacity:.85;min-height:19px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}' +
      '.cd2-banner{padding:13px 15px;border-radius:12px;font-size:13px;line-height:1.55;border:1px solid #fcd34d;background:#fef3c7;color:#92400e}' +
      '.cd2-banner.ok{border-color:#86efac;background:#dcfce7;color:#15803d}' +
      '.cd2-banner.done{border-color:#93c5fd;background:#dbeafe;color:#1e40af}' +
      '.cd2-toolbar{display:flex;justify-content:space-between;align-items:center;font-size:12px;opacity:.8}' +
      '.cd2-list{max-height:min(46vh,430px);overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:3px;border-radius:10px}' +
      '.cd2-row{display:flex;align-items:center;gap:11px;padding:10px 13px;border-radius:11px;background:rgba(127,127,127,.06);border:1px solid rgba(127,127,127,.15);min-width:0}' +
      '.cd2-row.bad{background:rgba(248,113,113,.07);border-color:rgba(248,113,113,.2)}' +
      '.cd2-row.deleted{opacity:.6}.cd2-row.cur{border-color:rgba(96,165,250,.45);background:rgba(59,130,246,.08)}' +
      '.cd2-cb{width:19px;height:19px;border-radius:6px;border:1.5px solid rgba(127,127,127,.45);display:flex;align-items:center;justify-content:center;flex:0 0 auto;cursor:pointer;background:transparent;padding:0;color:#fff}' +
      '.cd2-cb.on{background:#ef4444;border-color:#ef4444}' +
      '.cd2-main{flex:1;min-width:0}.cd2-name{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.cd2-sub{font-size:11.5px;opacity:.65;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.cd2-badge{font-size:10.5px;padding:2px 7px;border-radius:6px;background:rgba(127,127,127,.14);flex:0 0 auto}' +
      '.cd2-st{font-size:12px;flex:0 0 auto;max-width:46%;text-align:right;line-height:1.35}' +
      '.cd2-row.is-ok .cd2-st{color:#34d399}.cd2-row.is-bad .cd2-st{color:#f87171}.cd2-row.deleting .cd2-st{color:#fbbf24}' +
      '.cd2-foot{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;padding-top:12px;border-top:1px solid rgba(255,255,255,.07)}' +
      '.cd2-btn{padding:10px 17px;border-radius:11px;border:1px solid rgba(127,127,127,.28);background:rgba(127,127,127,.09);color:var(--text,#111);font-size:13px;font-weight:600;cursor:pointer;transition:all .16s}' +
      '.cd2-btn:hover{background:rgba(127,127,127,.18)}.cd2-btn.primary{background:linear-gradient(135deg,#2563eb,#3b82f6);border-color:transparent;color:#fff}' +
      '.cd2-btn.danger{background:linear-gradient(135deg,#dc2626,#ef4444);border-color:transparent;color:#fff}' +
      '.cd2-btn:disabled{opacity:.4;cursor:not-allowed}' +
      '.cd2-mask{position:absolute;inset:0;border-radius:inherit;background:rgba(15,23,42,.48);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;z-index:60;padding:24px}' +
      '.cd2-dlg{width:min(420px,94%);background:var(--surface,#ffffff);color:var(--text,#0f172a);border:1px solid rgba(127,127,127,.28);border-radius:18px;padding:22px;box-shadow:0 24px 64px rgba(0,0,0,.38)}' +
      '.cd2-dlg h4{margin:0 0 10px;font-size:16px;color:var(--text,#0f172a)}.cd2-dlg p{margin:0 0 20px;font-size:13px;line-height:1.6;color:var(--text,#0f172a);opacity:.86}.cd2-dlg .cd2-foot .cd2-btn{color:var(--text,#111)}.cd2-dlg .cd2-foot .cd2-btn.danger,.cd2-dlg .cd2-foot .cd2-btn.primary{color:#fff}' +
      '.cd2-dlg .cd2-foot{border:none;padding:0}' +
      '</style>';
    var body = el('<div class="cd2" style="position:relative">' + style +
      '<div class="cd2-step"><span class="cd2-pill on" data-p="1">① 首页数据检测</span><span class="cd2-pill" data-p="2">② 核对失效清单</span><span class="cd2-pill" data-p="3">③ 确认后删除</span></div>' +
      '<div class="cd2-stats"><div class="cd2-stat"><b data-s="total">' + targets.length + '</b><span>待检测总数</span></div><div class="cd2-stat ok"><b data-s="ok">0</b><span>主页正常</span></div><div class="cd2-stat bad"><b data-s="bad">0</b><span>不可用</span></div><div class="cd2-stat sel"><b data-s="del">0</b><span>已清除</span></div></div>' +
      '<div class="cd2-bar"><i></i></div><div class="cd2-status"><span data-r="msg">准备检测…</span><span data-r="num"></span></div>' +
      '<div data-r="bannerHost"></div><div data-r="toolbar"></div><div class="cd2-list" role="status"></div>' +
      '<div class="cd2-foot"></div></div>');
    var closed = false, cancelled = false, phase = "checking", results = [], chosen = {};
    var sh = sheet({ title: "一键清除失效视频源 · " + labelScope, body: body, center: true, onClose: function () { closed = true; cancelled = true; } });
    var sheetWrap = body.closest(".sheet, .ymv3-panel, [class*=sheet]") || body.parentElement || body;
    var listEl = body.querySelector(".cd2-list"), msgEl = body.querySelector('[data-r="msg"]'), numEl = body.querySelector('[data-r="num"]'), barEl = body.querySelector(".cd2-bar > i"), footEl = body.querySelector(".cd2-foot"), bannerHost = body.querySelector('[data-r="bannerHost"]'), toolbarEl = body.querySelector('[data-r="toolbar"]');
    function isStopped() { return closed || cancelled; }
    function setPhasePills(n) {
      body.querySelectorAll(".cd2-pill").forEach(function (p) {
        var k = Number(p.getAttribute("data-p"));
        p.classList.toggle("on", k === n);
        p.classList.toggle("done", k < n);
      });
    }
    function setBar(pct) { barEl.style.width = Math.max(0, Math.min(100, Math.round(pct))) + "%"; }

    // 先渲染待检测行
    targets.forEach(function (t, i) {
      var row = el('<div class="cd2-row" data-i="' + i + '"><span class="cd2-badge">' + (t.kind === "youmu" ? "优慕" : "TVBOX") + '</span><div class="cd2-main"><div class="cd2-name"></div><div class="cd2-sub">待检测首页数据</div></div><div class="cd2-st">等待中</div></div>');
      row.querySelector(".cd2-name").textContent = t.name;
      listEl.appendChild(row);
    });

    async function probeOne(t) {
      if (t.kind === "tvbox") return probeTvboxLinkHome(t, isStopped);
      if (t.kind === "tvbox-site") return probeTvboxSingleSite(t.sourceId, isStopped);
      return probeYoumuHome(t.sourceId, isStopped);
    }

    async function deleteOne(t) {
      if (t.kind === "tvbox" && t.link) {
        try { TvBox.disableLink(t.link.id); } catch (_) {}
        TvBox.removeCustomLink(t.link.id);
        try { await call("modules.uninstall", { id: TvBox.linkModuleId(t.link.id) }); } catch (_) {}
      } else {
        await call("modules.uninstall", { id: t.moduleId || t.sourceId });
      }
    }

    function confirmDeleteDialog(count, onOk) {
      var host = sheetWrap;
      if (host && getComputedStyle(host).position === "static") host.style.position = "relative";
      var mask = el('<div class="cd2-mask"><div class="cd2-dlg"><h4>确认删除失效视频源？</h4><p>已检测完全部 ' + targets.length + ' 个视频源。您即将删除勾选的 <b style="color:#f87171">' + count + '</b> 个失效源，未勾选的源将全部保留。确认后才开始执行删除。</p><div class="cd2-foot"><button type="button" class="cd2-btn" data-a="no">再想想</button><button type="button" class="cd2-btn danger" data-a="yes">确认删除 (' + count + ')</button></div></div></div>');
      host.appendChild(mask);
      mask.querySelector('[data-a="no"]').onclick = function () { mask.remove(); };
      mask.querySelector('[data-a="yes"]').onclick = function () { mask.remove(); onOk(); };
    }

    function renderConfirmStage(badList, okCnt) {
      phase = "confirm"; setPhasePills(2); setBar(100);
      badList.forEach(function (t) { chosen[t.key] = true; });
      body.querySelector('[data-s="bad"]').textContent = badList.length;
      msgEl.textContent = "全部检测已完成 · 未自动删除任何视频源";
      numEl.textContent = "正常 " + okCnt + " / 共 " + targets.length;
      bannerHost.innerHTML = '<div class="cd2-banner">检测已全部完成：以下 <b>' + badList.length + '</b> 个视频源未能获取到首页列表数据。请核对勾选要删除的项，<b>点击「确认删除」后才会真正清除</b>。</div>';
      toolbarEl.innerHTML = '<div class="cd2-toolbar"><span>失效源清单（点击行可勾选/取消）</span><button type="button" class="cd2-btn" data-a="toggleAll" style="padding:5px 11px;font-size:12px">全选 / 全不选</button></div>';
      listEl.innerHTML = "";
      badList.forEach(function (t) {
        var r = el('<div class="cd2-row bad" data-k="' + esc(t.key) + '"><button type="button" class="cd2-cb on" aria-label="勾选">✓</button><span class="cd2-badge">' + (t.kind === "youmu" ? "优慕" : "TVBOX") + '</span><div class="cd2-main"><div class="cd2-name"></div><div class="cd2-sub"></div></div><div class="cd2-st">失效待确认</div></div>');
        r.querySelector(".cd2-name").textContent = t.name;
        r.querySelector(".cd2-sub").textContent = (t.result && (t.result.reason || t.result.detail)) || "首页未返回数据";
        r.style.cursor = "pointer";
        function toggleRow() {
          if (phase !== "confirm") return;
          chosen[t.key] = !chosen[t.key];
          r.querySelector(".cd2-cb").classList.toggle("on", !!chosen[t.key]);
          r.querySelector(".cd2-cb").textContent = chosen[t.key] ? "✓" : "";
          var n = badList.filter(function (x) { return chosen[x.key]; }).length;
          updDelBtn(n);
        }
        r.onclick = toggleRow;
        listEl.appendChild(r);
      });
      var delBtn = el('<button type="button" class="cd2-btn danger"></button>');
      var retryBtn = el('<button type="button" class="cd2-btn">重新检测</button>');
      var keepBtn = el('<button type="button" class="cd2-btn">全部保留并关闭</button>');
      function selectedCount() { return badList.filter(function (x) { return chosen[x.key]; }).length; }
      function updDelBtn(n) { delBtn.textContent = "确认删除所选 (" + n + ")"; delBtn.disabled = n === 0; }
      updDelBtn(selectedCount());
      toolbarEl.querySelector('[data-a="toggleAll"]').onclick = function () {
        var n = selectedCount(), allOn = n === badList.length;
        badList.forEach(function (x) { chosen[x.key] = !allOn; });
        listEl.querySelectorAll(".cd2-row").forEach(function (r) { var cb = r.querySelector(".cd2-cb"); cb.classList.toggle("on", !allOn); cb.textContent = !allOn ? "✓" : ""; });
        updDelBtn(selectedCount());
      };
      retryBtn.onclick = function () { if (phase === "confirm") startChecking(); };
      keepBtn.onclick = function () { cancelled = true; sh.close(); };
      delBtn.onclick = function () {
        if (phase !== "confirm") return;
        var pick = badList.filter(function (x) { return chosen[x.key]; });
        if (!pick.length) return;
        confirmDeleteDialog(pick.length, function () { runDeletion(pick, badList, okCnt); });
      };
      footEl.replaceChildren(keepBtn, retryBtn, delBtn);
    }

    async function runDeletion(pick, badList, okCnt) {
      phase = "deleting"; setPhasePills(3);
      toolbarEl.innerHTML = ""; bannerHost.innerHTML = "";
      msgEl.textContent = "正在删除您确认的失效源…"; footEl.innerHTML = "";
      listEl.innerHTML = "";
      pick.forEach(function (t, i) {
        var r = el('<div class="cd2-row bad" data-i="' + i + '"><div class="cd2-main"><div class="cd2-name"></div><div class="cd2-sub"></div></div><div class="cd2-st">排队中</div></div>');
        r.querySelector(".cd2-name").textContent = t.name;
        r.querySelector(".cd2-sub").textContent = (t.result && t.result.reason) || "首页检测无数据";
        r.querySelector(".cd2-st").textContent = "待删除";
        listEl.appendChild(r);
      });
      var delCnt = 0, failCnt = 0, next = 0;
      body.querySelector('[data-s="del"]').textContent = "0";
      async function worker() {
        while (next < pick.length && !closed) {
          var i = next++, t = pick[i], row = listEl.children[i];
          row.classList.add("deleting"); row.querySelector(".cd2-st").textContent = "正在清除…";
          try { await deleteOne(t); delCnt++; row.classList.remove("bad", "deleting"); row.classList.add("deleted"); row.querySelector(".cd2-st").textContent = "✓ 已清除"; row.querySelector(".cd2-st").style.color = "#34d399"; }
          catch (e) { failCnt++; row.classList.remove("deleting"); row.querySelector(".cd2-st").textContent = "清除失败"; }
          body.querySelector('[data-s="del"]').textContent = delCnt;
          setBar((delCnt + failCnt) / pick.length * 100);
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, pick.length) }, worker));
      HomeCache.cats = null; HomeCache.data = {}; invalidateSourceHome();
      try { load(); if (root.isConnected) setView(state.view, false); } catch (_) {}
      var summary = "清理完成：共检测 " + targets.length + " 个，删除失效源 " + delCnt + " 个，保留正常源 " + okCnt + " 个" + (failCnt ? "，" + failCnt + " 个删除失败" : "") + "。";
      bannerHost.innerHTML = '<div class="cd2-banner done">' + esc(summary) + '</div>';
      msgEl.textContent = "操作已完成"; numEl.textContent = ""; setBar(100);
      var doneBtn = el('<button type="button" class="cd2-btn primary">完成</button>');
      doneBtn.onclick = function () { sh.close(); };
      footEl.replaceChildren(doneBtn);
    }

    async function startChecking() {
      phase = "checking"; cancelled = false; setPhasePills(1); setBar(0);
      results = []; chosen = {};
      body.querySelector('[data-s="ok"]').textContent = "0"; body.querySelector('[data-s="bad"]').textContent = "0"; body.querySelector('[data-s="del"]').textContent = "0";
      bannerHost.innerHTML = ""; toolbarEl.innerHTML = "";
      msgEl.textContent = "正在自动获取各源首页列表数据（TVBOX 用子源首页检测，优慕源用优慕首页检测）…"; numEl.textContent = "0 / " + targets.length;
      listEl.innerHTML = "";
      var rowMap = {};
      targets.forEach(function (t, i) {
        var row = el('<div class="cd2-row" data-i="' + i + '"><span class="cd2-badge">' + (t.kind === "youmu" ? "优慕" : "TVBOX") + '</span><div class="cd2-main"><div class="cd2-name"></div><div class="cd2-sub">等待获取首页列表…</div></div><div class="cd2-st">等待中</div></div>');
        row.querySelector(".cd2-name").textContent = t.name;
        listEl.appendChild(row); rowMap[t.key] = row;
      });
      footEl.innerHTML = "";
      var cancelBtn = el('<button type="button" class="cd2-btn">取消检测（保留全部源）</button>');
      cancelBtn.onclick = function () { cancelled = true; sh.close(); };
      footEl.appendChild(cancelBtn);

      var next = 0, done = 0, okCnt = 0, badList = [];
      async function checker() {
        while (!isStopped() && next < targets.length) {
          var t = targets[next++], row = rowMap[t.key];
          row.classList.add("cur"); row.querySelector(".cd2-st").textContent = "检测中…";
          row.querySelector(".cd2-sub").textContent = t.kind === "youmu" ? "正在请求优慕首页数据…" : "正在请求 TVBOX 子源首页数据…";
          msgEl.textContent = "正在检测：" + t.name;
          var res = await probeOne(t);
          if (isStopped() || closed) return;
          row.classList.remove("cur");
          t.result = res;
          if (!res || !res.ok) { badList.push(t); body.querySelector('[data-s="bad"]').textContent = badList.length; }
          else { okCnt++; body.querySelector('[data-s="ok"]').textContent = okCnt; }
          row.classList.add(res && res.ok ? "is-ok" : "is-bad");
          row.querySelector(".cd2-st").textContent = res && res.ok ? ("✓ 正常" + (res.count ? " (" + res.count + ")" : "")) : "不可用";
          row.querySelector(".cd2-sub").textContent = res && res.ok ? (res.detail || "首页数据正常") : ((res && res.reason) || "首页无数据");
          done++;
          numEl.textContent = "已检测 " + done + " / " + targets.length + " · 正常 " + okCnt + " · 不可用 " + badList.length;
          setBar(done / targets.length * 100);
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, targets.length) }, checker));
      if (isStopped() || closed) return;
      msgEl.textContent = "全部检测已完成";
      if (!badList.length) {
        setPhasePills(3); setBar(100);
        bannerHost.innerHTML = '<div class="cd2-banner ok">检测结果：全部 <b>' + targets.length + '</b> 个视频源均能正常获取首页列表数据，没有失效源，无需删除。</div>';
        numEl.textContent = "正常 " + okCnt + " / " + targets.length;
        footEl.innerHTML = "";
        var okDone = el('<button type="button" class="cd2-btn primary">完成</button>');
        okDone.onclick = function () { sh.close(); };
        footEl.appendChild(okDone);
        return;
      }
      renderConfirmStage(badList, okCnt);
    }
    startChecking();
  }

  function showProbe() {
    var body = el('<div class="source-probe"><div class="probe-intro"><strong>视频源健康检测</strong><p>检测分类与首页目录接口、站点响应延迟和下载样本速度；不代表每一条播放线路均有效。</p></div><div class="probe-progress" role="status"></div><div class="probe-results"></div><button class="btn btn-primary btn-block probe-run">重新测速</button></div>');
    var closed = false, runId = 0; sheet({ title: "一键测速", body: body, center: true, onClose: function () { closed = true; runId++; } });
    var status = body.querySelector(".probe-progress"), results = body.querySelector(".probe-results"), btn = body.querySelector(".probe-run");
    async function run() {
      var rev = ++runId, items = state.items.slice(), next = 0, done = 0; results.replaceChildren(); btn.disabled = true; status.textContent = "0 / " + items.length + " 已检测";
      var rows = items.map(function (m) { var row = el('<article class="probe-row"><strong></strong><span class="probe-state">等待检测</span><div class="probe-metrics"></div></article>'); row.querySelector("strong").textContent = m.displayName || m.name || m.id; results.appendChild(row); return row; });
      async function worker() {
        while (!closed && rev === runId && next < items.length) {
          var i = next++, m = items[i], row = rows[i], badge = row.querySelector(".probe-state"), metrics = row.querySelector(".probe-metrics");
          badge.textContent = "检测中…";
          try {
            var r = await call("modules.probe", { id: m.id }); if (closed || rev !== runId) return;
            badge.textContent = r.catalogOk ? (r.reachable ? "接口正常" : "接口可用 · 站点未确认") : "接口未通过"; badge.dataset.state = r.catalogOk ? "ok" : "warn";
            var speed = typeof r.bytesPerSecond === "number" ? (r.bytesPerSecond / 1024).toFixed(1) + " KiB/s" : "未测得";
            metrics.textContent = "延迟 " + (r.latencyMs == null ? "—" : r.latencyMs + " ms") + " · 速度 " + speed + " · HTTP " + (r.http || "—") + " · 目录 " + (r.catalogMs == null ? "—" : r.catalogMs + " ms / " + (r.catalogCount || 0) + " 条") + (r.bytes != null ? " · 样本 " + (r.bytes / 1024).toFixed(1) + " KiB" : "") + (r.catalogError || r.networkError ? "\n" + (r.catalogError || r.networkError) : "");
          } catch (e) { if (closed || rev !== runId) return; badge.textContent = "检测失败"; badge.dataset.state = "warn"; metrics.textContent = e.message; }
          status.textContent = (++done) + " / " + items.length + " 已检测";
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker));
      if (!closed && rev === runId) { btn.disabled = false; status.textContent = items.length ? "检测完成 · " + done + " 个视频源" : "暂无已安装视频源"; }
    }
    btn.onclick = run; run();
  }
  var sourceActions = root.querySelector("#add"), exportMenu = el('<button class="icon-btn" title="导入 / 导出" aria-label="导入 / 导出">' + icon("download") + '</button>');
  function showExportMenu(anchor) { var b = el('<div class="scope-menu-list"></div>'); var sh = sheet({ title: "视频源导入 / 导出", body: b, menuAnchor: anchor }); [["导出全部 ZIP", function () { exportSources(state.items.map(function (m) { return m.id; })); }], ["多选导出 ZIP", function () { state.selecting = true; state.chosen.clear(); setView("youmu", false); render(); }], ["局域网导出全部", function () { sourceLan(false, state.items.map(function (m) { return m.id; })); }], ["局域网导入", function () { sourceLan(true, []); }]].forEach(function (o) { var btn = el('<button class="app-menu-option"><span>' + o[0] + '</span>' + icon("chevRight") + '</button>'); btn.onclick = function () { sh.close(); o[1](); }; b.appendChild(btn); }); }
  if (isDesktop()) { sourceActions.before(exportMenu); exportMenu.onclick = function () { showExportMenu(exportMenu); }; var actions = el('<button class="icon-btn" aria-label="视频源设置" title="视频源设置">' + icon("settings") + '</button>'); sourceActions.before(actions); actions.onclick = function () { var b = el('<div class="scope-menu-list"></div>'), sh = sheet({ title: "视频源设置", body: b, menuAnchor: actions }); [["一键测速", showProbe], ["一键清除失效视频源", cleanDeadSources], ["导入 / 导出", function () { showExportMenu(actions); }], ["添加视频源", showAddSheet]].forEach(function (o) { var bt = el('<button class="app-menu-option"><span>' + o[0] + '</span>' + icon("chevRight") + '</button>'); bt.onclick = function () { sh.close(); o[1](); }; b.appendChild(bt); }); }; }
  else { sourceActions.title = "视频源设置"; sourceActions.setAttribute("aria-label", "视频源设置"); sourceActions.innerHTML = icon("settings"); sourceActions.onclick = function () { var b = el('<div class="scope-menu-list"></div>'); var sh = sheet({ title: "视频源操作", body: b, menuAnchor: sourceActions }); [["一键测速", showProbe], ["一键清除失效视频源", cleanDeadSources], ["导入 / 导出", function () { showExportMenu(sourceActions); }], ["添加视频源", showAddSheet]].forEach(function (o) { var btn = el('<button class="app-menu-option"><span>' + o[0] + '</span>' + icon("chevRight") + '</button>'); btn.onclick = function () { sh.close(); o[1](); }; b.appendChild(btn); }); }; }
  function bulkDraw() {
    bulk.hidden = !state.selecting; bulk.replaceChildren(); if (!state.selecting) return;
    var youmuIds = state.items.filter(function (m) { return sourceKind(m) === "youmu"; }).map(function (m) { return m.id; });
    var allSel = youmuIds.length > 0 && state.chosen.size >= youmuIds.length && youmuIds.every(function (id) { return state.chosen.has(id); });
    var wrap = el('<div class="src-bulk-v6">' +
      '<button type="button" class="src-bulk-sel-btn' + (allSel ? " active" : "") + '" data-b="all">' + icon(allSel ? "check" : "list") + '<span>' + (allSel ? "取消全选" : "全选") + '</span></button>' +
      '<span class="src-bulk-count">已选 <b>' + state.chosen.size + '</b> 项</span>' +
      '<div class="src-bulk-actions">' +
        '<button type="button" class="btn btn-sm src-b-act-exp" data-b="exp">' + icon("download") + '导出</button>' +
        '<button type="button" class="btn btn-sm danger-ghost src-b-act-del" data-b="del">' + icon("trash") + '删除所选</button>' +
        '<button type="button" class="btn btn-sm danger-ghost src-b-act-delall" data-b="delAll">' + icon("trash") + '删除全部</button>' +
        '<button type="button" class="btn btn-sm btn-primary src-b-act-done" data-b="done">完成</button>' +
      '</div></div>');
    wrap.querySelector('[data-b="all"]').onclick = function () {
      if (allSel) state.chosen.clear(); else { state.chosen.clear(); youmuIds.forEach(function (id) { state.chosen.add(id); }); }
      render();
    };
    wrap.querySelector('[data-b="exp"]').onclick = function () { if (!state.chosen.size) return toast("请先勾选视频源"); exportSources(Array.from(state.chosen)); };
    wrap.querySelector('[data-b="del"]').onclick = function () { if (!state.chosen.size) return toast("请先勾选视频源"); deleteSources(Array.from(state.chosen)); };
    wrap.querySelector('[data-b="delAll"]').onclick = function () { if (!youmuIds.length) return toast("没有可删除的优幕源"); deleteSources(youmuIds); };
    wrap.querySelector('[data-b="done"]').onclick = function () { state.selecting = false; state.chosen.clear(); render(); };
    bulk.appendChild(wrap);
  }
  manage.onclick = function () {
    if (state.view === "tvbox" || (!root.querySelector('#sourceViewTabs [data-v="youmu"].active') && root.querySelector('#sourceViewTabs [data-v="tvbox"].active'))) {
      state.tbSelecting = !state.tbSelecting; state.tbChosen.clear();
      manage.classList.toggle("btn-primary", state.tbSelecting);
      renderTvBoxPanel();
      return;
    }
    state.selecting = !state.selecting; state.chosen.clear();
    manage.classList.toggle("btn-primary", state.selecting);
    render();
  };

  root.querySelector("#search").onclick = function () {
    var show = searchRow.style.display === "none";
    searchRow.style.display = show ? "" : "none";
    if (show) qInput.focus();
    else { state.query = ""; qInput.value = ""; render(); renderTvBoxPanel(); }
  };
  qInput.addEventListener("input", debounce(function () { state.query = qInput.value; render(); renderTvBoxPanel(); }, 200));

  function sourceKind(m) { return (m && (m.badge === "TVBOX" || (window.TvBox && TvBox.isTvBoxSource(m.id)))) ? "tvbox" : "youmu"; }

  function load() {
    return call("modules.list").then(function (items) {
      var all = items || [];
      state.items = all.filter(function (m) { return !m.implicit; });
      updateCounts();
      render(); renderTvBoxPanel();
      call("modules.checkUpdates", {}).then(function (ups) { state.updates = {}; (ups || []).forEach(function (u) { state.updates[u.id] = u; }); render(); }).catch(function () {});
    });
  }
  function updateCounts() {
    var y = state.items.filter(function (m) { return sourceKind(m) === "youmu"; }).length;
    var t = state.items.filter(function (m) { return sourceKind(m) === "tvbox"; }).length;
    var cy = root.querySelector('[data-c="youmu"]'), ct = root.querySelector('[data-c="tvbox"]');
    if (cy) cy.textContent = y ? String(y) : "";
    if (ct) ct.textContent = t ? String(t) : "";
  }

  function showTvBoxRuleEditor(m, done) {
    var p = TvBox.parseSourceId(m.id); if (!p) { toast("无效的 TVBOX 视频源"); return; }
    var panel = el('<div class="tvbox-rule-editor">' +
      '<div class="hint">修改站点的清单（JSON）或 JS / XBPQ / HCX 规则。保存后只覆盖该站点，刷新影视仓配置也不会丢失。</div>' +
      '<div class="tvbox-rule-sites" hidden></div>' +
      '<div class="form-label">站点清单（JSON）</div>' +
      '<textarea class="text-input tvbox-rule-manifest" spellcheck="false" style="min-height:110px;font-family:monospace;font-size:12px"></textarea>' +
      '<div class="form-label">规则 / JS 内容（XBPQ JSON、HCX 规则或扁平规则）</div>' +
      '<textarea class="text-input tvbox-rule-code" spellcheck="false" style="min-height:200px;font-family:monospace;font-size:12px"></textarea>' +
      '<button class="btn btn-primary btn-block tvbox-rule-save" type="button">保存清单和规则</button></div>');
    var ed = sheet({ title: "编辑清单和 JS 规则", body: panel, center: true });
    var sitesBox = panel.querySelector(".tvbox-rule-sites"), manEl = panel.querySelector(".tvbox-rule-manifest"), codeEl = panel.querySelector(".tvbox-rule-code"), saveBtn = panel.querySelector(".tvbox-rule-save");
    var curId = "";
    async function read(id) {
      curId = id; saveBtn.disabled = true; manEl.value = "正在读取…"; codeEl.value = "";
      try {
        var data = await TvBox.readSiteFiles(id);
        curId = TvBox.sourceId(data.linkId, data.idx);
        manEl.value = data.manifest; codeEl.value = data.rule || ""; saveBtn.disabled = false;
        sitesBox.querySelectorAll("button").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-id") === curId); });
      } catch (e) { manEl.value = ""; codeEl.value = ""; toast("读取失败：" + e.message); }
    }
    async function init() {
      if (p.link) {
        sitesBox.hidden = false;
        var sites = [];
        try { var info = await TvBox.inspectLink(p.linkId, false); sites = info.sites.filter(function (s) { return s.supported; }); } catch (e) { toast("读取站点失败：" + e.message); }
        sitesBox.replaceChildren();
        sites.forEach(function (s) {
          var id = TvBox.sourceId(p.linkId, s.idx);
          var chip = el('<button class="chip tvbox-rule-site" type="button" data-id="' + esc(id) + '">' + esc(s.name) + '</button>');
          chip.onclick = function () { if (curId !== id) read(id); };
          sitesBox.appendChild(chip);
        });
        if (!sites.length) { sitesBox.appendChild(el('<span class="hint">该影视仓暂无可编辑的子源</span>')); return; }
        await read(TvBox.sourceId(p.linkId, sites[0].idx));
      } else await read(m.id);
    }
    saveBtn.onclick = function () {
      if (!curId) return;
      saveBtn.disabled = true; saveBtn.textContent = "正在保存…";
      TvBox.saveSiteFiles(curId, manEl.value, codeEl.value).then(function () {
        HomeCache.cats = null; HomeCache.data = {};
        if (window.invalidateSourceHome) invalidateSourceHome();
        inspectCache = {}; expandedLinks[p.linkId] = true;
        toast("清单和规则已保存");
        ed.close(); if (typeof done === "function") done();
      }).catch(function (e) { toast(e.message); saveBtn.disabled = false; saveBtn.textContent = "保存清单和规则"; });
    };
    init();
  }

  function openTvBoxEditLinkSheet(linkId, done) {
    var l = TvBox.findLink(linkId) || { id: linkId, url: "" };
    var panel = el('<div class="tvbox-edit-link"><div class="form-label">视频源名称</div><input class="text-input" id="tv-edit-name" placeholder="输入视频源名称" autocomplete="off"><div class="form-label">视频源链接（TVBOX / 影视仓 JSON 地址）</div><input class="text-input" id="tv-edit-url" placeholder="https://…/config.json" autocomplete="off"><div class="hint">保存后会重新读取该视频源中的全部数据源；修改链接地址后立即生效。</div><button class="btn btn-primary btn-block" id="tv-edit-save" type="button">保存视频源</button></div>');
    var nameEl = panel.querySelector("#tv-edit-name"), urlEl = panel.querySelector("#tv-edit-url"), saveBtn = panel.querySelector("#tv-edit-save");
    nameEl.value = TvBox.linkDisplayName(linkId) || l.name || ""; urlEl.value = l.url || "";
    var ed = sheet({ title: "编辑视频源", body: panel, center: true });
    saveBtn.onclick = function () {
      var nm = nameEl.value.trim(), nu = urlEl.value.trim();
      if (nu && !/^https?:\/\//i.test(nu)) { toast("请输入有效的 HTTP(S) 视频源链接"); return; }
      saveBtn.disabled = true;
      try {
        TvBox.editLink(linkId, nm, nu);
        inspectCache = {}; expandedLinks[linkId] = true;
        HomeCache.cats = null; HomeCache.data = {}; if (window.invalidateSourceHome) invalidateSourceHome();
        ed.close(); toast("视频源已保存");
        if (typeof done === "function") done(); else load();
      } catch (e) { toast("保存失败：" + e.message); saveBtn.disabled = false; }
    };
  }
  function copyTvBoxLink(linkId) {
    try {
      var copy = TvBox.duplicateLink(linkId);
      if (window.invalidateSourceHome) invalidateSourceHome();
      expandedLinks[copy.id] = false;
      load(); toast("已复制视频源：" + copy.name);
    } catch (e) { toast("复制失败：" + e.message); }
  }
  function probeTvBoxLinkSites(l, info) {
    var title = TvBox.linkDisplayName(l.id);
    var targets = ((info && info.sites) || []).filter(function (s) { return s.supported; }).map(function (s) {
      return { id: TvBox.sourceId(l.id, s.idx), name: s.name || ("站点 " + (s.idx + 1)), sub: "TVBOX · " + title + (s.api ? " · " + s.api : "") };
    });
    if (!targets.length) { toast("该影视仓没有可测试的数据源"); return; }
    showLatencyProbeSheet({ title: "一键测延迟", intro: "正在测试「" + title + "」里面的 " + targets.length + " 个数据源延迟。", targets: targets });
  }
  function openTvBoxLinkMenu(l) {
    var body = el("<div></div>");
    var sh = sheet({ title: TvBox.linkDisplayName(l.id), body: body });
    function opt(label, iconName, fn, danger) {
      var row = el('<div class="set-item clickable" style="border-radius:10px' + (danger ? ";color:var(--danger)" : "") + '"><div class="set-icon">' + icon(iconName) + '</div><div class="set-body"><div class="set-label">' + esc(label) + "</div></div></div>");
      row.onclick = function () { sh.close(); fn(); };
      body.appendChild(row);
    }
    opt("一键测延迟", "speed", function () {
      var info = inspectCache[l.id];
      if (info) { probeTvBoxLinkSites(l, info); return; }
      toast("正在读取影视仓数据源…", 1200);
      TvBox.inspectLink(l.id, false).then(function (res) { inspectCache[l.id] = res; probeTvBoxLinkSites(l, res); }).catch(function (e) { toast("读取失败：" + e.message); });
    });
    opt("编辑名称", "edit", function () {
      inputDlg({ title: "编辑视频源名称", value: TvBox.linkDisplayName(l.id) }).then(function (v) {
        if (v == null) return; TvBox.renameLink(l.id, v); HomeCache.cats = null; load(); toast("已保存");
      });
    });
    opt("编辑视频源", "edit", function () { openTvBoxEditLinkSheet(l.id, function () { load(); }); });
    opt("复制视频源", "copy", function () { copyTvBoxLink(l.id); });
    opt("移除 TVBOX 视频源", "trash", function () {
      confirmDlg({ title: "移除视频源", body: "移除「" + TvBox.linkDisplayName(l.id) + "」？其全部子源会一并停用。", danger: true, okText: "移除" }).then(function (ok) {
        if (!ok) return;
        TvBox.disableLink(l.id);
        HomeCache.cats = null; HomeCache.data = {}; if (window.invalidateSourceHome) invalidateSourceHome();
        load(); toast("已移除");
      });
    }, true);
    if (l.custom) opt("移除本地链接", "trash", function () {
      confirmDlg({ title: "移除影视仓链接", body: "从列表移除「" + TvBox.linkDisplayName(l.id) + "」？", danger: true, okText: "移除" }).then(function (ok) {
        if (!ok) return;
        TvBox.removeCustomLink(l.id); expandedLinks[l.id] = false; delete inspectCache[l.id];
        if (window.invalidateSourceHome) invalidateSourceHome();
        load(); toast("已移除链接");
      });
    }, true);
  }

  function renderTvBoxPanel() {
    drawTvBoxPanel();
    if (window.TvBox) TvBox.ensureLinks(false).then(function () { if (root.isConnected) drawTvBoxPanel(); }).catch(function () {});
  }
  function drawTvBoxPanel() {
    if (!root.isConnected) return;
    tvboxPanel.replaceChildren();
    var linksAll = TvBox.allLinks();
    var q = (state.query || "").toLowerCase();
    var links = linksAll.filter(function (l) { return !q || (TvBox.linkDisplayName(l.id) || l.name || "").toLowerCase().indexOf(q) >= 0 || (l.url || "").toLowerCase().indexOf(q) >= 0; });
    var enabledCount = state.items.filter(function (m) { return sourceKind(m) === "tvbox"; }).length;
    var box = el('<div class="tvbox-pane">' +
      '<div class="tvbox-hero">' +
        '<div class="tvbox-hero-ico">' + icon("monitor") + '</div>' +
        '<div class="tvbox-hero-text"><div class="tvbox-hero-title"><strong>影视仓</strong>' + srcBadgeHtml({ badge: "TVBOX" }) + '<span class="tvbox-hero-ver">内置解析插件</span></div>' +
        '<div class="tvbox-hero-sub">支持 CMS / XBPQ / HCX 规则，整仓聚合或按子源切换</div></div>' +
        '<div class="tvbox-hero-actions"><button class="btn btn-sm btn-primary tvbox-add" type="button">' + icon("plus") + '添加</button></div>' +
      '</div>' +
      '<div class="tvbox-stat"><span class="tvbox-pill"><b>' + linksAll.length + '</b> 个影视仓链接</span><span class="tvbox-pill"><b>' + enabledCount + '</b> 个已启用</span><span class="tvbox-pill soft">TVBOX</span></div>' +
      '<div class="tvbox-links"></div></div>');
    box.querySelector(".tvbox-add").onclick = function () { openTvBoxAddSheet(); };
    var allLinkIds = linksAll.map(function (l) { return l.id; });
    var selAllNow = allLinkIds.length > 0 && state.tbChosen.size >= allLinkIds.length && allLinkIds.every(function (id) { return state.tbChosen.has(id); });
    var tbBar = el('<div class="tvbox-manage-bar" hidden></div>');
    tbBar.hidden = !state.tbSelecting;
    tbBar.innerHTML = '<div class="src-bulk-v6">' +
      '<button type="button" class="src-bulk-sel-btn' + (selAllNow ? " active" : "") + '" data-t="selAll">' + icon(selAllNow ? "check" : "list") + '<span>' + (selAllNow ? "取消全选" : "全选") + '</span></button>' +
      '<span class="src-bulk-count">已选 <b>' + state.tbChosen.size + '</b> 项</span>' +
      '<div class="src-bulk-actions">' +
        '<button type="button" class="btn btn-sm src-b-act-copy" data-t="copyLinks">' + icon("copy") + '复制链接</button>' +
        '<button type="button" class="btn btn-sm danger-ghost src-b-act-del" data-t="delSel">' + icon("trash") + '删除所选</button>' +
        '<button type="button" class="btn btn-sm danger-ghost src-b-act-delall" data-t="delAll">' + icon("trash") + '删除全部</button>' +
        '<button type="button" class="btn btn-sm btn-primary src-b-act-done" data-t="tbDone">完成</button>' +
      '</div></div>';
    var cpLinksBtn = tbBar.querySelector('[data-t="copyLinks"]');
    if (cpLinksBtn) cpLinksBtn.onclick = function () {
      var chosenLinks = linksAll.filter(function (l) { return state.tbChosen.has(l.id); });
      if (!chosenLinks.length) return toast("请先勾选要复制链接的视频源");
      var txt = chosenLinks.map(function (l) { return l.url; }).join("\n");
      call("device.copy", { text: txt }).then(function () { toast("已复制 " + chosenLinks.length + " 条视频源链接"); }).catch(function () { toast("复制失败"); });
    };
    tbBar.querySelector('[data-t="tbDone"]').onclick = function () { state.tbSelecting = false; state.tbChosen.clear(); drawTvBoxPanel(); };
    tbBar.querySelector('[data-t="delAll"]').onclick = null;
    var saBtn = tbBar.querySelector('[data-t="selAll"]');
    if (saBtn) saBtn.onclick = function () {
      if (selAllNow) state.tbChosen.clear(); else { state.tbChosen.clear(); allLinkIds.forEach(function (id) { state.tbChosen.add(id); }); }
      drawTvBoxPanel();
    };
    function removeTbLinks(ids) {
      ids.forEach(function (id) { try { TvBox.removeCustomLink(id); } catch (_) {} });
      HomeCache.cats = null; HomeCache.data = {}; invalidateSourceHome();
      load();
    }
    var delSelBtn = tbBar.querySelector('[data-t="delSel"]');
    if (delSelBtn) delSelBtn.onclick = function () {
      var ids = Array.from(state.tbChosen);
      if (!ids.length) return toast("请先勾选要删除的视频源");
      confirmDlg({ title: "删除所选 TVBOX 视频源", body: "确定删除选中的 " + ids.length + " 个视频源？删除后将立即从首页移除。", danger: true, okText: "删除" }).then(function (ok) {
        if (ok) { state.tbChosen.clear(); removeTbLinks(ids); toast("已删除所选视频源"); }
      });
    };
    tbBar.querySelector('[data-t="delAll"]').onclick = function () {
      if (!allLinkIds.length) return toast("当前没有 TVBOX 视频源");
      confirmDlg({ title: "删除全部 TVBOX 视频源", body: "确定删除全部 " + allLinkIds.length + " 个 TVBOX 视频源配置？此操作不可撤销。", danger: true, okText: "全部删除" }).then(function (ok) {
        if (ok) { state.tbChosen.clear(); removeTbLinks(allLinkIds); toast("已删除全部 TVBOX 视频源"); }
      });
    };
    var linksWrap = box.querySelector(".tvbox-links");
    if (state.tbSelecting) box.insertBefore(tbBar, linksWrap);

    if (!links.length) {
      if (!linksAll.length) {
        linksWrap.appendChild(el('<div class="tvbox-empty"><span>还没有添加影视仓链接，点击右上角「添加」手动输入或导入本地配置</span></div>'));
      } else linksWrap.appendChild(el('<div class="tvbox-empty">没有匹配的影视仓链接</div>'));
    } else {
      links.slice(0, 200).forEach(function (l) { linksWrap.appendChild(tvboxLinkCard(l)); });
      if (links.length > 200) linksWrap.appendChild(el('<div class="tvbox-empty">共 ' + links.length + ' 条链接，可通过搜索筛选查看</div>'));
    }
    tvboxPanel.appendChild(box);
  }

  function tvboxLinkCard(l) {
    var mid = TvBox.linkModuleId(l.id);
    var parentOn = state.items.some(function (m) { return m.id === mid; });
    var explicit = state.items.filter(function (m) { var p = TvBox.parseSourceId(m.id); return p && !p.link && p.linkId === l.id; });
    var cur = Settings.get("currentSource", "");
    var sum = parentOn ? "已启用整个影视仓 · 首页与搜索聚合全部子源" : (explicit.length ? ("已启用 " + explicit.length + " 个子源：" + explicit.map(function (m) { return m.displayName || m.name; }).join("、")) : "点击右侧开关启用整个影视仓");
    var tbChecked = state.tbChosen.has(l.id);
    var card = el('<article class="tvbox-link-card' + (parentOn ? " is-on" : "") + (state.tbSelecting ? " tb-selecting" : "") + (tbChecked ? " tb-checked" : "") + '" data-link="' + esc(l.id) + '">' +
      (state.tbSelecting ? '<label class="tb-card-check" onclick="event.stopPropagation()"><input type="checkbox" ' + (tbChecked ? "checked" : "") + '><span></span></label>' : '') +
      '<div class="tvbox-link-main">' +
        '<div class="tvbox-link-ico">' + esc((TvBox.linkDisplayName(l.id) || "?").charAt(0)) + '</div>' +
        '<div class="tvbox-link-info">' +
          '<div class="tvbox-link-title"><strong>' + esc(l.name) + '</strong>' + srcBadgeHtml({ badge: "TVBOX" }) + (l.custom ? '<span class="badge">本地</span>' : "") + (parentOn ? '<span class="badge badge-on">使用中</span>' : "") + '</div>' +
          '<div class="tvbox-link-url">' + esc(l.url || "本地配置 / 导入索引") + '</div>' +
          '<div class="tvbox-link-sum">' + esc(sum) + '</div>' +
        '</div>' +
        '<button class="switch tvbox-link-switch' + (parentOn ? " on" : "") + '" type="button" role="switch" aria-checked="' + (parentOn ? "true" : "false") + '" aria-label="启用整个影视仓"></button>' +
        '<button class="icon-btn small tvbox-link-more" type="button" aria-label="更多操作">' + icon("more") + '</button>' +
      '</div>' +
      '<div class="tvbox-link-sites"></div></article>');
    var sitesBox = card.querySelector(".tvbox-link-sites");
    if (state.tbSelecting) {
      var cb = card.querySelector('.tb-card-check input');
      cb.onchange = function () { if (cb.checked) state.tbChosen.add(l.id); else state.tbChosen.delete(l.id); card.classList.toggle("tb-checked", cb.checked); drawTvBoxPanel(); };
      card.addEventListener("click", function (ev) { if (ev.target.closest(".tb-card-check")) return; cb.checked = !cb.checked; cb.onchange(); });
    }
    var moreBtn = card.querySelector(".tvbox-link-more"), sw = card.querySelector(".tvbox-link-switch");
    moreBtn.onclick = function (e) { e.stopPropagation(); openTvBoxLinkMenu(l); };
    sw.onclick = async function (e) {
      e.stopPropagation();
      if (sw.dataset.busy) return; sw.dataset.busy = "1";
      try {
        if (parentOn) {
          TvBox.disableLink(l.id);
          toast("已停用整仓视频源：" + TvBox.linkDisplayName(l.id));
        } else {
          toast("正在启用影视仓…", 1500);
          // Mutex: turn off other TVBOX links first
          try { TvBox.allLinks().forEach(function (ol) { if (ol.id !== l.id) TvBox.disableLink(ol.id); }); } catch (_) {}
          await TvBox.enableLink(l.id, true);
          toast("已切换：" + TvBox.linkDisplayName(l.id) + "（TVBOX 单源启用）");
        }
        HomeCache.cats = null; HomeCache.data = {}; if (window.invalidateSourceHome) invalidateSourceHome();
        await load();
      } catch (err) { toast("启用失败：" + err.message); delete sw.dataset.busy; }
    };
    function paintSites(info) {
      sitesBox.replaceChildren();
      if (!info) return;
      var supported = info.sites.filter(function (s) { return s.supported; }), unsupported = info.sites.filter(function (s) { return !s.supported; });
      var head = el('<div class="tvbox-sites-head"><span>子视频源 · 点击直接切换</span><span class="tvbox-sites-meta"><button class="btn btn-sm tvbox-sites-probe" type="button">' + icon("speed") + '一键测</button><span>' + supported.length + ' 个可用</span></span></div>');
      var probeBtn = head.querySelector(".tvbox-sites-probe");
      if (probeBtn) probeBtn.onclick = function (e) { e.stopPropagation(); probeTvBoxLinkSites(l, info); };
      sitesBox.appendChild(head);
      if (!supported.length) {
        sitesBox.appendChild(el('<div class="tvbox-empty">该链接暂无可用子源（共 ' + info.sites.length + ' 个站点，多为 JS 爬虫 / 特殊接口）</div>'));
      } else {
        var grid = el('<div class="tvbox-site-grid"></div>');
        supported.forEach(function (s) {
          var sid = TvBox.sourceId(l.id, s.idx);
          var kindLabel = s.kind === "cms" ? "JSON" : s.kind === "hcx" ? "HCX" : s.kind === "rule" ? "XBPQ" : s.kind === "jar" ? "插件" : s.kind === "js" ? "JS" : "";
          var active = cur === sid;
          var chip = el('<button class="tvbox-site-chip' + (parentOn ? " included" : "") + (active ? " active" : "") + '" type="button" data-sid="' + esc(sid) + '"><span class="tvbox-site-dot"></span><span class="tvbox-site-name">' + esc(s.name) + '</span>' + (kindLabel ? "<small>" + kindLabel + "</small>" : "") + (active ? '<span class="tvbox-site-cur">当前</span>' : "") + '</button>');
          chip.onclick = async function (e) {
            e.stopPropagation();
            if (chip.dataset.busy) return; chip.dataset.busy = "1";
            try {
              toast("正在切换子源…", 1200);
              try { TvBox.allLinks().forEach(function (ol) { if (ol.id !== l.id) TvBox.disableLink(ol.id); }); } catch (_) {}
              var id = await TvBox.enableSite(l.id, s.idx, true);
              try { var dcur = TvBoxStore.load(); dcur.enabled = dcur.enabled.filter(function (eid) { return eid === sid; }); TvBoxStore.save(); } catch (_) {}
              Settings.set("currentSource", id);
              HomeCache.cats = null; HomeCache.data = {}; if (window.invalidateSourceHome) invalidateSourceHome();
              await load();
              toast("当前视频源已切换：" + s.name + "（TVBOX · " + TvBox.linkDisplayName(l.id) + "）");
            } catch (err) { toast("切换失败：" + err.message); delete chip.dataset.busy; }
          };
          grid.appendChild(chip);
        });
        sitesBox.appendChild(grid);
      }
      if (unsupported.length) {
        var note = el('<details class="tvbox-unsupported"><summary>另有 ' + unsupported.length + ' 个站点需要 JS 爬虫 / 特殊接口，暂不支持（已自动跳过）</summary><div class="tvbox-unsupported-list"></div></details>');
        note.querySelector(".tvbox-unsupported-list").textContent = unsupported.map(function (s) { return s.name + (s.api ? "（" + s.api + "）" : ""); }).join("、");
        sitesBox.appendChild(note);
      }
    }
    async function openSites(force) {
      card.classList.add("open");
      expandedLinks[l.id] = true;
      if (!force && inspectCache[l.id]) { paintSites(inspectCache[l.id]); return; }
      sitesBox.innerHTML = '<div class="tvbox-site-loading"><div class="spinner"></div><span>正在读取影视仓配置…</span></div>';
      try {
        var info = await TvBox.inspectLink(l.id, !!force);
        inspectCache[l.id] = info; paintSites(info);
      } catch (e) {
        sitesBox.replaceChildren();
        var errBox = el('<div class="tvbox-link-error"><span>' + esc(e.message) + '</span><button class="btn btn-sm" type="button">重试</button></div>');
        errBox.querySelector("button").onclick = function (e) { e.stopPropagation(); openSites(true); };
        sitesBox.appendChild(errBox);
      }
    }
    card.querySelector(".tvbox-link-main").onclick = function (e) {
      if (e.target.closest("button,.switch")) return;
      if (card.classList.contains("open") && inspectCache[l.id]) { card.classList.remove("open"); expandedLinks[l.id] = false; sitesBox.replaceChildren(); }
      else openSites(false);
    };
    if (expandedLinks[l.id] || cur === mid || explicit.some(function (m) { return m.id === cur; })) openSites(false);
    return card;
  }

  function render() {
    list.innerHTML = ""; bulkDraw();
    var q = (state.query || "").toLowerCase();
    var items = state.items.filter(function (m) {
      if (sourceKind(m) !== "youmu") return false;
      if (!q) return true;
      return (m.displayName || m.name || "").toLowerCase().indexOf(q) >= 0 || m.id.toLowerCase().indexOf(q) >= 0;
    });
    if (!items.length) {
      list.innerHTML = emptyView(state.query ? "没有匹配的视频源" : "还没有安装优幕视频源\n点击右上角 + 添加，或切换到 TVBOX 视频源", "grid", state.query ? "" : '<button class="btn btn-primary" id="add2">添加视频源</button>');
      var b = list.querySelector("#add2"); if (b) b.onclick = showAddSheet;
      return;
    }
    items.forEach(function (m) {
      var up = state.updates && state.updates[m.id];
      var row = el('<div class="store-item">' +
        '<div class="store-icon">' + esc((m.displayName || m.name || "?").charAt(0)) + "</div>" +
        '<div class="store-body"><div class="store-name">' + esc(m.displayName || m.name) + srcBadgeHtml(m) +
        (m.adult ? '<span class="badge badge-adult">限制级</span>' : "") +
        (m.experimental ? '<span class="badge">实验兼容</span>' : "") +
        (up ? '<span class="badge badge-update">可更新 ' + esc(up.latest) + "</span>" : "") +
        (!m.enabled ? '<span class="badge badge-off">已停用</span>' : "") + "</div>" +
        '<div class="store-desc">' + esc(m.description || m.id) + "</div>" +
        '<div class="store-ver">v' + esc(m.version || "?") + ((m.hosts || []).length ? " · " + esc((m.hosts || []).slice(0, 3).join(" ")) : "") + "</div></div>" +
        '<div class="move-btns"><button class="icon-btn" data-mv="up">' + icon("up") + '</button><button class="icon-btn" data-mv="down">' + icon("down") + "</button></div>" +
        '<div class="switch' + (m.enabled ? " on" : "") + '" data-a="toggle"></div>' +
        '<button class="icon-btn small" data-a="more">' + icon("more") + "</button></div>");
      row.querySelector('[data-a="toggle"]').onclick = function () {
        call("modules.enable", { id: m.id, enabled: !m.enabled }).then(function () {
          m.enabled = !m.enabled; this.classList.toggle("on", m.enabled);
          HomeCache.cats = null; HomeCache.data = {}; invalidateSourceHome(); render();
        }.bind(this));
      };
      row.querySelector('[data-mv="up"]').onclick = function () { move(m.id, -1); };
      row.querySelector('[data-mv="down"]').onclick = function () { move(m.id, 1); };
      row.querySelector('[data-a="more"]').onclick = function () { showMore(m, up); };
      row.onclick = function (e) { if (e.target.closest("button,input,.switch,.move-btns")) return; if (state.selecting) { var c = row.querySelector("input[type=checkbox]"); if (c) c.click(); } else showMore(m, up); };
      if (state.selecting) { var check = el('<input type="checkbox" aria-label="选择视频源">'); check.checked = state.chosen.has(m.id); check.onchange = function () { if (check.checked) state.chosen.add(m.id); else state.chosen.delete(m.id); bulkDraw(); }; row.prepend(check); row.classList.add("source-selecting"); }
      else bindLongReorder(row, m.id, list, function (from, to) { var ids = movedIds(state.items.filter(function (x) { return sourceKind(x) === "youmu"; }), "id", from, to); if (ids) call("modules.reorder", { ids: ids }).then(load).catch(function (e) { toast(e.message); }); });
      list.appendChild(row);
    });
  }

  function move(id, dir) {
    var ids = state.items.filter(function (x) { return sourceKind(x) === "youmu"; }).map(function (x) { return x.id; });
    var i = ids.indexOf(id), j = i + dir;
    if (j < 0 || j >= ids.length) return;
    ids.splice(i, 1); ids.splice(j, 0, id);
    call("modules.reorder", { ids: ids }).then(load);
  }

  function showMore(m, up) {
    var body = el("<div></div>");
    var sh = sheet({ title: m.displayName || m.name, body: body });
    function act(label, iconName, fn, danger) {
      var row = el('<div class="set-item clickable" style="border-radius:10px' + (danger ? ";color:var(--danger)" : "") + '">' +
        '<div class="set-icon">' + icon(iconName) + '</div><div class="set-body"><div class="set-label">' + esc(label) + "</div></div></div>");
      row.onclick = function () { sh.close(); fn(); };
      body.appendChild(row);
    }
    act("编辑名称", "edit", function () {
      inputDlg({ title: "编辑视频源名称", value: m.displayName || m.name }).then(function (v) {
        if (v == null) return;
        call("modules.edit", { id: m.id, name: v }).then(function () { load(); toast("已保存"); });
      });
    });
    if (sourceKind(m) !== "tvbox") act("编辑清单和 JS 规则", "edit", function () {
      call("modules.readFiles", { id: m.id }).then(function (data) {
        var panel = el('<div><div class="set-sub">修改会影响此模块的运行。仅保存你信任的规则；不能修改模块 ID。</div><div class="section-head">manifest.json</div><textarea class="text-input" style="width:100%;min-height:140px;font-family:monospace"></textarea><div class="section-head">main.js</div><textarea class="text-input" style="width:100%;min-height:240px;font-family:monospace"></textarea><button class="btn btn-primary" style="width:100%;margin-top:12px">保存模块</button></div>');
        var areas = panel.querySelectorAll("textarea"); areas[0].value = data.manifest; areas[1].value = data.main;
        var editor = sheet({ title: "编辑 " + (m.displayName || m.name), body: panel, center: true });
        var button = panel.querySelector("button");
        button.onclick = function () { button.disabled = true; call("modules.replaceFiles", { id: m.id, manifest: areas[0].value, main: areas[1].value }).then(function () { HomeCache.cats = null; HomeCache.data = {}; editor.close(); load(); toast("规则已保存"); }).catch(function (err) { button.disabled = false; toast(err.message); }); };
      }).catch(function (err) { toast(err.message); });
    });
    if ((m.capabilities || []).indexOf("account") >= 0 && sourceKind(m) !== "tvbox") act("账号 / 登录", "lock", function () { openAccountSheet(m.id); });
    if (sourceKind(m) === "tvbox") {
      var _tp = TvBox.parseSourceId(m.id);
      if (_tp && _tp.linkId) {
        act("编辑视频源", "edit", function () { openTvBoxEditLinkSheet(_tp.linkId, function () { load(); }); });
        act("复制视频源", "copy", function () { copyTvBoxLink(_tp.linkId); });
      }
      act("移除 TVBOX 视频源", "trash", function () {
        confirmDlg({ title: "移除视频源", body: "移除「" + (m.displayName || m.name) + "」？可在影视仓链接中重新选择站点。", danger: true, okText: "移除" }).then(function (ok) {
          if (!ok) return;
          call("modules.uninstall", { id: m.id }).then(function () {
            HomeCache.cats = null; HomeCache.data = {}; if (window.invalidateSourceHome) invalidateSourceHome();
            expandedLinks = {};
            if (TvBox.isLinkSource(m.id)) { var p = TvBox.parseSourceId(m.id); if (p) { expandedLinks[p.linkId] = true; delete inspectCache[p.linkId]; } }
            load(); toast("已移除");
          }).catch(function (e) { toast(e.message); });
        });
      }, true);
      return;
    }
    if (up) {
      act("更新到 v" + up.latest, "update", function () { toast("正在更新…", 1500); call("modules.update", { id: m.id }).then(function () { toast("更新完成"); invalidateSourceHome(); load(); }).catch(function (e) { toast("更新失败：" + e.message); }); });
    } else {
      act("检查更新", "refresh", function () {
        call("modules.checkUpdates", { force: true }).then(function (ups) { var found = (ups || []).filter(function (u) { return u.id === m.id; })[0]; if (found) { window.showUpdateDialog([found]); load(); } else toast("已是最新版本"); }).catch(function (e) { toast("检查失败：" + e.message); });
      });
    }
    act("导出 ZIP 模块包", "share", function () { exportSources([m.id]); });
    act("局域网导出", "monitor", function () { sourceLan(false, [m.id]); });
    act("卸载", "trash", function () {
      confirmDlg({ title: "卸载视频源", body: "卸载「" + (m.displayName || m.name) + "」？播放历史与收藏会保留。", danger: true, okText: "卸载" }).then(function (ok) {
        if (ok) call("modules.uninstall", { id: m.id }).then(function () { HomeCache.cats = null; load(); toast("已卸载"); });
      });
    }, true);
  }

  function showAddSheet(initialTab) {
    var body = el("<div></div>");
    var tabsEl = el('<div class="add-src-cards" role="tablist">' +
      '<button type="button" class="asc-card active" data-t="online"><span class="asc-ico">'+icon("cloud")+'</span><span class="asc-txt"><strong>在线仓库</strong><small>从仓库挑选安装</small></span></button>' +
      '<button type="button" class="asc-card" data-t="file"><span class="asc-ico">'+icon("folder")+'</span><span class="asc-txt"><strong>本地文件</strong><small>ZIP / JSON / 模块文件</small></span></button>' +
      '<button type="button" class="asc-card" data-t="manual"><span class="asc-ico">'+icon("edit")+'</span><span class="asc-txt"><strong>链接 / 粘贴</strong><small>地址或清单代码安装</small></span></button>' +
      '<button type="button" class="asc-card" data-t="lan"><span class="asc-ico">'+icon("share")+'</span><span class="asc-txt"><strong>局域网导入</strong><small>跨设备无线传输</small></span></button>' +
      '<button type="button" class="asc-card" data-t="tvboxurl"><span class="asc-ico">'+icon("link")+'</span><span class="asc-txt"><strong>TVBOX 链接</strong><small>影视仓配置地址</small></span></button>' +
      '<button type="button" class="asc-card" data-t="tvboxfile"><span class="asc-ico">'+icon("list")+'</span><span class="asc-txt"><strong>TVBOX 文件</strong><small>本地配置或粘贴</small></span></button></div>');
    var content = el("<div></div>");
    body.appendChild(tabsEl); body.appendChild(content);
    var sh = sheet({ title: "添加视频源", body: body, center: true, onClose: function () { content.__repoActive = false; if(window.BatchSourceInstall)BatchSourceInstall.syncFloat(); load(); } });
    tabsEl.querySelectorAll(".asc-card").forEach(function (c) {
      c.onclick = function (ev) {
        if (ev) ev.preventDefault();
        tabsEl.querySelectorAll(".asc-card").forEach(function (x) { x.classList.remove("active"); });
        c.classList.add("active");
        try { renderTab(c.getAttribute("data-t")); } catch (err) { toast("打开失败：" + (err && err.message || err)); }
      };
    });
    function renderTab(t) {
      content.__repoActive = false;
      var next = el("<div></div>"); content.replaceWith(next); content = next; content.__repoActive = true;
      if(window.BatchSourceInstall)BatchSourceInstall.syncFloat();
      if (t === "online") renderOnline(content, sh);
      else if (t === "file") renderFile(content, sh);
      else if (t === "lan") {
        next.className = "add-lan-pane";
        next.innerHTML = '<div class="add-lan-card"><div class="alc-ico">'+icon("share")+'</div><strong>局域网导入 / 导出</strong><p>两台设备连接同一 Wi-Fi，即可通过局域网无线发送或接收视频源。</p><div class="add-lan-btns"><button type="button" class="btn btn-primary btn-block" data-lan="in">局域网导入（接收）</button><button type="button" class="btn btn-block" data-lan="out">局域网导出（发送）</button></div></div>';
        next.querySelector('[data-lan="in"]').onclick = function () { sh.close(); sourceLan(true, state.items.map(function (m) { return m.id; })); };
        next.querySelector('[data-lan="out"]').onclick = function () { sh.close(); sourceLan(false, state.items.map(function (m) { return m.id; })); };
      }
      else if (t === "tvboxurl") renderTvBoxUrl(content, sh, function () { load(); });
      else if (t === "tvboxfile") renderTvBoxFile(content, sh, function () { load(); });
      else renderManual(content, sh);
    }
    if (initialTab && typeof initialTab === "string") {
      var target = tabsEl.querySelector('[data-t="' + initialTab + '"]');
      if (target) { tabsEl.querySelectorAll(".asc-card").forEach(function (x) { x.classList.remove("active"); }); target.classList.add("active"); renderTab(initialTab); return; }
    }
    renderTab("online");
  }
  window.openTvBoxAddSheet = function () { showAddSheet("tvboxurl"); };
  window.__sourceFocusLink = function (linkId) {
    if (!root.isConnected) return;
    state.query = ""; qInput.value = ""; searchRow.style.display = "none";
    expandedLinks[linkId] = true; delete inspectCache[linkId];
    setView("tvbox", true); renderTvBoxPanel();
  };

  setView(state.view, false);
  load();
};

var BatchSourceInstall = {
  running:false,total:0,done:0,current:"",success:0,failures:[],installed:{},errors:{},listeners:[],floatEl:null,drag:null,timer:0,
  RING:182.212,
  snapshot:function(){return {running:this.running,total:this.total,done:this.done,current:this.current,installed:this.installed,errors:this.errors};},
  prune:function(){this.listeners=this.listeners.filter(function(l){return l.content&&l.content.isConnected&&l.content.__repoActive!==false;});},
  subscribe:function(content,fn){this.prune();this.listeners=this.listeners.filter(function(l){return l.content!==content;});this.listeners.push({content:content,fn:fn});},
  notify:function(ev){this.prune();this.listeners.forEach(function(l){try{l.fn(ev);}catch(_){}});},
  hasVisibleModal:function(){
    if(!Router.current||Router.current.page!=="sources")return false;
    this.prune();
    for(var i=0;i<this.listeners.length;i++){
      var c=this.listeners[i].content;
      if(c&&c.__onlineTab&&c.isConnected&&c.__repoActive!==false)return true;
    }
    return false;
  },
  ensureFloat:function(){
    if(this.floatEl&&this.floatEl.isConnected)return this.floatEl;
    var el=document.createElement("div");
    el.id="batch-source-float";el.className="batch-float";el.setAttribute("role","status");el.setAttribute("aria-live","polite");
    el.innerHTML='<svg viewBox="0 0 68 68" aria-hidden="true"><circle class="ring-bg" cx="34" cy="34" r="29"></circle><circle class="ring-fg" cx="34" cy="34" r="29" transform="rotate(-90 34 34)"></circle></svg><div class="batch-float-center"><b>0%</b><span>0/0</span></div>';
    document.body.appendChild(el);
    this.bindFloat(el);this.floatEl=el;return el;
  },
  bindFloat:function(el){
    var self=this;
    el.addEventListener("pointerdown",function(e){
      if(e.button!==undefined&&e.button!==0)return;
      e.preventDefault();
      var r=el.getBoundingClientRect();self.drag={id:e.pointerId,dx:e.clientX-r.left,dy:e.clientY-r.top};
      el.style.left=r.left+"px";el.style.top=r.top+"px";el.style.right="auto";el.style.bottom="auto";
      el.classList.add("dragging");
      try{el.setPointerCapture(e.pointerId);}catch(_){}
    });
    el.addEventListener("pointermove",function(e){
      if(!self.drag||e.pointerId!==self.drag.id)return;
      e.preventDefault();
      var x=Math.max(6,Math.min(window.innerWidth-74,e.clientX-self.drag.dx));
      var y=Math.max(6,Math.min(window.innerHeight-74,e.clientY-self.drag.dy));
      el.style.left=x+"px";el.style.top=y+"px";
    });
    function end(e){
      if(!self.drag||(e&&e.pointerId!==self.drag.id))return;
      self.drag=null;el.classList.remove("dragging");
      try{el.releasePointerCapture(e.pointerId);}catch(_){}
    }
    el.addEventListener("pointerup",end);el.addEventListener("pointercancel",end);
    el.addEventListener("click",function(e){e.preventDefault();});
  },
  paintFloat:function(){
    var el=this.floatEl;if(!el)return;
    var ratio=this.total?this.done/this.total:0;
    var fg=el.querySelector(".ring-fg");if(fg)fg.style.strokeDashoffset=String(this.RING*(1-ratio));
    var pctEl=el.querySelector(".batch-float-center b"),cntEl=el.querySelector(".batch-float-center span");
    if(pctEl)pctEl.textContent=Math.round(ratio*100)+"%";
    if(cntEl)cntEl.textContent=this.done+"/"+this.total;
    el.title=this.current?("正在安装："+this.current+"（"+this.done+"/"+this.total+"）"):("正在安装视频源 "+this.done+"/"+this.total);
  },
  syncFloat:function(){
    if(!this.running){this.destroyFloat();return;}
    var show=!this.hasVisibleModal();
    if(show){
      this.ensureFloat();this.floatEl.classList.add("on");this.paintFloat();
    }else if(this.floatEl){
      this.floatEl.classList.remove("on");
    }
  },
  destroyFloat:function(){
    if(this.timer){clearInterval(this.timer);this.timer=0;}
    if(this.floatEl){this.floatEl.remove();this.floatEl=null;}
    this.drag=null;
  },
  start:function(list){
    if(this.running||!list||!list.length)return;
    this.running=true;this.total=list.length;this.done=0;this.current="";this.success=0;this.failures=[];this.installed={};this.errors={};
    var self=this;
    this.notify({type:"start",total:this.total});
    this.syncFloat();
    if(this.timer)clearInterval(this.timer);
    this.timer=setInterval(function(){BatchSourceInstall.syncFloat();},300);
    var chain=Promise.resolve();
    list.forEach(function(item,index){
      chain=chain.then(function(){
        if(!self.running)return;
        self.current=item.name||item.id;self.paintFloat();self.notify({type:"progress"});
        return call("modules.installIndex",{id:item.id,version:item.version}).then(function(result){
          self.success++;self.done++;self.installed[item.id]={version:result.version};
          if(result.warning)self.errors[item.id]=result.warning;else delete self.errors[item.id];
          self.notify({type:"item",id:item.id,ok:true,version:result.version,warning:result.warning||""});
          self.current=index+1<list.length?(list[index+1].name||list[index+1].id):"";
          self.notify({type:"progress"});self.syncFloat();
        }).catch(function(err){
          var msg=(err&&err.message)||"安装失败";
          self.done++;self.errors[item.id]=msg;self.failures.push((item.name||item.id)+"："+msg);
          self.notify({type:"item",id:item.id,ok:false,message:msg});
          self.current=index+1<list.length?(list[index+1].name||list[index+1].id):"";
          self.notify({type:"progress"});self.syncFloat();
        });
      });
    });
    chain.then(function(){
      self.running=false;self.current="";
      if(self.timer){clearInterval(self.timer);self.timer=0;}
      self.destroyFloat();
      if(typeof invalidateSourceHome==="function")invalidateSourceHome();
      self.notify({type:"complete",count:self.success,failures:self.failures.slice()});
      if(self.failures.length)confirmDlg({title:"安装完成：成功 "+self.success+"，失败 "+self.failures.length,html:self.failures.map(esc).join("<br>"),okText:"知道了"});
      else toast("成功安装 "+self.success+" 个视频源");
    });
  }
};

function renderOnline(content, sh) {
  var request = (content.__repoRequest || 0) + 1; content.__repoRequest=request;
  function active(){return content.__repoActive!==false && content.isConnected && content.__repoRequest===request;}
  content.__onlineTab=true;
  content.innerHTML = '<div class="loading-box"><div class="spinner"></div><div class="hint">正在获取最新仓库…</div></div>';
  var state = { items: [], q: "", busy: false, errors: {}, ui: null };
  function updateBatchUI(){
    var ui=state.ui;if(!ui||!ui.installAll||!ui.installAll.isConnected)return;
    var snap=BatchSourceInstall.snapshot();
    var busy=state.busy||snap.running;
    ui.installAll.disabled=busy;if(ui.refresh)ui.refresh.disabled=busy;
    if(ui.listBox&&busy)ui.listBox.querySelectorAll("button").forEach(function(b){b.disabled=true;});
    if(snap.running){
      ui.batchBox.hidden=false;
      ui.batchBox.querySelector(".bp-count").textContent=snap.done+" / "+snap.total;
      var pct=snap.total?Math.round(snap.done/snap.total*100):0;
      ui.batchBox.querySelector(".batch-progress-track i").style.width=pct+"%";
      ui.batchBox.querySelector(".bp-current").textContent=snap.current?("正在安装："+snap.current):("已完成 "+snap.done+" / "+snap.total);
      ui.installAll.textContent="安装中 "+Math.min(snap.done+1,snap.total)+" / "+snap.total;
    }else{
      ui.batchBox.hidden=true;
      if(!state.busy)ui.installAll.textContent="一键安装全部未安装视频源";
    }
  }
  function applyBatchSnapshot(){
    var snap=BatchSourceInstall.snapshot();
    Object.keys(snap.installed||{}).forEach(function(id){
      var ver=snap.installed[id]&&snap.installed[id].version;
      state.items.forEach(function(m){if(m.id===id){m.installed=true;if(ver)m.installedVersion=ver;m.hasUpdate=false;m.needsDowngrade=false;m.versionMismatch=false;delete state.errors[m.id];}});
    });
    Object.keys(snap.errors||{}).forEach(function(id){if(snap.errors[id])state.errors[id]=snap.errors[id];});
    if(state.ui)updateBatchUI();
  }
  BatchSourceInstall.subscribe(content,function(ev){
    if(!active())return;
    if(ev.type==="item")applyBatchSnapshot();
    else if(ev.type==="start"||ev.type==="progress"){if(state.ui)updateBatchUI();}
    else if(ev.type==="complete"){state.busy=false;applyBatchSnapshot();if(active())render();}
  });
  call("index.list", {force:true}).then(function (items) {
    if(!active())return;
    state.items = items || [];
    applyBatchSnapshot();
    render();
  }).catch(function (e) {
    if(!active())return;
    content.innerHTML = "";
    content.appendChild(errorView("仓库加载失败：" + e.message, function () { renderOnline(content, sh); }));
  });
  function render() {
    if(!active())return;
    content.innerHTML = "";
    var bar = el('<div class="searchbar" style="margin-bottom:10px">' + icon("search") + '<input placeholder="搜索仓库…"></div>');
    var search=bar.querySelector("input");search.value=state.q;search.addEventListener("input", function () { state.q = this.value; renderList(); });
    content.appendChild(bar);
    var warnings=state.items[0]&&state.items[0].repositoryWarnings;
    if(Array.isArray(warnings)&&warnings.length){var note=el('<details class="repo-index-warning"><summary></summary><div></div></details>');note.querySelector("summary").textContent="仓库存在异常或重复条目，已筛选；正常模块可继续安装";note.querySelector("div").textContent=warnings.join("\n");content.appendChild(note);}
    var refresh=el('<button class="btn btn-sm" style="margin:0 0 10px;width:100%">刷新在线仓库</button>');
    refresh.disabled=state.busy||BatchSourceInstall.running;refresh.onclick=function(){if(!state.busy&&!BatchSourceInstall.running)renderOnline(content,sh);};content.appendChild(refresh);
    var installAll = el('<button class="btn btn-primary" style="width:100%;margin:0 0 12px">一键安装全部未安装视频源</button>');
    content.appendChild(installAll);installAll.disabled=state.busy||BatchSourceInstall.running;
    var batchBox=el('<div class="batch-progress" hidden><div class="batch-progress-head"><span>批量安装进度</span><b class="bp-count">0 / 0</b></div><div class="batch-progress-track"><i></i></div><div class="bp-current"></div></div>');
    content.appendChild(batchBox);
    installAll.onclick = function () {
      if(state.busy||BatchSourceInstall.running)return;
      var pending = state.items.filter(function (m) { return !m.installed; });
      if (!pending.length) { toast("全部视频源已安装"); return; }
      confirmDlg({ title: "批量安装视频源", body: "将安装 " + pending.length + " 个未安装模块（包含仓库标注的限制级模块）。仅安装你信任且有权访问的站源。", okText: "开始安装" }).then(function (ok) {
        if (!ok || !active() || state.busy || BatchSourceInstall.running) return;
        BatchSourceInstall.start(pending.map(function(m){return {id:m.id,name:m.name||m.id,version:m.version};}));
      });
    };
    var listBox = el("<div></div>");
    content.appendChild(listBox);
    state.ui={installAll:installAll,refresh:refresh,batchBox:batchBox,listBox:listBox};
    function renderList() {
      listBox.innerHTML = "";
      var items = state.items.filter(function (m) {
        if (!state.q) return true;
        var q = state.q.toLowerCase();
        return String(m.name || "").toLowerCase().indexOf(q) >= 0 || String(m.id).indexOf(q) >= 0 || String(m.description || "").toLowerCase().indexOf(q) >= 0;
      });
      if (!items.length) { listBox.innerHTML = emptyView("没有匹配的模块", "search"); return; }
      items.forEach(function (m) {
        var btnLabel = m.needsDowngrade ? "按索引重装" : (m.hasUpdate ? "更新" : (m.installed ? "重装" : "安装"));
        var row = el('<div class="store-item">' +
          '<div class="store-icon">' + esc(String(m.name || "?").charAt(0)) + "</div>" +
          '<div class="store-body"><div class="store-name">' + esc(m.name) +
          (m.adult ? '<span class="badge badge-adult">限制级</span>' : "") +
          (m.needsDowngrade ? '<span class="badge badge-update">版本不一致</span>' : (m.hasUpdate ? '<span class="badge badge-update">新版 ' + esc(m.version) + "</span>" : "")) + "</div>" +
          '<div class="store-desc">' + esc(m.description || "") + "</div>" +
          '<div class="store-ver">v' + esc(m.version) + (m.installed ? " · 已装 v" + esc(m.installedVersion) : "") + "</div></div>" +
          '<button class="btn btn-sm ' + (m.installed && !m.hasUpdate ? "" : "btn-primary") + '"' +
          (state.busy||BatchSourceInstall.running ? " disabled" : "") + ">" + btnLabel + "</button></div>");
        var btn = row.querySelector("button");
        btn.onclick = function () {
          if(state.busy||BatchSourceInstall.running)return;
          var updating=m.hasUpdate, reinstall=m.installed && !updating;
          function start(){
          if(!active()||state.busy||BatchSourceInstall.running)return;
          state.busy=true;btn.disabled=true;refresh.disabled=true;installAll.disabled=true;
          listBox.querySelectorAll("button").forEach(function(b){b.disabled=true;});
          btn.textContent = updating ? "更新中…" : "安装中…";
          function done(result){
            m.installed=true;m.installedVersion=result.version;m.hasUpdate=false;m.needsDowngrade=false;m.versionMismatch=false;
            delete state.errors[m.id];
            invalidateSourceHome();state.busy=false;
            if(active()){render();toast((reinstall?"已重装 ":updating?"已更新 ":"已安装 ")+m.name+" v"+result.version);}
          }
          function fail(e){state.errors[m.id]=e.message;state.busy=false;if(active()){render();toast("安装失败，请查看该模块下方原因");}}
          call(reinstall?"modules.reinstallIndex":"modules.installIndex",{id:m.id,version:m.version}).then(done).catch(fail);
          }
          if(reinstall)confirmDlg({title:"按仓库版本重新安装",body:"「"+m.name+"」当前 v"+m.installedVersion+"，目标 v"+m.version+"。将重新下载并校验清单和规则；仅校验成功才替换原文件，保留历史、收藏及启用状态。",okText:"确认重装"}).then(function(ok){if(ok)start();});
          else start();
        };
        listBox.appendChild(row);
        if(m.needsDowngrade&&!state.errors[m.id]){var mismatch=el('<div class="repo-install-note" role="status"></div>');mismatch.textContent="本机 v"+m.installedVersion+" 与仓库 v"+m.version+" 不一致，可确认重装仓库版本。";listBox.appendChild(mismatch);}
        if(state.errors[m.id]){var note=el('<div class="repo-install-note" role="status"></div>');note.textContent=state.errors[m.id];listBox.appendChild(note);}
      });
    }
    renderList();
    updateBatchUI();
  }
}

function identifyModulePair(files){
 if(!Array.isArray(files)||files.length!==2)throw Error("请一次选择恰好两个文件");
 function manifest(f){try{var m=JSON.parse(String(f.text||"").replace(/^\uFEFF/,""));return m&&typeof m==="object"&&!Array.isArray(m)&&typeof m.id==="string"&&typeof m.version==="string";}catch(_){return false;}}
 var flags=files.map(manifest);if(flags[0]===flags[1])throw Error("必须包含一个有效模块清单和一个 JS 规则文件");
 var mf=files[flags[0]?0:1],js=files[flags[0]?1:0],main=String(js.text||"").replace(/^\uFEFF/,"").trim();if(!main||!/(module\s*\.\s*exports|exports\s*[.\[]|function\b|=>|\b(?:const|let|var)\b)/.test(main))throw Error("未识别到 JavaScript 规则内容");
 return {manifest:String(mf.text).replace(/^\uFEFF/,""),main:main};
}
function renderFile(content, sh) {
  content.innerHTML =
    '<div class="hint" style="margin-bottom:12px">支持模块 zip 包（内含 manifest.json 与 main.js），或一次选择两个任意文件名的清单及 JS 规则。</div>' +
    '<button class="btn btn-block btn-primary" id="zip">' + icon("folder") + "选择 zip 模块包</button>" +
    '<div style="height:10px"></div>' +
    '<button class="btn btn-block" id="pair">' + icon("folder") + "同时选择两个模块文件</button>";
  var folder=el('<button class="btn btn-block" style="margin:10px 0">'+icon("folder")+' 多选文件夹导入</button>');content.appendChild(folder);
  var hint=el('<p class="hint">Android：先选择包含模块的父文件夹，再勾选需要导入的子文件夹。Windows：直接多选模块文件夹。</p>');content.appendChild(hint);
  function nativeImport(method){call(method).then(function(){sh.close();}).catch(function(e){toast(e.message);});}
  content.querySelector("#zip").textContent="多选 ZIP 模块包";
  content.querySelector("#zip").onclick=function(){nativeImport("device.importModuleZips");};folder.onclick=function(){nativeImport("device.importModuleFolders");};
  content.querySelector("#pair").onclick = function () {
    pickFile(isDesktop()?".json,.js":"*/*",true,{kind:"modulePair"}).then(function (f) {
      var pair=identifyModulePair(f.files);
      return call("modules.installFiles", pair);
    }).then(function (r) {
      toast("已安装 " + (r.name || r.id));
      HomeCache.cats = null; HomeCache.data = {}; invalidateSourceHome();
      sh.close();
      if (Router.current && Router.current.page === "sources") Pages.sources(document.getElementById("page")); else if (typeof load === "function") load();
    }).catch(function (e) { if (e.message !== "已取消") toast("安装失败：" + e.message); });
  };
}

function renderManual(content, sh) {
  content.innerHTML =
    '<div class="form-label">从地址安装（独立 JSON / ZIP / manifest.json / 目录）</div>' +
    '<input class="text-input" id="url" placeholder="https://…/module.json 或模块 ZIP 链接">' +
    '<div style="height:8px"></div>' +
    '<button class="btn btn-primary btn-block" id="go-url">从地址安装</button>' +
    '<div class="divider" style="margin:16px 0"></div>' +
    '<div class="form-label">粘贴安装：manifest.json 内容</div>' +
    '<textarea class="text-input" id="mf" placeholder=\'{"id":"…","name":"…","version":"1.0.0","runtime":"js","api":1,…}\'></textarea>' +
    '<div class="form-label">main.js 内容</div>' +
    '<textarea class="text-input" id="mj" placeholder="module.exports = { … }" style="min-height:120px"></textarea>' +
    '<div style="height:8px"></div>' +
    '<button class="btn btn-block" id="go-paste">粘贴安装</button>' +
    '<div class="hint">仅安装可信来源的模块。模块代码将在本机执行并访问其声明的域名。</div>';
  function afterInstall(r) {
    toast("已安装 " + (r.name || r.id));
    HomeCache.cats = null; HomeCache.data = {}; invalidateSourceHome();
    sh.close();
    if (Router.current && Router.current.page === "sources") Pages.sources(document.getElementById("page"));
  }
  content.querySelector("#go-url").onclick = function () {
    var url = content.querySelector("#url").value.trim();
    if (!url) { toast("请输入地址"); return; }
    toast("正在安装…", 1500);
    call("modules.installUrl", { url: url }).then(afterInstall).catch(function (e) { toast("安装失败：" + e.message); });
  };
  content.querySelector("#go-paste").onclick = function () {
    var mf = content.querySelector("#mf").value.trim();
    var mj = content.querySelector("#mj").value.trim();
    if (!mf || !mj) { toast("请填写 manifest 与 main.js"); return; }
    call("modules.installFiles", { manifest: mf, main: mj }).then(afterInstall).catch(function (e) { toast("安装失败：" + e.message); });
  };
}

/* ================= TVBOX ADD HELPERS / SOURCE BADGE ================= */
function srcBadgeHtml(m) {
  if (!m) return "";
  var tv = m.badge === "TVBOX" || m.sourceType === "tvbox" || (window.TvBox && TvBox.isTvBoxSource(m.id));
  var label = tv ? "TVBOX" : "优幕";
  return '<span class="src-badge ' + (tv ? "tvbox" : "youmu") + '">' + label + "</span>";
}
function tvboxAfterAdd(sh, link, done) {
  sh.close();
  HomeCache.cats = null; HomeCache.data = {};
  if (window.invalidateSourceHome) invalidateSourceHome();
  toast("已添加 TVBOX 视频源，开启整仓开关或点击子源即可使用");
  if (link && window.__sourceFocusLink) { try { window.__sourceFocusLink(link.id); } catch (_) {} }
  if (typeof done === "function") done();
}
function renderTvBoxUrl(content, sh, done) {
  content.innerHTML =
    '<div class="hint" style="margin-bottom:12px">手动输入 TVBOX / 影视仓 JSON 配置链接（支持 sites 配置或 urls 影视仓索引），添加后会读取其中的站点并显示在视频源列表。</div>' +
    '<div class="form-label">名称（可选）</div>' +
    '<input class="text-input" id="tb-name" placeholder="例如：我的影视仓">' +
    '<div class="form-label">TVBOX / 影视仓配置链接</div>' +
    '<div class="hint" style="margin-bottom:6px">快捷填入已适配测试源（填入后可点添加读取）：</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
    '<button type="button" class="btn btn-sm tb-preset-fill" data-name="奥唔影视" data-url="https://9763.kstore.vip/aowu.json">填入奥唔影视源</button>' +
    '<button type="button" class="btn btn-sm tb-preset-fill" data-name="Gege影视" data-url="https://cnb.cool/xiaomi666888/devcontainer/-/git/raw/main/gege.json">填入 Gege 源</button></div>' +
    '<input class="text-input" id="tb-url" placeholder="https://…/影视仓.json">' +
    '<div style="height:10px"></div>' +
    '<button class="btn btn-primary btn-block" id="tb-add">' + icon("plus") + "添加并读取站点</button>" +
    '<div class="hint" style="margin-top:8px">影视仓索引链接会展开其中全部线路；单个影视仓配置会列出所有可用站点。</div>';
  content.querySelectorAll(".tb-preset-fill").forEach(function (pb) {
    pb.onclick = function () {
      content.querySelector("#tb-url").value = pb.getAttribute("data-url") || "";
      content.querySelector("#tb-name").value = pb.getAttribute("data-name") || "";
      toast("已填入，点击「添加并读取站点」导入");
    };
  });
  var btn = content.querySelector("#tb-add");
  btn.onclick = function () {
    var url = content.querySelector("#tb-url").value.trim(), name = content.querySelector("#tb-name").value.trim();
    if (!url) { toast("请输入配置链接"); return; }
    if (!/^https?:\/\//i.test(url)) { toast("请输入以 http:// 或 https:// 开头的链接"); return; }
    btn.disabled = true; btn.textContent = "正在读取…";
    TvBox.addCustomLink(name, url).then(function (link) {
      tvboxAfterAdd(sh, link, done);
    }).catch(function (e) { btn.disabled = false; btn.innerHTML = icon("plus") + "添加并读取站点"; toast("添加失败：" + e.message); });
  };
}
function renderTvBoxFile(content, sh, done) {
  content.innerHTML =
    '<div class="hint" style="margin-bottom:12px">从本地文件导入 TVBOX / 影视仓 JSON 配置（支持 sites 站点配置或 urls 索引文件），也可直接粘贴 JSON 内容。</div>' +
    '<button class="btn btn-primary btn-block" id="tb-pick">' + icon("folder") + "选择本地 JSON / 文本文件</button>" +
    '<div class="divider" style="margin:14px 0"></div>' +
    '<div class="form-label">或粘贴 TVBOX JSON 内容</div>' +
    '<textarea class="text-input" id="tb-json" placeholder=\'{"sites":[…]}\' style="min-height:150px;font-family:monospace"></textarea>' +
    '<div style="height:10px"></div>' +
    '<button class="btn btn-block" id="tb-add-paste">' + icon("plus") + "添加粘贴的 TVBOX 配置</button>";
  var pickBtn = content.querySelector("#tb-pick");
  async function add(text, name) {
    if (!text || !String(text).trim()) throw Error("配置内容为空");
    return TvBox.addCustomLink(name || "", "", text);
  }
  pickBtn.onclick = function () {
    pickFile(".json,.txt,application/json,text/plain", false, { kind: "tvboxConfig" }).then(function (f) {
      var file = (f && f.files && f.files[0]) || (f && (f.text != null || f.base64 != null) ? f : null);
      if (!file) throw Error("未选择文件");
      pickBtn.disabled = true; pickBtn.textContent = "正在读取…";
      var txt = file.text;
      if (txt == null && file.base64) { try { txt = decodeURIComponent(escape(atob(file.base64))); } catch (_) { txt = atob(file.base64); } }
      return add(txt, String(file.name || "本地 TVBOX 源").replace(/\.[^.]+$/, ""));
    }).then(function (link) {
      tvboxAfterAdd(sh, link, done);
    }).catch(function (e) {
      pickBtn.disabled = false; pickBtn.innerHTML = icon("folder") + "选择本地 JSON / 文本文件";
      if (e && e.message && e.message !== "已取消") toast("导入失败：" + e.message);
    });
  };
  var pasteBtn = content.querySelector("#tb-add-paste");
  pasteBtn.onclick = function () {
    var txt = content.querySelector("#tb-json").value.trim();
    if (!txt) { toast("请粘贴 TVBOX JSON 配置"); return; }
    pasteBtn.disabled = true; pasteBtn.textContent = "正在解析…";
    add(txt, "").then(function (link) { tvboxAfterAdd(sh, link, done); }).catch(function (e) { pasteBtn.disabled = false; pasteBtn.innerHTML = icon("plus") + "添加粘贴的 TVBOX 配置"; toast("添加失败：" + e.message); });
  };
}

/* ================= PLAYBACK SETTINGS ================= */
Pages.playback = function (root) {
  root.classList.add("playback-settings-v7");
  root.innerHTML = '<div class="topbar"><button class="icon-btn" id="back">' + icon("back") +
    '</button><span class="topbar-title">播放设置</span></div><div id="groups"></div>';
  root.querySelector("#back").onclick = function () { Router.back(); };
  var g = root.querySelector("#groups");
  function group(title) { var x = el('<div class="set-group"><div class="set-group-title">' + title + "</div></div>"); g.appendChild(x); return x; }
  function pick(label, key, def, options, sub) {
    var cur = Settings.get(key, def);
    var curLabel = (options.filter(function (o) { return String(o.v) === String(cur); })[0] || {}).label || cur;
    var item = setItem({
      label: label, sub: sub, value: curLabel, arrow: true,
      onClick: function () {
        chooseSheet(label, options, cur, function (v) {
          Settings.set(key, v);
          if (key === "aspect" && window.Player && Player.active && Player.st && Player.st.applyAspectLive) { Player.st.applyAspectLive(v); toast("画面比例已实时应用"); }
          else if ((key === "windowsKernel" || key === "decoderMode") && window.Player && Player.active && Player.st && Player.st.reloadWindowsKernel) { Player.st.reloadWindowsKernel(); }
          Pages.playback(root);
        });
      }
    });
    return item;
  }

  var g1 = group("播放");
  appendPlayerDisplaySettings(g1);
  g1.appendChild(setItem({label:"进度画面预览",sub:"拖动进度条时显示时间与可用视频帧",control:makeSwitch("seekPreview",false)}));
  g1.appendChild(pick("默认倍速", "defaultSpeed", 1, [0.5, 0.75, 1, 1.25, 1.5, 2, 3].map(function (v) { return { v: v, label: v + "x" }; })));
  g1.appendChild(pick("长按倍速", "longPressSpeed", 2, [1.5, 2, 2.5, 3, 4].map(function (v) { return { v: v, label: v + "x" }; }), "长按画面临时加速，松开恢复"));
  g1.appendChild(setItem({ label: "自动连播", sub: "播完自动播放下一集", control: makeSwitch("autoNext", true) }));
  g1.appendChild(setItem({ label: "播放时保持亮屏", control: makeSwitch("keepScreenOn", true) }));
  g1.appendChild(setItem({ label: "打开播放器自动全屏", sub: isDesktop() ? "桌面端默认窗口内播放" : "手机端进入播放页即横屏全屏", control: makeSwitch("autoFullscreen", false) }));
  g1.appendChild(pick("默认画面比例", "aspect", "contain", [
    { v: "contain", label: "适应" }, { v: "cover", label: "填充裁剪" }, { v: "fill", label: "拉伸" },
    { v: "169", label: "16:9" }, { v: "43", label: "4:3" }
  ]));
  g1.appendChild(pick("默认定时关闭", "sleepTimerDefault", 0, [
    { v: 0, label: "不开启" }, { v: 15, label: "15 分钟" }, { v: 30, label: "30 分钟" },
    { v: 60, label: "60 分钟" }, { v: 90, label: "90 分钟" }
  ]));

  var g2 = group("手势");
  g2.appendChild(sliderBlock("手势提示不透明度", "gestureHudOpacity", 72, 15, 100, 1, function(v){return v+"%";}));
  g2.appendChild(setItem({ label: "左右滑动调节进度", control: makeSwitch("gestureSeek", true) }));
  g2.appendChild(setItem({ label: "左侧上下滑调节亮度", control: makeSwitch("gestureBrightness", true) }));
  g2.appendChild(setItem({ label: "右侧上下滑调节音量", control: makeSwitch("gestureVolume", true) }));
  g2.appendChild(setItem({ label: "双击两侧快进/快退 10 秒", control: makeSwitch("doubleTapSeek", true) }));
  g2.appendChild(setItem({ label: "长按倍速", control: makeSwitch("longPressSpeedOn", true) }));

  var g3 = group("片头片尾");
  if(isDesktop())g3.appendChild(sliderBlock("播放器菜单透明度", "playerMenuOpacity", 94, 35, 100, 1, function(v){return v+"%";}));
  g3.appendChild(el('<div class="set-item"><div class="set-body"><div class="set-label">默认跳过片头片尾</div><div class="set-sub">0 秒表示关闭；适用于没有单独设置的影视。直播不执行跳过。</div></div></div>'));
  g3.appendChild(sliderBlock("默认片头", "skipDefaultV2:intro", 0, 0, 180, 1, function(v){return v+" 秒";}));
  g3.appendChild(sliderBlock("默认片尾", "skipDefaultV2:outro", 0, 0, 180, 1, function(v){return v+" 秒";}));
  g3.appendChild(setItem({label:"管理单部影视片头片尾",sub:"从历史、收藏或已有设置中选择影视，独立修改或恢复默认",onClick:function(){editStoredSkips();}}));

  var g4 = group("解码");
  var quality=group("画质");
  if(!isDesktop()){
    g4.appendChild(pick("播放内核","playerEngine","exo",[{v:"web",label:"WebView"},{v:"exo",label:"原生 ExoPlayer"},{v:"ijk",label:"ijkplayer",sub:"轻量裁剪内核 · 仅 ARM 双 ABI，占用更小"}]));
    g4.appendChild(pick("视频渲染视图","renderView","texture",[{v:"texture",label:"TextureView",sub:"支持画质滤镜、锐化与拖动预览帧"},{v:"surface",label:"SurfaceView",sub:"性能优先、更省电；不支持画质滤镜与进度帧预览"}],"对 ExoPlayer 与 ijkplayer 原生播放生效"));
    g4.appendChild(pick("原生解码方式","decoderMode","software",[{v:"auto",label:"自动"},{v:"hardware",label:"硬件"},{v:"software",label:"软件"}],"ExoPlayer 自动兼容回退；ijkplayer 自动/硬件使用 MediaCodec，软件使用 FFmpeg"));
    g4.appendChild(setItem({label:"ijk 缓存",sub:"仅 ijkplayer 内核生效；点播 HTTP 流缓存到本地，单文件上限 512 MB，HLS/直播不缓存",control:makeSwitch("ijkCache",false)}));
    g4.appendChild(setItem({label:"WebView 掉帧自动保护",sub:"持续大量丢帧时尝试原生内核，不改变默认内核设置",control:makeSwitch("webviewSmoothFallback",true)}));
    g1.appendChild(setItem({label:"后台画中画",sub:"系统支持时离开应用进入画中画",control:makeSwitch("backgroundPip",false)}));
  }else {if(App.platform==="windows")g4.appendChild(windowsKernelPanel(function(){if(window.Player&&Player.active&&Player.st&&!Player.st.destroyed)Player.st.reloadWindowsKernel();}));else g4.appendChild(setItem({label:"播放内核",sub:"系统自动解码",value:"WebView2"}));g1.appendChild(setItem({label:"最小化时小窗播放",control:makeSwitch("backgroundPip",false)}));}
  if(preferredPlayerEngine()==="web"){
  var a4kOn = makeSwitch("anime4k", false, function () { Pages.playback(root); });
  quality.appendChild(setItem({ label: "画质增强 · Anime4K-lite", sub: "视频帧边缘增强（非官方算法；移动端自动模式不回退至高负载 CPU）", control: a4kOn }));
  if (Settings.get("anime4k", false)) {
    quality.appendChild(pick("Anime4K 模式", "anime4kMode", "A", [
      { v: "A", label: "Mode A", sub: "快速，适合 1080P → 更高分辨率" },
      { v: "B", label: "Mode B", sub: "均衡，修复压缩损失" },
      { v: "C", label: "Mode C", sub: "高质量，更强线条重建" }
    ]));
    quality.appendChild(pick("Anime4K 档位", "anime4kLevel", 2, [
      { v: 1, label: "低", sub: "性能优先" }, { v: 2, label: "中", sub: "均衡" }, { v: 3, label: "高", sub: "画质优先" }
    ]));
  }

  }
  var effects=group("超分与颜色");effects.appendChild(effectControls(null,preferredPlayerEngine()));
  var g5 = group("网络");
  g5.appendChild(setItem({ label: "本地媒体代理", value: "始终开启", sub: "统一转发媒体请求与 HLS 播放列表" }));
  g5.appendChild(setItem({ label: "失败时自动切换线路", control: makeSwitch("autoLine", true) }));
  var tabs=categoryPanels(g,[{name:"播放",nodes:[g1,g3]},{name:"手势",nodes:[g2]},{name:"解码",nodes:[g4]},{name:"音效",nodes:[effects.querySelector(".effect-audio")]},{name:"画质",nodes:[quality,effects]},{name:"网络",nodes:[g5]}].filter(function(x){return x.nodes.every(Boolean);}),root.__playbackTab);
  g.__categoryChanged=function(name){root.__playbackTab=name;};root.insertBefore(tabs,g);root.classList.add("categorized-settings","playback-settings-v8");
};

// Both settings surfaces use the same preferences and controls. Only commit slider values on change.
function danmakuAreaValue(){var v=Number(Settings.get("danmakuArea",.75));if(!Number.isFinite(v))v=.75;if(v>1)v/=100;return Math.min(1,Math.max(.1,v));}
function danmakuControls(onChange) {
  var body=el('<div class="dm-controls"></div>');
  function changed(key,value,save){Settings.data[key]=value;if(save)Settings.set(key,value);if(onChange)onChange(key,value);}
  function toggle(label,key,def){var row=el('<div class="ps-row"><span class="lbl">'+esc(label)+'</span><button type="button" class="switch" role="switch" aria-label="'+esc(label)+'"></button></div>'),b=row.lastChild;function draw(){var on=!!Settings.get(key,def);b.classList.toggle("on",on);b.setAttribute("aria-checked",String(on));}draw();b.onclick=function(){changed(key,!Settings.get(key,def),true);draw();};body.appendChild(row);}
  toggle("显示弹幕","danmakuOn",true);
  var types=el('<div class="dm-types"><strong>弹幕显示类型</strong><div class="dm-type-grid"></div></div>');
  [["danmakuScroll","滚动弹幕","M3 6h11 M7 12h14 M3 18h9",true],["danmakuTop","顶部弹幕","M4 6h16 M8 10h8",true],["danmakuBottom","底部弹幕","M4 18h16 M8 14h8",false]].forEach(function(v){var b=el('<button type="button" class="dm-type"><span class="dm-type-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="'+v[2]+'"/></svg></span><span>'+v[1]+'</span></button>');function draw(){var on=!!Settings.get(v[0],v[3]);b.classList.toggle("active",on);b.setAttribute("aria-pressed",String(on));}draw();b.onclick=function(){changed(v[0],!Settings.get(v[0],v[3]),true);draw();};types.lastChild.appendChild(b);});body.appendChild(types);
  toggle("使用弹幕原始颜色","danmakuColor",true);toggle("描边","danmakuStroke",true);
  function range(label,key,def,min,max,step,fmt){var r=el('<label class="set-slider dm-slider"><span class="lbl"><span>'+esc(label)+'</span><span class="v"></span></span><input type="range" min="'+min+'" max="'+max+'" step="'+step+'"></label>'),i=r.querySelector("input"),v=r.querySelector(".v");i.value=key==="danmakuArea"?danmakuAreaValue():Number(Settings.get(key,def));function draw(){v.textContent=fmt(Number(i.value));}draw();i.oninput=function(){draw();changed(key,Number(i.value),false);};i.onchange=function(){draw();changed(key,Number(i.value),true);};body.appendChild(r);}
  var effectButton=el('<button type="button" class="ps-row dm-effect-trigger"><span class="lbl">弹幕滚动效果动画</span><span class="dm-effect-current"></span>'+icon("chevRight")+'</button>');function refreshEffect(){effectButton.querySelector('.dm-effect-current').textContent=danmakuEffect(Settings.get("danmakuEffect","classic")).name;}refreshEffect();body.appendChild(effectButton);
  effectButton.onclick=function(){var panel=el('<div class="dm-effect-settings"><div class="dm-effect-preview" aria-label="滚动动画预览"></div><label class="dm-effect-strength"><span>当前效果强度</span><output></output><input type="range" min="0" max="100" step="5"></label><button type="button" class="btn btn-sm dm-effect-reset">恢复当前效果默认强度</button></div>'),preview=panel.firstChild,slider=panel.querySelector('input'),output=panel.querySelector('output');function id(){return danmakuEffect(Settings.get('danmakuEffect','classic')).id;}function redraw(){refreshEffect();list.refresh();slider.value=String(Math.round(danmakuEffectStrength(id())*100));output.textContent=slider.value+'%';danmakuEffectPreview(preview,id());}var list=danmakuEffectOptions(function(v){changed('danmakuEffect',v,true);redraw();});panel.appendChild(list);function strength(save){var all=Object.assign({},Settings.get('danmakuEffectStrengths',{}));all[id()]=Number(slider.value)/100;changed('danmakuEffectStrengths',all,save);output.textContent=slider.value+'%';danmakuEffectPreview(preview,id());}slider.oninput=function(){strength(false);};slider.onchange=function(){strength(true);};panel.querySelector('.dm-effect-reset').onclick=function(){slider.value=String(Math.round(danmakuDefaultStrength(id())*100));strength(true);};sheet({title:'弹幕滚动效果动画',body:panel,unanchored:true,forceRight:document.body.classList.contains("fullscreen-player"),onClose:function(){(preview.__dmPreview||[]).forEach(function(a){a.cancel();});}});redraw();};
  range("顶部留白","danmakuTopMargin",12,0,40,2,function(v){return v+"px";});
  range("字号","danmakuFont",22,14,36,1,function(v){return v+"px";});
  range("字体粗细","danmakuWeight",600,100,900,100,String);
  range("字体描边","danmakuStrokeWidth",1.5,0,3,.5,function(v){return v+"px";});
  range("滚动速度","danmakuSpeed",1,.5,2,.1,function(v){return v.toFixed(1)+"x";});
  range("不透明度","danmakuOpacity",100,10,100,5,function(v){return v+"%";});
  range("显示区域","danmakuArea",.75,.1,1,.05,function(v){return Math.round(v*100)+"%";});
  var area=body.querySelector(".dm-slider:last-of-type input"),preview=el('<div class="dm-area-preview" aria-label="弹幕覆盖范围示意"><div class="dm-area-band"><span></span></div></div>');
  function showArea(){var percent=Math.round(Number(area.value)*100);preview.firstChild.style.height=percent+"%";preview.querySelector("span").textContent=percent+"%";}area.addEventListener("input",showArea);showArea();body.appendChild(preview);
  body.appendChild(el('<div class="ps-note">从实际视频画面顶部计算覆盖范围。弹幕较少时，顶部弹幕的位置可能不变；底部弹幕和可用轨道随区域变化。</div>'));return body;
}
Pages.danmakuSettings = function (root) {
  root.innerHTML = '<div class="topbar"><button class="icon-btn" id="back">' + icon("back") + '</button><span class="topbar-title">弹幕设置</span></div><div id="groups"></div>';
  root.querySelector("#back").onclick = function () { Router.back(); };
  var g=el('<div class="set-group"></div>');g.appendChild(danmakuControls());root.querySelector("#groups").appendChild(g);
};

/* ================= ACCOUNT / LOGIN ================= */
function openAccountSheet(source) {
  var sh = sheet({ title: "视频源账号", center: true, body: '<div class="acct"></div>' });
  var box = sh.body.querySelector(".acct");
  var mode = "login";

  function renderStatus() {
    box.innerHTML = '<div class="sk sk-line" style="width:60%"></div><div class="sk sk-line" style="width:40%"></div>';
    call("source.account", { source: source, command: "" }).then(function (st) {
      if (!st || st.supported === false) {
        box.innerHTML = emptyView("该视频源不支持账号登录", "info");
        return;
      }
      if (st.loggedIn) {
        box.innerHTML = '<div class="acct-status">' + icon("unlock") +
          '<div><div class="acct-name">已登录：' + esc(st.name || "账号") + '</div>' +
          '<div class="set-sub">登录凭证由视频源模块保存在本地</div></div></div>' +
          '<button class="btn btn-danger" id="acct-logout" style="width:100%;margin-top:14px">退出登录</button>';
        box.querySelector("#acct-logout").onclick = function () {
          call("source.account", { source: source, command: "logout" }).then(function () {
            toast("已退出登录"); renderStatus();
          }).catch(function (e) { toast(e.message); });
        };
      } else {
        renderForm(st);
      }
    }).catch(function (e) {
      box.innerHTML = "";
      box.appendChild(errorView(e.message, renderStatus));
    });
  }

  function renderForm(st) {
    var requiresSlider = st.captcha === "slider";
    var capType=String(st.captcha&&typeof st.captcha==="object"?st.captcha.type||"":st.captcha||"").toLowerCase();
    var requiresImage=!requiresSlider&&(/image|picture|graphic|text|code/.test(capType)||Array.isArray(st.fields)&&st.fields.some(function(f){return /captcha|verify.?code|vcode|验证码/i.test(String(f.key)+" "+String(f.label));}));
    var fields = (mode === "login" && Array.isArray(st.fields) && st.fields.length) ? st.fields : [
      {key:"identifier",label:mode === "login" ? "用户名或邮箱" : "游客标识",required:true},
      {key:"password",label:"密码",type:"password",required:true}
    ];
    box.innerHTML =
      '<div class="acct-tabs"'+(requiresImage?' hidden':'')+'><button class="chip' + (mode === "login" ? " on" : "") + '" data-m="login">登录</button>' +
      (st && st.guest ? '<button class="chip' + (mode === "register" ? " on" : "") + '" data-m="register">注册游客账号</button>' : "") +
      "</div>" +
      (st.hint ? '<div class="set-sub">' + esc(st.hint) + '</div>' : '') +
      (requiresImage?'<div id="captcha-zone" style="margin-top:10px"></div>':'')+fields.map(function (f,i) {
        var attrs = ' class="text-input" data-field="' + i + '" placeholder="' + esc(f.label || f.key) + '" style="margin-top:8px;width:100%"' + (f.maxLength > 0 ? ' maxlength="' + Number(f.maxLength) + '"' : '');
        return f.type === "multiline" ? '<textarea' + attrs + '></textarea>' : '<input type="' + (f.type === "password" ? "password" : f.type === "url" ? "url" : "text") + '"' + attrs + '>';
      }).join("") +
      (requiresImage?'':'<div id="captcha-zone" style="margin-top:10px"></div>') +
      '<button class="btn btn-primary" id="acct-go" style="margin-top:12px;width:100%">' + (requiresImage?"提交验证":mode === "login" ? "登录" : "注册并登录") + "</button>" +
      (st && st.registerUrl ? '<div class="set-sub" style="margin-top:8px">官网：' + esc(st.registerUrl) + "</div>" : "");
    var tabs = box.querySelectorAll("[data-m]");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () { mode = this.getAttribute("data-m"); renderForm(st); };
    }
    var zone = box.querySelector("#captcha-zone");
    var cap = null, track = null,capReady=false,capRequest=0;
    function imageAddress(value){
      if(!value)return "";if(typeof value==="object")value=value.url||value.address||value.data||value.base64||value.src||"";
      value=String(value).trim();if(/^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,/i.test(value))return value;
      if(/^[A-Za-z0-9+/]+={0,2}$/.test(value)&&value.length>80){var mime=value.startsWith("/9j/")?"jpeg":value.startsWith("R0lGOD")?"gif":value.startsWith("UklGR")?"webp":value.startsWith("Qk")?"bmp":"png";return "data:image/"+mime+";base64,"+value;}
      var url=px(value,coverBase(source,cap&&cap.referer||st.referer||""));
      if(url&&App.proxyBase&&url.indexOf(App.proxyBase+"/p?")===0)url+="&captchaNonce="+Date.now()+"-"+capRequest;return url;
    }
    function renderImageCaptcha(c){
      cap=typeof c==="string"?{image:c}:c||{};capReady=false;zone.replaceChildren();
      var value=cap.image||cap.imageUrl||cap.imageData||cap.imageBase64||cap.captchaImage||cap.captchaUrl||cap.captchaBase64||cap.codeImage||cap.img||cap.imgUrl||cap.imgBase64||cap.base64||cap.dataUrl||cap.url||cap.address||cap.data||cap.backgroundImage;
      var src=imageAddress(value);var refresh=el('<button type="button" class="btn btn-ghost btn-sm">刷新验证码</button>');refresh.onclick=loadCaptcha;
      if(!src){zone.appendChild(errorView("视频源未返回可显示的图形验证码",loadCaptcha));return;}
      var row=el('<div class="image-captcha-row"></div>'),img=document.createElement("img");img.alt="图形验证码";img.onload=function(){if(img.isConnected)capReady=true;};img.onerror=function(){if(!img.isConnected)return;capReady=false;zone.replaceChildren(errorView("验证码图片加载失败，请刷新",loadCaptcha));};row.append(img,refresh);zone.appendChild(row);img.src=src;
    }

    function loadCaptcha() {
      track = null;capReady=false;var request=++capRequest;
      zone.innerHTML = '<div class="sk" style="height:120px;border-radius:10px"></div>';
      call("source.account", { source: source, command: "captcha", input: { scene: mode } }).then(function (c) {
        if(request!==capRequest||!zone.isConnected)return;cap = c;if(requiresImage)renderImageCaptcha(c);else renderCaptcha(c);
      }).catch(function (e) {
        if(request!==capRequest||!zone.isConnected)return;zone.innerHTML = "";
        zone.appendChild(errorView("验证码加载失败：" + e.message, loadCaptcha));
      });
    }

    function renderCaptcha(c) {
      var wrapW = Math.min(320, box.clientWidth || 320);
      var scale = wrapW / c.backgroundWidth;
      var bgH = Math.round(c.backgroundHeight * scale);
      zone.innerHTML =
        '<div class="slider-cap" style="width:' + wrapW + "px;height:" + bgH + 'px">' +
        '<img class="sc-bg" src="' + esc(c.backgroundImage) + '" style="width:' + wrapW + "px;height:" + bgH + 'px" alt="">' +
        '<img class="sc-piece" src="' + esc(c.templateImage) + '" style="width:' + Math.round(c.templateWidth * scale) + "px;height:" + Math.round(c.templateHeight * scale) + 'px;left:0;top:0" alt="">' +
        "</div>" +
        '<div class="sc-track" style="width:' + wrapW + 'px"><div class="sc-knob">' + icon("chevRight") + '</div><span class="sc-hint">按住滑块拖动完成拼图</span></div>' +
        '<button class="btn btn-ghost btn-sm" id="cap-refresh" style="margin-top:6px">刷新验证码</button>';
      var piece = zone.querySelector(".sc-piece");
      var trackEl = zone.querySelector(".sc-track");
      var knob = zone.querySelector(".sc-knob");
      var maxX = Math.max(0, wrapW - Math.round(c.templateWidth * scale));
      var dragging = false, startX = 0, startTime = 0, points = [];
      function px2bg(x) { return Math.round(x / scale); }
      knob.addEventListener("pointerdown", function (e) {
        dragging = true; startX = e.clientX; startTime = Date.now();
        points = [{ type: "down", t: 0, x: 0, y: 0 }];
        trackEl.classList.remove("done");
        if (knob.setPointerCapture) knob.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      knob.addEventListener("pointermove", function (e) {
        if (!dragging) return;
        var dx = Math.max(0, Math.min(maxX, e.clientX - startX));
        piece.style.left = dx + "px";
        knob.style.transform = "translateX(" + dx + "px)";
        var t = Date.now() - startTime;
        if (t - points[points.length - 1].t >= 24) points.push({ type: "move", t: t, x: px2bg(dx), y: 0 });
      });
      function up(e) {
        if (!dragging) return;
        dragging = false;
        var dx = Math.max(0, Math.min(maxX, e.clientX - startX));
        var t = Date.now() - startTime;
        points.push({ type: "up", t: t, x: px2bg(dx), y: 0 });
        track = {
          bgImageWidth: c.backgroundWidth, bgImageHeight: c.backgroundHeight,
          templateImageWidth: c.templateWidth, templateImageHeight: c.templateHeight,
          startTime: startTime, stopTime: startTime + t, trackList: points
        };
        trackEl.classList.add("done");
        zone.querySelector(".sc-hint").textContent = "已拖动，可提交";
      }
      knob.addEventListener("pointerup", up);
      knob.addEventListener("pointercancel", function () { dragging = false; track = null; loadCaptcha(); });
      zone.querySelector("#cap-refresh").onclick = loadCaptcha;
    }
    if (requiresSlider||requiresImage){var initial=st.image||st.imageUrl||st.captchaImage||st.captchaUrl||st.imageBase64||(st.captcha&&typeof st.captcha==="object"&&(st.captcha.image||st.captcha.imageUrl||st.captcha.base64||st.captcha.data||st.captcha.url)&&st.captcha);if(requiresImage&&initial)renderImageCaptcha(typeof initial==="object"?initial:Object.assign({},st,{image:initial}));else loadCaptcha();}

    box.querySelector("#acct-go").onclick = function () {
      var payload = {};
      for (var i=0;i<fields.length;i++) {
        var f=fields[i], value=box.querySelector('[data-field="'+i+'"]').value;
        if (f.type !== "password") value=value.trim();
        if (f.required && !value) { toast("请输入" + (f.label || f.key)); return; }
        payload[f.key]=value;
      }
      if(requiresImage&&!capReady){toast("请先加载图形验证码");return;}
      if(requiresImage&&cap){if(cap.id!=null)payload.captchaId=cap.id;else if(cap.captchaId!=null)payload.captchaId=cap.captchaId;}
      if (requiresSlider && (!track || !cap)) { toast("请先完成滑块验证"); return; }
      if (requiresSlider) { payload.captchaId=cap.id; payload.track=track; }
      var btn = this;
      btn.disabled = true; btn.textContent = "提交中…";
      call("source.account", {
        source: source, command: mode,
        input: payload
      }).then(function (r) {
        if (r && (r.loggedIn||(requiresImage&&(r.verified===true||r.success===true||r.ok===true)))) {
          toast(requiresImage?"验证成功":mode === "login" ? "登录成功" : "注册成功，已登录");
          sh.close();
          HomeCache.cats = null;
          Events.fire("accountLoggedIn", {source:source});
        } else if (mode === "register" && r && r.registered) {
          toast("注册成功，请登录");
          mode = "login";
          renderStatus();
        } else { toast("登录未成功，请核对账号信息"); if (requiresSlider||requiresImage) loadCaptcha(); }
      }).catch(function (e) {
        toast(e.message);
        if (requiresSlider||requiresImage) loadCaptcha();
      }).then(function () {
        btn.disabled = false;
        btn.textContent = requiresImage?"提交验证":mode === "login" ? "登录" : "注册并登录";
      });
    };
  }
  renderStatus();
}

Events.on("loginRequired", function (d) {
  confirmDlg({
    title: "需要登录",
    body: d.message || "该视频源需要登录后才能继续",
    okText: "去登录",
    cancelText: "取消"
  }).then(function (ok) {
    if (ok) openAccountSheet(d.source || Settings.get("currentSource", ""));
  });
});

/* ================= UPDATE DIALOG ================= */
window.showUpdateDialog = function (updates) {
  var rows = updates.map(function (u) {
    return '<div class="update-row"><span class="nm">' + esc(u.name) + '</span>' +
      '<span class="vs">v' + esc(u.current) + " → v" + esc(u.latest) + "</span></div>";
  }).join("");
  confirmDlg({
    title: "发现 " + updates.length + " 个视频源可更新",
    html: rows,
    okText: "全部更新",
    cancelText: "暂不"
  }).then(function (ok) {
    if (!ok) return;
    toast("正在更新…", 1800);
    var chain = Promise.resolve();
    var failed = 0;
    updates.forEach(function (u) {
      chain = chain.then(function () {
        return call("modules.update", { id: u.id }).catch(function () { failed++; });
      });
    });
    chain.then(function () {
      invalidateSourceHome();
      toast(failed ? "更新完成，" + failed + " 个失败" : "全部更新完成");
    });
  });
};
Pages.shortcuts=function(root){
 root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><span class="topbar-title">快捷键设置</span></div><div class="set-group" id="shortcut-list"></div>';root.querySelector("#back").onclick=function(){Router.back();};var box=root.querySelector("#shortcut-list");
 function draw(){box.innerHTML='<div class="set-group-title">主快捷键 / 备用快捷键</div>';Object.keys(Shortcut.defaults).forEach(function(id){var row=el('<div class="shortcut-dual"><strong>'+Shortcut.names[id]+'</strong></div>');[1,2].forEach(function(slot){var v=slot===1?Shortcut.get(id):Settings.get("shortcut2:"+id,"");var b=el('<button class="btn btn-sm">'+esc(v?Shortcut.label(v):"未设置")+'</button>');b.onclick=function(){capture(id,slot);};row.appendChild(b);});box.appendChild(row);});}
 function capture(id,slot){var b=el('<div><div class="ps-note">按键盘键或在下方区域按鼠标键。支持修饰键组合；点击关闭取消。</div><div class="shortcut-capture" tabindex="0">在此按鼠标键</div><button class="btn btn-block">清除备用 / 恢复主键</button></div>');var zone=b.querySelector(".shortcut-capture"),note=b.querySelector(".ps-note"),key=slot===1?"shortcut:"+id:"shortcut2:"+id;function accept(e){e.preventDefault();e.stopImmediatePropagation();var k=Shortcut.code(e);if(!k||e.repeat)return;if(k.split("+").length>3){note.textContent="最多三个组合键";return;}var conflict=Object.keys(Shortcut.defaults).find(function(a){return a!==id&&Shortcut.matches(a,k)&&!((a==="forward"&&id==="boost")||(a==="boost"&&id==="forward"));});if(conflict){note.textContent="与 "+Shortcut.names[conflict]+" 冲突";return;}window.lastShortcutCapture=Date.now();Settings.set(key,k);sh.close();draw();}var sh=sheet({title:Shortcut.names[id]+(slot===1?" · 主键":" · 备用"),body:b,center:true,onClose:function(){document.removeEventListener("keydown",accept,true);}});document.addEventListener("keydown",accept,true);zone.onpointerdown=accept;zone.onmousedown=accept;zone.oncontextmenu=function(e){e.preventDefault();};b.querySelector("button").onclick=function(){Settings.set(key,slot===1?Shortcut.defaults[id]:"");sh.close();draw();};}
 draw();var reset=el('<button class="btn btn-block">恢复默认快捷键</button>');reset.onclick=function(){Object.keys(Shortcut.defaults).forEach(function(id){Settings.set("shortcut:"+id,Shortcut.defaults[id]);Settings.set("shortcut2:"+id,"");});draw();};root.appendChild(reset);
};

/* ================= CACHE CENTER ================= */
function cacheEpisodeSheet(source,drama,chapters,selectedIndex,preferredLine,collectionId){
  var b=el('<div class="cache-sheet-v4"><div class="cache-toolbar"><button class="btn btn-sm cache-sel-all" id="all" type="button">全选</button><button class="btn btn-primary btn-sm cache-submit" id="submit" type="button">加入缓存队列</button><div class="cache-sort-slot" id="sortSlot"></div></div><div class="cache-episodes"></div><div class="ps-note" style="margin-top:10px">仅缓存您有权保存的媒体；支持 MP4 与普通 HLS 点播。</div></div>');
  var list=b.querySelector(".cache-episodes");
  chapters.forEach(function(c,i){
    var labelTxt=c.currentEpisode&&String(c.title||"").length>24?("第 "+c.currentEpisode+" 集 · "+String(c.title).slice(0,18)+"…"):(c.title||"第 "+(i+1)+" 集");
    var r=el('<label class="cache-choice" title="'+esc(c.title||"")+'"><input type="checkbox" data-index="'+i+'"'+(i===selectedIndex?" checked":"")+'><span class="cache-choice-label">'+esc(labelTxt)+'</span><small class="cache-choice-state"></small></label>');
    list.appendChild(r);
  });
  var submitButton=b.querySelector("#submit"), allBtn=b.querySelector("#all");
  function syncAllState(){
    var boxes=Array.from(list.querySelectorAll("input:not(:disabled)"));
    var checked=boxes.filter(function(x){return x.checked;}).length;
    allBtn.textContent=(boxes.length>0&&checked===boxes.length)?"取消全选":"全选";
    allBtn.dataset.allOn=(boxes.length>0&&checked===boxes.length)?"1":"";
    submitButton.textContent=checked>0?("加入缓存队列 ("+checked+")"):"加入缓存队列";
    submitButton.disabled=checked===0;
  }
  list.addEventListener("change",function(e){if(e.target&&e.target.type==="checkbox")syncAllState();});
  function updateStates(){return call("downloads.list").then(function(tasks){var states=new Map();(tasks||[]).forEach(function(t){var k=cacheIdentity(t.source,t.drama,t.chapter);if(states.get(k)!=="completed")states.set(k,t.status);});list.querySelectorAll("input").forEach(function(input){var status=states.get(cacheIdentity(source,drama,chapters[Number(input.dataset.index)]));input.disabled=["completed","downloading","queued"].includes(status);if(input.disabled)input.checked=false;input.parentNode.querySelector(".cache-choice-state").textContent=({completed:"已下载",downloading:"下载中",queued:"等待中",paused:"已暂停",error:"失败 · 可重试"})[status]||"";});syncAllState();}).catch(function(e){toast("无法读取下载状态："+e.message);syncAllState();});}
  updateStates();
  allBtn.onclick=function(){var turnOn=allBtn.dataset.allOn!=="1";list.querySelectorAll("input:not(:disabled)").forEach(function(c){c.checked=turnOn;});syncAllState();};
  var sh=sheet({title:"选择缓存剧集",body:b,forceRight:isDesktop()||document.body.classList.contains("fullscreen-player")});
  sh.root.classList.add("episode-side-v3");
  var sort=episodeOrderButton(function(){Array.from(list.children).reverse().forEach(function(n){list.appendChild(n);});});
  b.querySelector("#sortSlot").appendChild(sort);
  submitButton.onclick=function(){var chosen=Array.from(list.querySelectorAll("input:checked:not(:disabled)")).map(function(c){var i=Number(c.dataset.index);return Object.assign({},chapters[i],{currentEpisode:chapters[i].currentEpisode||i+1,cachePreferredLine:i===selectedIndex?preferredLine:undefined});});if(!chosen.length){toast("请选择剧集");return;}this.disabled=true;call("downloads.add",{source:source,drama:drama,chapters:chosen,collectionId:collectionId||undefined}).then(function(r){sh.close();toast("已加入 "+r.added+" 集");}).catch(function(e){toast(e.message);submitButton.disabled=false;syncAllState();});};
}
function cacheEpisodeOrder(a,b){var ai=Number(a.chapter.currentEpisode||a.index),bi=Number(b.chapter.currentEpisode||b.index);return Number.isFinite(ai)&&Number.isFinite(bi)&&ai!==bi?ai-bi:String(a.chapter.title||"").localeCompare(String(b.chapter.title||""),undefined,{numeric:true});}
function cacheCollectionKey(t){return t.collectionId?"merged:"+t.collectionId:t.source+"|"+(t.drama.id||t.drama.title);}
function cacheCollectionDrama(t){return t.collectionDrama||t.drama;}
function cacheCollectionOrder(a,b){return a.collectionId&&a.collectionId===b.collectionId?Number(a.collectionOrder)-Number(b.collectionOrder):cacheEpisodeOrder(a,b);}
function offlineLibraryOptions(items,id){
  var groups=new Map();(items||[]).forEach(function(t){if(t.status!=="completed"||!t.drama||!t.chapter)return;var key=cacheCollectionKey(t);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);});
  var collections=Array.from(groups.values()).map(function(ts){ts.sort(cacheCollectionOrder);return {source:ts[0].collectionSource||ts[0].source,drama:ts[0].collectionDrama||(ts.find(function(t){return t.drama.localCover;})||ts[0]).drama,chapters:ts.map(function(t){return Object.assign({},t.chapter,{offlineCacheId:t.id,offlineOriginalSource:t.source,offlineOriginalDrama:t.drama});})};});
  var collectionIndex=collections.findIndex(function(g){return g.chapters.some(function(c){return c.offlineCacheId===id;});});if(collectionIndex<0)throw Error("该缓存已不存在，请刷新列表");var g=collections[collectionIndex];return {source:g.source,drama:g.drama,chapters:g.chapters,index:g.chapters.findIndex(function(c){return c.offlineCacheId===id;}),cached:true,collections:collections,collectionIndex:collectionIndex};
}
Pages.downloads=function(root){
  root.classList.add("cache-center-v7");
  root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><span class="topbar-title">下载管理</span><button class="icon-btn" id="cache-delete-all" aria-label="删除全部已完成缓存" title="删除全部已完成缓存" hidden>'+icon("trash")+'</button><button class="icon-btn" id="threads" aria-label="下载线程">'+icon("settings")+'</button><button class="icon-btn" id="cache-search" aria-label="搜索已完成视频" aria-expanded="false" title="搜索已完成视频" hidden>'+icon("search")+'</button></div><div class="cache-hero"><button class="cache-library-toggle" aria-expanded="false"><span class="cache-hero-label">本地媒体库</span><strong id="cache-summary" class="cache-hero-total">0 KB</strong>'+icon("chevDown")+'</button><div class="cache-library-details" hidden><div id="cache-summary-sub" class="cache-hero-sub">正在读取缓存任务…</div><div class="cache-metrics"><div><span>正在缓存</span><strong id="cache-active">0</strong></div><div><span>已完成</span><strong id="cache-done">0</strong></div><div><span>实时速度</span><strong id="cache-speed">0 KB/s</strong></div></div></div></div><div class="cache-switch search-filters"><button class="chip active" id="pending">正在缓存</button><button class="chip" id="completed">已完成</button></div><div id="cache-search-row" hidden><div class="searchbar">'+icon("search")+'<input id="cache-query" type="search" autocomplete="off" placeholder="搜索已下载的影视或集数…" aria-label="搜索已下载的影视或集数"><button class="icon-btn small" id="cache-search-clear" aria-label="清空搜索" title="清空搜索">'+icon("close")+'</button></div></div><div class="search-filters" id="cache-actions"></div><div id="cache-list"></div>';
  var groupReturn=null;
  var complete=false,selected=null,latest=[],watchProgress={},busy=false,timer=0,epoch=0,restorePending=false,openingOffline=false,searchOpen=false,query="";
  function remember(row,id){root.__cacheAnchor={id:String(id),offset:row.getBoundingClientRect().top-root.getBoundingClientRect().top,scroll:root.scrollTop};}
  function restoreAnchor(anchor){if(!anchor||!root.isConnected)return false;var target=Array.from(root.querySelectorAll("[data-cache-id]")).find(function(n){return n.dataset.cacheId===anchor.id;});if(!target){root.scrollTop=anchor.scroll||0;return false;}root.scrollTop+=target.getBoundingClientRect().top-root.getBoundingClientRect().top-anchor.offset;return true;}
  function cancelRestore(){root.__cacheAnchor=null;restorePending=false;}
  root.__cancelCacheRestore=cancelRestore;
  function restoreAfterLayout(){var anchor=root.__cacheAnchor;if(!anchor||restorePending)return;restorePending=true;var requestEpoch=epoch;function restore(final){if(requestEpoch!==epoch||!root.isConnected||root.__cacheAnchor!==anchor)return;restoreAnchor(anchor);if(final)cancelRestore();}requestAnimationFrame(function(){requestAnimationFrame(function(){restore(false);});});setTimeout(function(){restore(false);},150);setTimeout(function(){restore(true);},500);}
  function viewportAnchor(){if(root.scrollTop<1)return null;var rect=root.getBoundingClientRect(),bar=root.querySelector(".topbar"),top=rect.top+(bar?bar.offsetHeight:0),nodes=root.querySelectorAll("[data-cache-id]");for(var i=0;i<nodes.length;i++){var r=nodes[i].getBoundingClientRect();if(r.bottom>top&&r.top<rect.bottom)return {id:nodes[i].dataset.cacheId,offset:r.top-rect.top,scroll:root.scrollTop};}return null;}
  root.addEventListener("wheel",cancelRestore,{passive:true});root.addEventListener("touchstart",cancelRestore,{passive:true});root.addEventListener("pointerdown",cancelRestore,{passive:true});
  function watched(t){return watchProgress[episodeProgressKey(t.source,t.drama,t.chapter,t.id)]||null;}
  function watchHTML(t){var v=watched(t),pos=Number(v&&v.position)||0,dur=Number(v&&v.duration)||0,done=!!(v&&v.completed)||(!(v&&v.partial)&&dur>0&&pos>=dur-.5),pct=done?100:dur>0?Math.max(0,Math.min(100,Math.round(pos/dur*100))):0;return '<div class="cache-watch-progress"><span>'+(done?"已看完":v&&v.partial?"已观看缓存片段 · "+fmtTime(pos):v?"已观看 "+fmtTime(pos)+" / "+fmtTime(dur):"未观看")+'</span><strong>'+(v&&v.partial?"片段":pct+"%")+'</strong><div class="progress-mini"><i style="width:'+pct+'%"></i></div></div>';}
  var lanButton=el('<button class="icon-btn" aria-label="局域网复制与迁移" title="局域网复制与迁移">'+icon("copy")+'</button>');root.querySelector("#threads").before(lanButton);lanButton.onclick=function(){var ids=selected?latest.filter(function(t){return t.status==="completed"&&key(t)===selected;}).map(function(t){return t.id;}):[];selectLanCache(ids,refresh);};
  root.addEventListener("pointerdown",function(){root.__cachePress=true;});["pointerup","pointercancel","pointerleave"].forEach(function(n){root.addEventListener(n,function(){root.__cachePress=false;if(root.__cacheDirty)setTimeout(render,50);});});
  var path=el('<button class="cache-path" title="打开缓存文件夹">缓存位置 · 读取中</button>');
  function showPath(v){path.textContent="下载位置 · "+v;path.title="打开文件夹："+v;}
  function refreshPath(){readDownloadFolder(showPath);}
  path.onclick=function(){call("device.openCacheFolder").catch(function(e){toast(e.message);});};
  var lanSummary=el('<section class="cache-lan-summary" hidden></section>');root.querySelector(".cache-switch").before(lanSummary);
  var lanPollBusy=false;
  function refreshLan(){if(lanPollBusy||!root.__alive||!root.isConnected)return;lanPollBusy=true;call("lan.status").then(function(s){if(!root.__alive||!root.isConnected)return;var tasks=(s&&s.tasks||[]).filter(function(t){return t.kind==="cache";});lanSummary.hidden=!tasks.length;lanSummary.replaceChildren();if(!tasks.length)return;var title=el('<div class="lan-task-heading"><strong>局域网传输任务</strong></div>');var manage=el('<button class="btn btn-sm">管理任务</button>');manage.onclick=function(){openLanTransfer({kind:"cache",receive:true,onDone:refreshLan});};title.appendChild(manage);lanSummary.appendChild(title);tasks.slice().reverse().forEach(function(t){var row=el('<article class="lan-task"><div class="lan-task-heading"><strong></strong><small></small></div></article>');row.querySelector("strong").textContent=(t.direction==="receive"?"接收":t.migrate?"迁移":"复制")+" · "+(t.peer||"设备");row.querySelector("small").textContent=t.paused?"已暂停":t.remotePaused?"对方暂停":({connecting:"连接中",verify:"待确认",waiting:"等待中",preparing:"准备中",transfer:"传输中",committing:"保存中",done:"已完成",error:"失败",cancelled:"已停止"})[t.phase]||t.phase;row.appendChild(lanProgress(t));if(t.message){var note=el('<div class="ps-note"></div>');note.textContent=t.message;row.appendChild(note);}lanSummary.appendChild(row);});}).catch(function(){}).finally(function(){lanPollBusy=false;});}
  var localMigration=null;
  if(App.platform==="windows"){
    var folderBar=el('<div class="cache-folder-bar"><div class="cache-folder-main"><div class="cache-folder-note">新任务使用此位置，已完成视频可迁移</div></div><button type="button" class="btn btn-sm cache-change-folder">更改位置</button></div>');
    folderBar.firstChild.prepend(path);root.querySelector(".cache-hero").after(folderBar);
    folderBar.lastChild.onclick=function(){chooseDownloadFolder(showPath);};
    localMigration=migrationPanel(true);folderBar.after(localMigration);
  }else root.querySelector(".cache-hero").after(path);
  root.__predictiveBlocked=function(){return !!selected||searchOpen;};root.__handleBack=function(){if(selected){selected=null;root.__cacheAnchor=groupReturn;groupReturn=null;restorePending=false;render();return true;}if(searchOpen){searchButton.click();return true;}return false;};
  root.querySelector("#back").onclick=function(){Router.back();};
  var libraryButton=root.querySelector(".cache-library-toggle"),libraryDetails=root.querySelector(".cache-library-details");libraryButton.onclick=function(){libraryDetails.hidden=!libraryDetails.hidden;libraryButton.setAttribute("aria-expanded",String(!libraryDetails.hidden));};
  function threadSettings(){chooseSheet("同时下载任务数",[1,2,3,4,5,6,7,8].map(function(n){return {v:n,label:n+" 个"};}),Settings.get("downloadThreads",2),function(v){Settings.set("downloadThreads",v);});}
  var threadButton=root.querySelector("#threads");threadButton.setAttribute("aria-label","下载设置");threadButton.title="下载设置";
  threadButton.onclick=function(){var menu=el('<div class="scope-menu-list download-settings-menu"></div>');var sh;function option(symbol,text,fn){var b=el('<button class="app-menu-option">'+icon(symbol)+'<span>'+esc(text)+'</span></button>');b.onclick=function(){sh.close();fn();};menu.appendChild(b);}if(App.platform==="windows")option("download","下载位置更改",function(){chooseDownloadFolder(showPath);});option("settings","下载线程 · "+Settings.get("downloadThreads",2),threadSettings);option("grid","多选合并合集",mergeCollections);sh=sheet({body:menu,menuAnchor:threadButton,menuWidth:250});};
  root.querySelector("#cache-delete-all").onclick=function(){var ids=latest.filter(function(t){return t.status==="completed";}).map(function(t){return t.id;});if(ids.length)action("delete",ids);};
  var searchButton=root.querySelector("#cache-search"),searchRow=root.querySelector("#cache-search-row"),searchInput=root.querySelector("#cache-query");
  function syncSearch(){searchButton.hidden=!complete;searchButton.setAttribute("aria-expanded",String(complete&&searchOpen));searchButton.classList.toggle("active",complete&&searchOpen);searchRow.hidden=!(complete&&searchOpen);root.querySelector("#cache-search-clear").hidden=!searchInput.value;}
  function applyQuery(){groupReturn=null;query=searchInput.value.trim().toLocaleLowerCase();selected=null;cancelRestore();render();}
  searchButton.onclick=function(){searchOpen=!searchOpen;if(searchOpen){syncSearch();searchInput.focus();}else{searchInput.value="";applyQuery();}};
  searchInput.addEventListener("input",applyQuery);
  root.querySelector("#cache-search-clear").onclick=function(){searchInput.value="";applyQuery();searchInput.focus();};
  searchInput.addEventListener("keydown",function(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();searchButton.click();searchButton.focus();}});
  function select(on){groupReturn=null;if(!on){searchOpen=false;query="";searchInput.value="";}root.__cacheAnchor=null;root.scrollTop=0;complete=on;selected=null;root.querySelector("#pending").classList.toggle("active",!on);root.querySelector("#completed").classList.toggle("active",on);render();}
  root.querySelector("#pending").onclick=function(){select(false);};root.querySelector("#completed").onclick=function(){select(true);};
  function items(){return latest.filter(function(t){if(t.status==="deleted"||(t.status==="completed")!==complete)return false;if(!complete||!query)return true;var d=t.drama||{},c=t.chapter||{},hay=[t.collectionTitle,d.title,d.name,c.title,c.currentEpisode==null?"":"第 "+c.currentEpisode+" 集"].filter(Boolean).join(" ").toLocaleLowerCase();return query.split(/\s+/).every(function(word){return hay.includes(word);});});}
  function key(t){return cacheCollectionKey(t);}
  function bytes(n){n=Number(n)||0;return n>=1073741824?(n/1073741824).toFixed(2)+" GB":n>=1048576?(n/1048576).toFixed(1)+" MB":(n/1024).toFixed(1)+" KB";}
  function action(a,ids){var job=a==="delete"?confirmDlg({title:"删除缓存",body:"确定删除所选缓存文件和任务？"}):Promise.resolve(true);job.then(function(ok){if(ok)call("downloads.action",{action:a,ids:ids}).then(refresh).catch(function(e){toast(e.message);});});}
  function mergeCollections(){
    var grouped=new Map();latest.filter(function(t){return t.status==="completed"&&t.drama&&t.chapter;}).forEach(function(t){var k=key(t);if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(t);});
    if(grouped.size<2){toast("至少需要两项已完成影视或合集");return;}
    var body=el('<div><p class="ps-note">按勾选顺序合并，首个合集的第一集封面作为新合集封面；不移动或复制视频文件。</p><input class="text-input" placeholder="新合集名称（默认首个合集名称）"><div class="merge-choices"></div><button class="btn btn-primary btn-block">合并所选合集</button></div>'),chosen=new Map(),input=body.querySelector(".text-input"),submit=body.lastChild;
    grouped.forEach(function(ts,k){var first=ts.slice().sort(cacheCollectionOrder)[0],d=cacheCollectionDrama(first),row=el('<label class="cache-choice merge-choice"><input type="checkbox"><span class="merge-choice-info"><strong></strong><small></small></span></label>');var input=row.firstChild,info=row.lastChild;info.firstChild.textContent=d.title||d.name||"影视";info.lastChild.textContent=ts.length+" 集";if(first.collectionId||ts.length>1)info.prepend(el('<span class="merge-collection-badge">合集</span>'));row.insertBefore(offlineCover(d,first.collectionSource||first.source),info);input.onchange=function(){if(input.checked)chosen.set(k,ts.slice().sort(cacheCollectionOrder));else chosen.delete(k);};body.querySelector(".merge-choices").appendChild(row);});
    var sh=sheet({title:"合并已完成合集",body:body,center:true});submit.onclick=function(){if(chosen.size<2){toast("请选择至少两个合集");return;}var ids=Array.from(chosen.values()).flat().map(function(t){return t.id;});submit.disabled=true;call("downloads.merge",{ids:ids,title:input.value.trim()}).then(function(r){sh.close();selected=null;toast("已合并 "+r.count+" 集");refresh();}).catch(function(e){submit.disabled=false;toast(e.message);});};
  }
  function downloadMore(group){
    var originals=new Map();group.forEach(function(t){var k=cacheIdentity(t.source,t.drama,{});if(!originals.has(k))originals.set(k,t);});var entries=Array.from(originals.values());
    function open(t){var d=t.drama,id=d.sourceId||String(d.id||"").replace(new RegExp("^"+t.source+":"),"");toast("正在读取全部剧集…");call("source.detail",{source:t.source,sourceId:id}).then(function(r){if(!root.__alive||!root.isConnected)return;if(!r||!Array.isArray(r.chapters)||!r.chapters.length)throw Error("暂无可下载剧集");cacheEpisodeSheet(t.source,Object.assign({},d,r.drama||{},{id:d.id}),r.chapters,-1,null,t.collectionId);}).catch(function(e){toast("读取剧集失败："+e.message);});}
    if(entries.length===1){open(entries[0]);return;}var body=el('<div class="merge-choices"></div>'),sh;entries.forEach(function(t){var button=el('<button class="merge-choice cache-choice"><span class="merge-choice-info"><strong></strong><small></small></span></button>');button.prepend(offlineCover(t.drama,t.source));button.querySelector("strong").textContent=t.drama.title||t.drama.name||"影视";button.querySelector("small").textContent=t.drama.channelName||t.source;button.onclick=function(){sh.close();open(t);};body.appendChild(button);});sh=sheet({title:"选择原始影视 · 下载更多",body:body});
  }
  function render(reset){if(!root.__alive||!root.isConnected)return;if(root.__cachePress){root.__cacheDirty=true;return;}var y=reset?0:root.scrollTop,anchor=reset?null:root.__cacheAnchor||viewportAnchor();try{root.__cacheDirty=false;var box=root.querySelector("#cache-list"),ops=root.querySelector("#cache-actions"),list=items();if(selected){var chosen=list.filter(function(t){return key(t)===selected;});if(!chosen.length)selected=null;else list=chosen;}var all=latest.filter(function(t){return t.status!=="deleted";});root.querySelector("#cache-summary").textContent=bytes(all.reduce(function(a,t){return a+(Number(t.bytes)||0);},0));root.querySelector("#cache-active").textContent=all.filter(function(t){return t.status!=="completed";}).length;root.querySelector("#cache-done").textContent=all.filter(function(t){return t.status==="completed";}).length;root.querySelector("#cache-speed").textContent=bytes(all.reduce(function(a,t){return a+(Number(t.speed)||0);},0))+"/s";root.querySelector("#cache-summary-sub").textContent=all.filter(function(t){return t.status==="completed";}).length+" 集已完成 · "+all.filter(function(t){return t.status==="downloading";}).length+" 集正在缓存";box.replaceChildren();ops.replaceChildren();
    var ids=list.map(function(t){return t.id;});if(!complete){[["pause","全部暂停"],["resume","全部继续"]].forEach(function(o){var b=el('<button class="btn btn-sm">'+o[1]+'</button>');b.onclick=function(){action(o[0],ids);};ops.appendChild(b);});}syncSearch();root.querySelector("#cache-delete-all").hidden=!complete||!!query;ops.hidden=complete;if(!complete){var del=el('<button class="btn btn-sm">全部删除</button>');del.onclick=function(){if(ids.length)action("delete",ids);};ops.appendChild(del);}
    if(!list.length){box.innerHTML=emptyView(complete?(query?"没有匹配的已下载视频":"暂无已完成缓存"):"暂无缓存任务","grid");return;}
    if(!selected){var groups={};list.forEach(function(t){(groups[key(t)]||(groups[key(t)]=[])).push(t);});Object.keys(groups).forEach(function(k){var ts=groups[k],d=cacheCollectionDrama(ts[0]);var done=ts.reduce(function(a,t){return a+(Number(t.bytes)||0);},0), total=ts.reduce(function(a,t){return a+(Number(t.total)||0);},0),known=ts.every(function(t){return Number(t.total)>0;}),estimate=ts.some(function(t){return t.totalEstimated;});var percent=complete?100:Math.round(ts.reduce(function(a,t){return a+Math.max(0,Math.min(100,Number(t.progress)||0));},0)/ts.length),failed=ts.filter(function(t){return t.status==="error";}).length;var row=el('<div class="row cache-group"><div class="row-cover portrait">'+coverImg(d.cover||d.coverUrl||d.poster,d.coverReferer||d.referer,d.title||d.name)+'</div><div class="row-body"><div class="row-title">'+esc(d.title||d.name||"影视")+'</div><div class="row-sub">'+ts.length+' 集 · '+bytes(done)+' / '+(known?(estimate?'约 ':'')+bytes(total):'总大小未知')+'</div><div class="cache-group-progress"><progress max="100" value="'+percent+'"></progress><span>'+percent+'%</span></div>'+(failed?'<div class="cache-failed">'+failed+' 集失败 · 可重试</div>':'')+'</div>'+icon("chevRight")+'</div>');if(complete){var last=ts.filter(function(t){return !!watched(t);}).sort(function(a,b){return (Number(watched(b).updatedAt)||0)-(Number(watched(a).updatedAt)||0);})[0];if(last){var status=el('<div class="cache-last-watched"><small>最近观看 · '+esc(last.chapter.title||"剧集")+'</small>'+watchHTML(last)+'</div>');row.querySelector(".row-body").appendChild(status);}}row.dataset.cacheId="group:"+k;sourceCover(row.querySelector(".row-cover"),d,ts[0].collectionSource||ts[0].source);bindHoldAction(row,function(){remember(row,row.dataset.cacheId);groupReturn=root.__cacheAnchor;cancelRestore();selected=k;render(true);},function(){action("delete",ts.map(function(t){return t.id;}));});box.appendChild(row);});return;}
    var d=cacheCollectionDrama(list[0]),head=el('<div class="row cache-group"><div class="row-cover portrait">'+coverImg(d.cover||d.coverUrl||d.poster,d.coverReferer||d.referer,d.title||d.name)+'</div><div class="row-body"><div class="row-title">'+esc(d.title||d.name||"影视")+'</div><div class="row-sub">'+list.length+' 集</div></div></div>');sourceCover(head.querySelector(".row-cover"),d,list[0].collectionSource||list[0].source);var more=el('<button class="btn btn-sm cache-more-download">'+icon("download")+'<span>下载更多</span></button>');more.onclick=function(){downloadMore(latest.filter(function(t){return key(t)===selected&&t.status!=="deleted";}));};head.appendChild(more);box.appendChild(head);
    if(complete){var sorted=list.slice().sort(cacheCollectionOrder);sorted.forEach(function(t,i){var row=el('<button type="button" class="cache-offline-item"><span class="offline-play-icon">'+icon("play")+'</span><span class="offline-item-info"><strong>'+esc(t.chapter.title||"剧集")+'</strong><small>'+bytes(t.bytes)+' · 已缓存</small>'+watchHTML(t)+'</span>'+icon("chevRight")+'</button>');var poster=offlineCover(t.drama,t.source);poster.appendChild(row.firstChild);row.prepend(poster);var timer=0,start=null,held=false;function clear(){clearTimeout(timer);timer=0;start=null;}row.addEventListener("pointerdown",function(e){if(e.button!==0)return;held=false;start={x:e.clientX,y:e.clientY};timer=setTimeout(function(){held=true;clear();action("delete",[t.id]);},550);});row.addEventListener("pointermove",function(e){if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)clear();});["pointerup","pointercancel","pointerleave"].forEach(function(n){row.addEventListener(n,clear);});row.oncontextmenu=function(e){e.preventDefault();if(!held){held=true;clear();action("delete",[t.id]);}};row.dataset.cacheId=t.id;if(App.platform==="windows"&&t.storageRoot)row.title="保存位置："+t.storageRoot;row.onclick=function(){if(held){held=false;return;}if(openingOffline)return;openingOffline=true;remember(row,t.id);call("downloads.list").then(function(all){if(root.__alive&&root.isConnected)Player.open(offlineLibraryOptions(all,t.id));}).catch(function(e){toast(e.message);}).finally(function(){openingOffline=false;});};box.appendChild(row);});return;}
    list.forEach(function(t){var names={queued:"等待中",downloading:"正在缓存",paused:"已暂停",error:"失败",completed:"已完成"};var row=el('<div class="cache-row"><div class="cache-heading">'+esc(t.chapter.title||"剧集")+'</div><div class="ps-note">'+esc(names[t.status]||t.status)+' · '+bytes(t.bytes)+(" / "+(t.total?(t.totalEstimated?"约 ":"")+bytes(t.total):"总大小未知"))+' · '+bytes(t.speed)+'/s</div><progress max="100" value="'+Math.max(0,Math.min(100,Number(t.progress)||0))+'"></progress><div class="ps-note">'+esc(t.error||"")+'</div><div class="search-filters"></div></div>');var ctrl=row.lastChild;
      row.dataset.cacheId=t.id;if(App.platform==="windows"&&t.storageRoot)row.title="保存位置："+t.storageRoot;ctrl.remove();bindHoldAction(row,function(){action(t.status==="paused"||t.status==="error"?"resume":"pause",[t.id]);},function(){action("delete",[t.id]);});if(t.partialPlayable){var b=el('<button class="btn btn-sm partial-play" title="播放已缓存分片">'+icon("play")+' 边下边播</button>');b.onclick=function(e){e.stopPropagation();remember(row,t.id);Player.open({source:t.source,drama:t.drama,chapters:[Object.assign({},t.chapter,{offlineCacheId:t.id})],index:0,cached:true});};row.appendChild(b);}box.appendChild(row);});
    }finally{root.scrollTop=y;if(anchor){restoreAnchor(anchor);if(root.__cacheAnchor&&!restorePending)restoreAfterLayout();}}
  }
  function refresh(){if(busy||!root.__alive||!root.isConnected)return;busy=true;var requestEpoch=epoch;return Promise.all([call("downloads.list"),call("progress.all").catch(function(){return {};})]).then(function(values){if(requestEpoch!==epoch||!root.__alive||!root.isConnected)return;var next=Array.isArray(values[0])?values[0]:[],progress=values[1]||{};if(root.__cacheAnchor||JSON.stringify(next)!==JSON.stringify(latest)||JSON.stringify(progress)!==JSON.stringify(watchProgress)||!root.querySelector("#cache-list").childNodes.length){latest=next;watchProgress=progress;render();}}).catch(function(e){if(requestEpoch===epoch&&root.isConnected&&!root.querySelector("#cache-list").childNodes.length)root.querySelector("#cache-list").textContent=e.message;}).finally(function(){if(requestEpoch===epoch)busy=false;});}
  function tick(){if(!root.__alive||!root.isConnected){clearInterval(timer);timer=0;return;}refresh();refreshLan();}root.__suspend=function(){if(localMigration)localMigration.stopPolling();epoch++;busy=false;restorePending=false;clearInterval(timer);timer=0;root.__cachePress=false;root.__cacheDirty=false;};root.__resume=function(){if(localMigration)localMigration.startPolling();refreshLan();refreshPath();restoreAnchor(root.__cacheAnchor);if(root.__cacheAnchor)restoreAfterLayout();refresh();if(!timer)timer=setInterval(tick,1500);};root.__resume();
};

function effectControls(onChange,engine){
  engine=engine||"web";
  var notes={web:"WebView：真实 Web Audio 均衡、压缩及限幅；GPU 或 WebAssembly CPU 像素增强与插值放大（非 AI 超分）。Android 自动模式优先 GPU，CPU 需手动选择且限制处理分辨率。",exo:"ExoPlayer：原生均衡器和颜色滤镜（依赖设备）。Android 13 及以上可尝试 GPU 锐化；Android 13+ 支持 GPU 自适应边缘细节增强（非真实超分）；原生压缩器、渲染上限及负增益不可用。",ijk:"ijkplayer：原生均衡器与颜色滤镜（依赖设备，SurfaceView 下不可用）。Android 13+ 的 GPU 锐化与边缘细节仅 TextureView 生效；压缩器、渲染上限及负增益不可用。",libvlc:"libVLC 内核：原生 10 段均衡器与音量实时生效；亮度、对比度、饱和度、色温与锐化直接作用于画布图层，不影响弹幕。",mpv:"mpv 内核：原生音频滤波链（lavfi bass/equalizer/treble/volume）实时生效；亮度、对比度、饱和度、色温与锐化直接作用于画布图层，不影响弹幕。",vlc:"VLC 内核：完整官方均衡器与原生解码实时生效；亮度、对比度、饱和度、色温与锐化直接作用于画布图层，不影响弹幕。"};
  var body=el('<div class="effects-panel"><div class="ps-note">'+esc(notes[engine]||notes.web)+'</div></div>');
  var defaults={audioPreset:"off",audioStrength:50,audioBass:0,audioVoice:0,audioTreble:0,audioThreshold:0,audioGain:0,superRes:0,superPrecision:"balanced",superCap:"auto",enhanceBackend:"auto",pictureBrightness:100,pictureContrast:100,pictureSaturation:100,colorTemp:0,sharpen:0,anime4k:false};
  var target=el('<div class="effect-audio"></div>');body.appendChild(target);target.appendChild(el('<div class="ps-note">'+esc(notes[engine]||notes.web)+'</div>'));
  var controls=[];function change(k,v,save){Settings.data[k]=v;if(save)Settings.set(k,v);if(onChange)onChange();}
  function select(label,k,opts){var r=el('<div class="ps-row custom-select-row"><span class="lbl">'+esc(label)+'</span><button type="button" class="custom-select" aria-haspopup="dialog"></button></div>'),b=r.lastChild;function render(){var v=Settings.get(k,defaults[k]),o=opts.find(function(x){return String(x[0])===String(v);});b.innerHTML='<span>'+esc(o?o[1]:v)+'</span>'+icon("chevRight");}render();b.onclick=function(){chooseSheet(label,opts.map(function(o){return {v:o[0],label:o[1]};}),Settings.get(k,defaults[k]),function(v){change(k,v,true);render();});};controls.push(render);target.appendChild(r);}
  function range(label,k,min,max,step,unit){var r=el('<div class="ps-section"><div class="ps-label">'+label+' <span class="val"></span></div><input type="range" min="'+min+'" max="'+max+'" step="'+step+'"></div>'),i=r.lastChild,val=r.querySelector(".val");function render(){i.value=Settings.get(k,defaults[k]);val.textContent=i.value+unit;}render();i.oninput=function(){val.textContent=i.value+unit;change(k,Number(i.value),false);};i.onchange=function(){change(k,Number(i.value),true);};controls.push(render);target.appendChild(r);}
  select("音效预设","audioPreset",[["off","关闭"],["voice","人声"],["bass","低音"],["cinema","影院"],["night","夜间"]]);range("增强强度","audioStrength",0,100,5,"%");range("低频","audioBass",-12,12,1," dB");range("人声频段","audioVoice",-12,12,1," dB");range("高频","audioTreble",-12,12,1," dB");range("压缩阈值偏移","audioThreshold",-15,15,1," dB");range("输出增益","audioGain",engine==="web"?-12:0,6,1," dB");
  target=el('<div class="effect-picture"></div>');body.appendChild(target);
  if(engine==="web")select("增强后端","enhanceBackend",[["auto",isDesktop()?"自动 GPU / CPU":"自动 GPU（流畅优先）"],["cpu","CPU 像素增强"]]);
  select(engine==="web"||engine==="exo"?"边缘细节增强":"边缘细节增强（原生）","superRes",[[0,"关"],[1,"轻"],[2,"中"],[3,"高"]]);select("精度","superPrecision",[["smooth","流畅"],["balanced","均衡"],["quality","高清"]]);select("渲染上限","superCap",[["auto","自动"],["1440","1440P"],["2160","2160P"]]);range("锐化","sharpen",0,100,5,"%");range("亮度","pictureBrightness",50,150,5,"%");range("对比度","pictureContrast",50,150,5,"%");range("饱和度","pictureSaturation",0,200,5,"%");range("色温（冷暖近似）","colorTemp",-100,100,5,"");
  if(engine==="exo"||engine==="ijk"){
    var unavailable=["压缩阈值偏移","渲染上限"];if(Number(App.info.androidSdk||0)<33)unavailable.push("锐化","边缘细节增强","精度");
    body.querySelectorAll(".ps-section,.custom-select-row").forEach(function(r){var label=r.querySelector(".ps-label,.lbl");if(label&&unavailable.some(function(n){return label.textContent.trim().indexOf(n)===0;})){r.querySelectorAll("button,input").forEach(function(n){n.disabled=true;});r.classList.add("effect-unavailable");}});
  }
  var reset=el('<button class="btn btn-block">恢复默认参数</button>');reset.onclick=function(){Object.keys(defaults).forEach(function(k){Settings.set(k,defaults[k]);});controls.forEach(function(fn){fn();});if(onChange)onChange();};body.appendChild(reset);return body;
}

function appendPlayerDisplaySettings(group){
 group.appendChild(setItem({label:"全屏显示当前时间",sub:"下一集按钮右侧 · 精确到秒",control:makeSwitch("fullscreenClock",false)}));
 group.appendChild(setItem({label:"固定底部进度条",sub:"约 1dp · 控件隐藏后仍显示",control:makeSwitch("fixedProgress",false)}));
 group.appendChild(setItem({label:"横竖屏自适应",sub:isDesktop()?"Android 全屏按视频方向自动切换；桌面保留窗口方向":"根据视频宽高自动选择全屏方向",control:makeSwitch("autoVideoOrientation",false)}));
}
Pages.layoutWidth=function(root){
 var applied=Number(Settings.get("layoutWidth",100))||100;
 root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><span class="topbar-title">整体布局宽度</span></div><div class="appearance-wrap"><div class="appearance-heading"><h2>调整列表与设置项密度</h2><p>实时渲染当前界面的真实组件，应用后保存。</p></div><div class="set-slider"><div class="lbl"><span>内容密度</span><span class="v">'+applied+'%</span></div><input type="range" min="60" max="100" step="1" value="'+applied+'"></div><div class="appearance-preview-head"><strong>真实界面预览</strong><span>当前设置页面</span></div><div class="width-preview-shell"><div class="width-live-preview"></div></div><div class="appearance-apply"><button class="btn" id="reset-width">恢复 100%</button><button class="btn btn-primary" id="apply-width">应用</button></div></div>';
 var input=root.querySelector("input"),preview=root.querySelector(".width-live-preview"),value=root.querySelector(".v"),apply=root.querySelector("#apply-width");
 var previous=Router.stack.slice(0,-1).reverse().find(function(e){return e.page==="settings"&&e.root;});
 var actual=previous?previous.root.cloneNode(true):el('<div></div>');if(!previous)Pages.settings(actual);actual.removeAttribute("id");actual.classList.remove("page","route-enter-v7");actual.classList.add("width-live-content");actual.inert=true;actual.querySelectorAll("[id]").forEach(function(n){n.removeAttribute("id");});preview.appendChild(actual);
 function draw(){var n=Number(input.value);value.textContent=n+"%";apply.disabled=n===applied;preview.style.setProperty("--layout-width",n+"%");preview.style.setProperty("--list-scale",n/100);}
 input.oninput=draw;input.addEventListener("change",draw);root.querySelector("#reset-width").onclick=function(){input.value=100;input.dispatchEvent(new Event("input",{bubbles:true}));};root.querySelector("#back").onclick=function(){Router.back();};apply.onclick=function(){var v=Number(input.value);apply.disabled=true;call("settings.set",{key:"layoutWidth",value:v}).then(function(){Settings.data.layoutWidth=v;applied=v;applyLayoutWidth();draw();toast("已应用布局宽度");}).catch(function(e){draw();toast(e.message);});};draw();
};

Pages.softwareFrameRate=function(root){
  root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><span class="topbar-title">软件帧率</span></div><div class="set-group" id="fps-options"></div><div class="ps-note fps-note">跟随系统：使用显示器可提供的刷新节奏。固定档位：限制弹幕与画质增强的渲染频率；实际帧率受显示器、WebView 和设备性能限制，不会修改 Windows 系统刷新率或插帧。</div>';
  root.querySelector('#back').onclick=function(){Router.back();};var list=root.querySelector('#fps-options');
  function draw(){list.replaceChildren();[0,20,30,60,90,120,180,240].forEach(function(n){var row=setItem({icon:"monitor",label:n?n+" FPS":"跟随系统（默认）",value:softwareFrameRate()===n?"✓":"",onClick:function(){Settings.set("softwareFrameRate",n);draw();}});row.dataset.fps=String(n);row.setAttribute("role","button");row.tabIndex=0;row.onkeydown=function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();row.click();}};row.setAttribute("aria-pressed",String(softwareFrameRate()===n));list.appendChild(row);});}draw();
};

/* Independent, persisted grid controls. Width is the target poster width in auto mode,
   and a maximum width when a fixed column count is selected. Height is a poster height,
   never the card's total height, so titles and metadata can grow naturally. */
Pages.gridLayout=function(root){
  root.classList.add("grid-layout-page");
  root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><span class="topbar-title">网格视图设置</span></div><div class="grid-settings-wrap"><h2>按页面调整网格</h2><p>独立选择网格或单列列表，以及标题对齐方式。单列列表使用自适应横向海报卡片；网格尺寸设为 0 时跟随当前外观。</p><div class="tabs grid-settings-tabs"></div><div class="grid-settings-controls"></div><div class="grid-settings-preview-head"><strong>实时预览</strong><small>示例影视 · 无需联网</small></div><div class="grid-settings-preview"></div><div class="grid-settings-actions"><button class="btn" id="grid-reset">恢复当前页默认</button><button class="btn btn-primary" id="grid-save">保存设置</button></div></div>';
  var kind="home",draft={},dirty={},tabs=root.querySelector(".grid-settings-tabs"),controls=root.querySelector(".grid-settings-controls"),preview=root.querySelector(".grid-settings-preview"),save=root.querySelector("#grid-save");
  var specs=[["columns","每行列数",0,16,1," 列"],["width","海报宽度",0,420,1," px"],["height","海报高度",0,600,1," px"],["font","标题字号",0,28,1," px"],["lines","标题显示行数",0,5,1," 行"]];
  var labels={home:"首页",category:"分类",search:"搜索"};Object.keys(labels).forEach(function(k){draft[k]=gridLayoutConfig(k);var b=el('<button class="tab" data-grid-tab="'+k+'">'+labels[k]+'</button>');b.onclick=function(){kind=k;draw();};tabs.appendChild(b);});
  function showPreview(){preview.className="grid-settings-preview "+(kind==="home"?"home-page":kind==="category"?"category-page":"search-pager-page");applyGridLayout(preview,kind,draft[kind]);preview.innerHTML='<div class="card-grid">'+["远山来信：穿越四季的漫长旅程","海风与夜","光影纪行：城市中的故事","冬日回声","城市之间","慢慢走"].map(function(t,i){return '<div class="card"><div class="card-cover preview-poster poster-'+i+'"><span>0'+(i+1)+'</span></div><div class="card-title">'+esc(t)+'</div>'+(kind==="category"?'<small class="category-card-meta">剧情 · 示例资料</small>':'<small class="card-linear-meta">剧情 · 示例资料</small>')+'</div>';}).join("")+'</div>';}
  function draw(){tabs.querySelectorAll("button").forEach(function(b){b.classList.toggle("active",b.dataset.gridTab===kind);});controls.replaceChildren();
    function choices(key,label,opts){var row=el('<div class="grid-choice-row"><strong></strong><div class="grid-choice-options" role="group"></div></div>');row.firstChild.textContent=label;var group=row.lastChild;group.setAttribute("aria-label",label);opts.forEach(function(opt){var b=el('<button type="button" class="btn grid-choice"></button>');b.textContent=opt[1];b.dataset.gridChoice=key+":"+opt[0];b.setAttribute("aria-pressed",String(draft[kind][key]===opt[0]));b.onclick=function(){draft[kind][key]=opt[0];dirty[kind]=true;draw();};group.appendChild(b);});controls.appendChild(row);}
    choices("mode","显示方式",[["grid","网格视图"],["list","单列列表"]]);choices("align","标题对齐",[["auto","跟随主题"],["left","居左"],["center","居中"],["right","居右"]]);
    specs.forEach(function(s){if(draft[kind].mode==="list"&&["columns","width","height"].includes(s[0]))return;var k=s[0],r=el('<label class="grid-setting-row"><span>'+s[1]+'</span><input type="range" min="'+s[2]+'" max="'+s[3]+'" step="'+s[4]+'"><input type="number" min="'+s[2]+'" max="'+s[3]+'" step="'+s[4]+'" aria-label="'+s[1]+'"><small></small></label>'),range=r.querySelector('[type=range]'),num=r.querySelector('[type=number]'),hint=r.querySelector('small');function sync(){range.value=num.value=draft[kind][k];hint.textContent=draft[kind][k]?draft[kind][k]+s[5]:"自动";}function change(v){draft[kind][k]=Math.max(s[2],Math.min(s[3],Math.round(Number(v)||0)));dirty[kind]=true;sync();showPreview();}range.oninput=function(){change(range.value);};num.onchange=function(){change(num.value);};sync();controls.appendChild(r);});showPreview();}
  root.querySelector("#back").onclick=function(){Router.back();};root.querySelector("#grid-reset").onclick=function(){draft[kind]={columns:0,width:0,height:0,font:0,lines:0,mode:"grid",align:"auto"};dirty[kind]=true;draw();};
  save.onclick=function(){save.disabled=true;var keys=Object.keys(dirty);Promise.all(keys.map(function(k){var value=Object.assign({},draft[k]);return call("settings.set",{key:"gridLayout:"+k,value:value}).then(function(){Settings.data["gridLayout:"+k]=value;delete dirty[k];});})).then(function(){toast("网格设置已保存");Router.back();}).catch(function(e){toast("保存失败："+e.message);save.disabled=false;});};draw();
};

function editStoredSkips(){
 var body=el('<div class="skip-manage"><p class="ps-note">单部影视设置优先于全局默认。可从历史、收藏及已有设置中选择影视，无需打开播放器。</p><input class="input skip-search" type="search" placeholder="搜索影视名称"><div class="skip-manage-list"></div></div>'),list=body.querySelector(".skip-manage-list"),groups={},items=[];
 function addStored(){Object.keys(Settings.data).forEach(function(key){var m=/^skip-v7:([^:]+):([^:]+):(intro|outro)$/.exec(key);if(m&&Settings.data[key]!=null){try{var base="skip-v7:"+m[1]+":"+m[2];groups[base]={source:decodeURIComponent(m[1]),id:decodeURIComponent(m[2])};}catch(_){}}});}
 function draw(){list.replaceChildren();groups={};addStored();items.forEach(function(d){if(!d.source||!(d.sourceId||d.dramaId||d.id))return;var drama=Object.assign({},d,{id:d.dramaId||d.id});var base=skipSettingKey(d.source,drama,"intro").slice(0,-6);groups[base]={source:d.source,id:drama.sourceId||drama.id,title:d.title||d.name,drama:drama};});var q=body.querySelector("input").value.trim().toLowerCase(),keys=Object.keys(groups).filter(function(k){var g=groups[k];return !q||[g.title,g.id,g.source].some(function(v){return String(v||"").toLowerCase().includes(q);});});if(!keys.length){list.textContent=q?"没有匹配的影视":"暂无历史、收藏或单部影视设置；可先设置上方全局默认。";return;}keys.slice(0,100).forEach(function(base){var g=groups[base],drama=g.drama||{sourceId:g.id,id:g.source+":"+g.id};var card=el('<details class="skip-manage-card"><summary></summary><small></small></details>');card.querySelector("summary").textContent=g.title||("影视编号 "+g.id);card.querySelector("small").textContent=g.source;["intro","outro"].forEach(function(k){var key=base+":"+k;card.appendChild(sliderBlock(k==="intro"?"片头":"片尾",key,skipSettingValue(g.source,drama,k),0,180,1,function(v){return v+" 秒";}));});var b=el('<button class="btn btn-sm">恢复此影视默认值</button>');b.onclick=function(){["intro","outro"].forEach(function(k){Settings.set(base+":"+k,null);Settings.set("skip:"+g.source+":"+String(g.id).replace(g.source+":","")+":"+k,null);});draw();};card.appendChild(b);list.appendChild(card);});if(keys.length>100)list.appendChild(el('<p class="ps-note">仅显示前 100 部，请搜索更多影视。</p>'));}
 body.querySelector("input").oninput=draw;draw();Promise.all([call("history.list",{}).catch(function(){return [];}),call("fav.list",{}).catch(function(){return [];})]).then(function(a){items=(a[0]||[]).concat(a[1]||[]);draw();});sheet({title:"独立片头片尾设置",body:body});
}

Events.on("filePickRecovered",function(f){if(!f.recovery||f.recovery.kind!=="modulePair")return;try{var pair=identifyModulePair(f.files);confirmDlg({title:"继续导入视频源",body:"已恢复选中的模块文件，是否继续安装？仅安装可信来源。"}).then(function(ok){if(ok)return call("modules.installFiles",pair).then(function(r){invalidateSourceHome();if(Router.current.page==="sources")Router.render(Router.current,false);toast("已安装 "+(r.name||r.id));});}).catch(function(e){toast(e.message);});}catch(e){toast(e.message);}});
