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
function invalidateSourceHome(){
  HomeStartupSnapshot=null;HomeCache.source=null;HomeCache.cats=null;HomeCache.data={};clearTimeout(homeSnapshotTimer);if(App.ready)call("home.snapshot.save",{snapshot:{}}).catch(function(){});if(window.mainTabs&&mainTabs.home&&mainTabs.home.root){mainTabs.home.root.__alive=false;delete mainTabs.home;}
  Router.stack.forEach(function(entry){if(entry.page==="home" && entry.root)entry.root.__alive=false;});
}

// Modules may export nested categories, explicit parent IDs, or a flat category list.
function homeCategoryModel(input){
  var all=[],known=new Set();
  function add(c,parent){if(!c||typeof c!=="object"||c.id==null)return;var id=String(c.id);if(known.has(id))return;known.add(id);var copy=Object.assign({},c,{id:id});if(parent!==undefined)copy.parentId=parent;all.push(copy);(Array.isArray(c.children)?c.children:[]).forEach(function(x){add(x,id);});}
  (input||[]).forEach(function(c){add(c);});
  var parentNames={"电影":["动作","喜剧","爱情","科幻","恐怖","剧情","战争","悬疑","犯罪","惊悚","奇幻","冒险","动画电影"],"电视剧":["国产剧","港台剧","日韩剧","海外剧","欧美剧","香港剧","台湾剧","韩国剧","日本剧","泰国剧","大陆剧","美剧","英剧"],"动漫":["国产动漫","日韩动漫","港台动漫","欧美动漫","日本动漫","中国动漫","海外动漫"],"综艺":["大陆综艺","港台综艺","日韩综艺","欧美综艺","国产综艺","海外综艺"]};
  var aliases={"剧集":"电视剧","连续剧":"电视剧","动画":"动漫"},byId=new Map(all.map(function(c){return [c.id,c];})),parents=new Map();
  all.forEach(function(c){var explicit=c.parentId!=null?c.parentId:c.parent_id!=null?c.parent_id:c.parent;var pid=explicit!=null&&typeof explicit!=="object"?String(explicit):null;if(pid!==null&&pid!==c.id&&byId.has(pid)){parents.set(c.id,pid);return;}if(explicit!=null&&String(explicit)!=="")return;var name=String(c.name||"").trim();var parent=all.find(function(x){var n=String(x.name||"").trim(),list=parentNames[aliases[n]||n];return x.id!==c.id&&list&&list.includes(name);});if(parent)parents.set(c.id,parent.id);});
  function top(id){var seen=new Set(),original=id;while(parents.has(id)){if(seen.has(id))return original;seen.add(id);id=parents.get(id);}return id;}
  return {all:all,tabs:all.filter(function(c){return top(c.id)===c.id;}),top:top,children:function(id){return all.filter(function(c){return c.id!==id&&top(c.id)===id;});}};
}

Pages.home = function (root, params, entry) {
  root.classList.add("home-page");
  root.innerHTML =
    '<div class="topbar home-topbar">' +
    '<button class="source-chip" id="src-chip"><span>加载中…</span>' + icon("chevDown") + "</button>" +
    '<span class="home-topbar-spacer" aria-hidden="true"></span>' +
    '<div class="home-topbar-actions"><button type="button" class="btn btn-sm home-search-button" id="btn-search" aria-label="搜索影视" title="搜索影视">' + icon("search") + '<span>搜索</span></button><button type="button" class="btn btn-sm home-category-button" id="all-cats">全部分类</button></div>' +
    "</div>" +
    '<div class="catalog-nav"><div class="tabs" id="cats"></div></div>' +
    '<div id="catalog-filters" hidden></div><div id="catalog"></div><button type="button" class="btn home-filter-fab" id="filter-toggle" hidden aria-label="筛选影视">' + icon("tune") + '<span>筛选</span></button>';
  topbarScrollWatch(root);
  root.querySelector("#btn-search").onclick = function () { Router.push("search"); };
  root.querySelector("#src-chip").onclick = showSourceSheet;
  root.querySelector("#all-cats").onclick=function(){
    if(!state.cats.length){toast("暂无分类");return;}
    var body=el('<div class="category-menu"><div class="app-menu-caption">选择分类 · '+state.cats.length+' 项</div><div class="category-menu-grid"></div></div>');
    state.cats.forEach(function(c,i){var b=el('<button class="app-menu-option'+(c.id===state.cat?' chosen':'')+'"><span>'+esc(c.name)+'</span>'+ (c.id===state.cat?icon("check"):icon("chevRight"))+'</button>');b.onclick=function(){sh.close();chooseCategory(c.id,true);};body.lastChild.appendChild(b);});
    var sh=sheet({title:"全部分类",body:body,menuAnchor:root.querySelector("#all-cats")});
  };

  var autoFailed=false, model=homeCategoryModel([]), filterTimer=0, filterScrolling=false, filterSheet=null;
  var filterExpansion=Object.create(null), filterContext="", filterWidth=-1;
  var state = {
    source: (params&&params.source)||Settings.get("currentSource", ""),
    cats: [], cat: "", filters: {}, filterOpen:true, page: 1, items: [], hasMore: false, loading: false, reqId: 0
  };

  root.__watchView=function(v){if(!v||typeof v.source!=="string")return;var m=(state._enabled||[]).find(function(x){return x.id===v.source;});if(!m){toast("一起看：本机未启用该视频源");return;}if(typeof v.category==="string"){var c=state.source===m.id&&state.cats.find(function(x){return String(x.id)===v.category;});if(c){state.cat=c.id;state.filters={};if(params)params.category=c.id;Settings.set("cat:"+state.source,c.id);renderCats();return;}if(params)params.category=v.category;Settings.set("cat:"+m.id,v.category);}if(state.source!==m.id){state.source=m.id;Settings.set("currentSource",m.id);setChip(m.displayName||m.name);HomeCache.cats=null;loadCats();}};
  function setChip(name) {
    root.querySelector("#src-chip span").textContent = name || "选择视频源";
  }

  // Rebuild actual controls/cards from the last successful result, not a screenshot or skeleton.
  var snapshot=HomeStartupSnapshot,restored=false;
  if(snapshot&&snapshot.source===state.source&&(!(params&&params.category)||String(params.category)===String(snapshot.cat))){
    state.cats=homeCategoryModel(snapshot.cats).all;state.cat=String(snapshot.cat);state.filters=snapshot.filters||{};state.items=snapshot.items;state.page=snapshot.page||1;state.hasMore=!!snapshot.hasMore;
    setChip(snapshot.name);if(snapshot.module)SourceInfo[state.source]=snapshot.module;
    HomeCache.source=state.source;HomeCache.cats=state.cats;HomeCache.data[catalogKey()]={items:state.items,page:state.page,hasMore:state.hasMore};
    restored=true;renderCats(true);state.loading=true;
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
        return;
      }
      var found = enabled.filter(function (m) { return m.id === state.source; })[0];
      if (!found) { found = enabled[0]; state.source = found.id; Settings.set("currentSource", state.source); }
      setChip(found.displayName || found.name);
      state._enabled = enabled;
      if(restored&&found.id===snapshot.source){restored=false;loadCats(true);}else{restored=false;loadCats();}
    }).catch(function (e) {
      if(restored&&root.querySelector(".card-grid")){state.loading=false;toast("视频源刷新失败，保留上次首页");return;}
      root.querySelector("#catalog").innerHTML = "";
      root.querySelector("#catalog").appendChild(errorView(e.message, init));
    });
  }

  function loadCats(force) {
    var req=++state.reqId; state.loading = false;
    var cacheKey = state.source;
    if (!force && HomeCache.source === cacheKey && HomeCache.cats) {
      state.cats = homeCategoryModel(HomeCache.cats).all;
      renderCats();
      return;
    }
    if(!root.querySelector("#catalog .card")||!root.__catalogRenderedKey||!root.__catalogRenderedKey.startsWith(cacheKey+"|"))showCatalogSkeleton();
    if(!root.querySelector("#cats").children.length)root.querySelector("#cats").innerHTML = '<div class="tab">加载中…</div>';
    call("source.categories", { source: state.source, force:!!force }).then(function (cats) {
      if (req !== state.reqId || state.source !== cacheKey || !root.__alive) return;
      var items = Array.isArray(cats) ? cats : (cats && cats.items) || [];
      state.cats = homeCategoryModel(items).all;
      HomeCache.source = cacheKey;
      HomeCache.cats = cats && cats.incomplete ? null : state.cats;
      renderCats(false,!!force);
    }).catch(function (e) {
      if (req !== state.reqId || state.source !== cacheKey || !root.__alive) return;
      if(root.__catalogRenderedKey&&root.__catalogRenderedKey.startsWith(cacheKey+"|")&&root.querySelector(".card-grid")){toast("分类刷新失败，保留上次首页："+e.message);return;}
      root.querySelector("#cats").innerHTML = "";
      root.querySelector("#catalog").innerHTML = "";
      root.querySelector("#catalog").appendChild(errorView("分类加载失败：" + e.message, function(){loadCats(true);}));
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
    var r=root.getBoundingClientRect(),covered=host.getBoundingClientRect().bottom<=Math.max(r.top,bar.getBoundingClientRect().bottom)+1;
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
  root.__resume=function(){requestAnimationFrame(function(){layoutInlineFilters();updateFloatingFilter();});};
  root.__suspend=function(){clearTimeout(filterTimer);filterScrolling=false;if(filterSheet)filterSheet.close();root.querySelector("#filter-toggle").hidden=true;};
  // Catalog horizontal swipe: only start inside results, native vertical scrolling remains available.
  var catalogDrag=null, catalogSuppress=0, catalogHost=root.querySelector("#catalog");
  catalogHost.addEventListener("pointerdown",function(e){if(e.button!==0||e.target.closest("button,input,textarea"))return;catalogDrag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,axis:"",start:performance.now()};});
  catalogHost.addEventListener("pointermove",function(e){if(!catalogDrag||e.pointerId!==catalogDrag.id)return;var d=catalogDrag,dx=e.clientX-d.x,dy=e.clientY-d.y;if(!d.axis&&Math.max(Math.abs(dx),Math.abs(dy))>12){d.axis=Math.abs(dx)>Math.abs(dy)*1.3?"x":"y";if(d.axis==="x")try{catalogHost.setPointerCapture(e.pointerId);}catch(_){}}if(d.axis==="x"){d.dx=dx;if(e.cancelable)e.preventDefault();}});
  function catalogFinish(e,cancel){if(!catalogDrag||e.pointerId!==catalogDrag.id)return;var d=catalogDrag;catalogDrag=null;if(d.axis!=="x")return;catalogSuppress=Date.now()+350;if(cancel||Math.abs(d.dx)<Math.min(90,root.clientWidth*.22)&&!(Math.abs(d.dx)>35&&Math.abs(d.dx)/Math.max(1,performance.now()-d.start)>.5))return;var i=model.tabs.findIndex(function(c){return c.id===model.top(state.cat);})+(d.dx<0?1:-1);var t=root.querySelectorAll("#cats .tab")[i];if(t){t.click();t.scrollIntoView({block:"nearest",inline:"center"});}}
  catalogHost.addEventListener("pointerup",function(e){catalogFinish(e,false);});catalogHost.addEventListener("pointercancel",function(e){catalogFinish(e,true);});catalogHost.addEventListener("lostpointercapture",function(e){if(e.target===catalogHost)catalogFinish(e,true);});catalogHost.addEventListener("click",function(e){if(Date.now()<catalogSuppress){e.preventDefault();e.stopPropagation();}},true);
  function catalogKey(){return state.source+"|"+state.cat+"|"+JSON.stringify(Object.keys(state.filters).sort().map(function(k){return [k,state.filters[k]];}));}

  function loadCatalog(refresh) {
    autoFailed=false;
    var key = catalogKey();
    var box = root.querySelector("#catalog");
    if (!refresh && HomeCache.data[key] && HomeCache.data[key].items.length) {
      ++state.reqId; state.loading = false;
      var c = HomeCache.data[key];
      state.items = c.items; state.page = c.page; state.hasMore = c.hasMore;
      renderGrid();persistHomeRender();
      return Promise.resolve(true);
    }
    var previousItems=state.items,previousPage=state.page,previousMore=state.hasMore,keep=!!(box.querySelector(".card-grid .card")&&root.__catalogRenderedKey===key);
    if(!keep){state.page = 1; state.items = []; state.hasMore = false;}
    state.loading = true;
    var req = ++state.reqId;
    if(!keep)showCatalogSkeleton();
    return call("source.catalog", { source: state.source, page: 1, category: state.cat, filters:state.filters }).then(function (res) {
      if (req !== state.reqId || !root.__alive) return false;
      state.loading = false;state.page=1;
      state.items = Array.isArray(res) ? res : (res && res.items) || [];
      state.hasMore = !!(res && res.hasMore);
      HomeCache.data[key] = { items: state.items, page: 1, hasMore: state.hasMore };
      if (res && res.warning) toast(res.warning);
      renderGrid();persistHomeRender();return true;
    }).catch(function (e) {
      if (req !== state.reqId || !root.__alive) return false;
      state.loading = false;
      if(keep){state.items=previousItems;state.page=previousPage;state.hasMore=previousMore;toast("刷新失败，保留上次首页："+e.message);return false;}
      box.innerHTML = "";
      box.appendChild(errorView("加载失败：" + e.message, function () { loadCatalog(true); }));return false;
    });
  }

  function persistHomeRender(){if(!root.__alive||!root.isConnected||!state.source)return;var m=SourceInfo[state.source]||{};saveHomeSnapshot({schema:1,source:state.source,name:root.querySelector("#src-chip span").textContent,module:{id:m.id,name:m.name,displayName:m.displayName,baseUrl:m.baseUrl,hosts:m.hosts,capabilities:m.capabilities},cats:state.cats,cat:state.cat,filters:state.filters,page:state.items.length>120?1:state.page,hasMore:state.hasMore||state.items.length>120,items:state.items.slice(0,120)});}
  function renderGrid() {
    root.__catalogRenderedKey=catalogKey();
    var box = root.querySelector("#catalog");
    box.innerHTML = "";
    if (!state.items.length && !state.hasMore) {
      box.innerHTML = emptyView("该分类暂无内容", "film");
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
    enabled.forEach(function (m) {
      var row = el('<div class="set-item clickable" style="border-radius:10px">' +
        '<div class="store-icon">' + esc((m.displayName || m.name || "?").charAt(0)) + "</div>" +
        '<div class="set-body"><div class="set-label">' + esc(m.displayName || m.name) + "</div>" +
        '<div class="set-sub">' + esc(m.description || "") + "</div></div>" +
        (m.id === state.source ? icon("check", "set-icon") : "") + "</div>");
      if (m.id === state.source) row.classList.add("source-selected");
      row.onclick = function () {
        sh.close();
        if (m.id === state.source) return;
        state.source = m.id;state.cats=[];state.cat="";state.filters={};model=homeCategoryModel([]);renderFilters();root.querySelector("#cats").replaceChildren();root.querySelector("#catalog").replaceChildren();root.scrollTop=0;
        Settings.set("currentSource", m.id);
        if(window.WatchTogether)WatchTogether.view("home",{source:state.source});
        setChip(m.displayName || m.name);
        HomeCache.cats = null;
        loadCats();
      };
      body.appendChild(row);
    });
    var refresh = el('<button type="button" class="btn btn-block home-refresh-action" style="margin-top:10px">'+icon("refresh")+'刷新首页</button>');
    refresh.onclick=function(){sh.close();if(!state._enabled||!state._enabled.length)init();else if(!state.cats.length)loadCats(true);else loadCatalog(true);};
    body.appendChild(refresh);
    if(App.platform==="android"){
      var diagnostic=el('<button type="button" class="btn btn-block" style="margin-top:10px">'+icon("copy")+'复制封面诊断</button>');
      diagnostic.onclick=function(){call("device.posterDiagnostics").then(function(report){return call("device.copy",{text:String(report||"暂无封面诊断")});}).then(function(){toast("封面诊断已复制");},function(e){toast("无法读取诊断："+e.message);});};body.appendChild(diagnostic);
    }
    var manage = el('<button class="btn btn-block" style="margin-top:10px">' + icon("settings") + "管理视频源</button>");
    manage.onclick = function () { sh.close(); Router.push("sources"); };
    body.appendChild(manage);
    var sh = sheet({ title: "切换视频源", body: body });
    var selected = body.querySelector(".source-selected");
    if (selected) requestAnimationFrame(function () {
      sh.body.scrollTop = Math.max(0, selected.getBoundingClientRect().top - sh.body.getBoundingClientRect().top + sh.body.scrollTop - (sh.body.clientHeight - selected.offsetHeight) / 2);
    });
  }

  infiniteScroll(root, function(){if(!autoFailed)loadMore();});
  pullRefresh(root, function () { if(!state.source)return false;HomeCache.data[catalogKey()] = null; return loadCatalog(true); });
  init();
};

function dramaCard(d, source) {
  var card = el('<div class="card">' +
    '<div class="card-cover">' + coverImg(d.cover || d.coverUrl || d.poster || d.pic, coverBase(source,d.coverReferer || d.referer || ""), d.title || d.name) +
    (d.remark ? '<div class="card-remark">' + esc(d.remark) + "</div>" : "") +
    (d.onlineDate ? '<div class="card-badge">' + esc(String(d.onlineDate).slice(0, 4)) + "</div>" : "") +
    "</div>" +
    '<div class="card-title" title="'+esc(d.title || d.name || "")+'">' + esc(d.title || d.name || "") + "</div>" +
    '<small class="card-linear-meta">' + esc([d.remark, d.onlineDate ? String(d.onlineDate).slice(0,4) : "", d.subtitle || d.typeName || ""].filter(Boolean).join(" · ") || "查看影视详情") + "</small></div>");
  sourceCover(card.querySelector(".card-cover"),d,source);
  card.onclick = function () {
    animateSharedCover(card.querySelector(".card-cover"),function(){Router.push("detail", { source: source, sourceId: d.sourceId || String(d.id||"").replace(new RegExp("^"+source+":"),""), drama: d });});
  };
  return card;
}

/* ================= SEARCH ================= */
Pages.search = function(root,params){
  root.classList.add("search-page","search-pager-page");
  var modules=[], tabs=[], active=0, generation=0, keyword="", states=[], views=[], allBatch=false, ready;
  root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><div class="searchbar">'+icon("search")+'<input id="q" placeholder="搜索影视…" enterkeyhint="search"></div><button class="btn btn-primary btn-sm" id="go">搜索</button></div><div class="search-scope-row"><div class="search-scope-tabs" role="tablist" aria-label="搜索范围"></div><button class="scope-expand" hidden>展开全部 '+icon("chevDown")+'</button></div><div class="search-pager"><div class="search-track"></div><div class="search-history-pane"></div></div>';
  var input=root.querySelector("#q"), tabbar=root.querySelector(".search-scope-tabs"), viewport=root.querySelector(".search-pager"), track=root.querySelector(".search-track"), history=root.querySelector(".search-history-pane");
  root.querySelector("#back").onclick=function(){Router.back();};
  var expand=root.querySelector(".scope-expand");expand.hidden=!isDesktop();expand.onclick=function(){showScopes(expand,false);};
  var jumpSelection=0;
  function currentGroupIndex(){if(!tabs[0]||!keyword)return -1;if(jumpSelection)return jumpSelection;var pane=tabs[0].pane,pr=pane.getBoundingClientRect(),line=pr.top+Math.min(32,pr.height/4),best=-1;if(pane.scrollTop>0&&pane.scrollTop+pane.clientHeight>=pane.scrollHeight-2){var last=allOrder().slice(-1)[0];return states.indexOf(last)+1;}allOrder().forEach(function(x){var i=states.indexOf(x),v=x.views.find(function(v){return pane.contains(v.box);});if(v){var r=v.box.getBoundingClientRect();if(r.top<=line&&r.bottom>pr.top)best=i+1;else if(best<0&&r.bottom>pr.top&&r.top<pr.bottom)best=i+1;}});return best;}
  function showScopes(anchor,jump){if(!tabs.length)return;var body=el('<div class="scope-menu"><div class="app-menu-caption">'+(jump?"定位到全部结果中的视频源":"切换搜索范围")+'</div><div class="scope-menu-list"></div></div>');var list=body.lastChild,highlight=jump?currentGroupIndex():active;
    (jump?allOrder().map(function(x){return tabs[states.indexOf(x)+1];}):tabs).forEach(function(t,j){var i=jump?tabs.indexOf(t):j,x=states[i-1];var b=el('<button class="app-menu-option'+(highlight===i?' chosen':'')+'"><span>'+esc(t.name)+'</span>'+ (jump&&x?'<small>'+x.items.length+' 部</small>':(!jump&&active===i?icon("check"):icon("chevRight")))+'</button>');b.onclick=function(){sh.close();if(!jump){select(i,true);return;}if(!keyword||!states[i-1])return;build(0);var pane=tabs[0].pane,group=states[i-1].views.find(function(v){return pane.contains(v.box);});if(group){jumpSelection=i;pane.scrollTo({top:pane.scrollTop+group.box.getBoundingClientRect().top-pane.getBoundingClientRect().top-8,behavior:"smooth"});}};list.appendChild(b);});
    var sh=sheet({title:jump?"跳转到视频源":"全部搜索范围",body:body,menuAnchor:anchor});var selected=list.querySelector(".chosen");if(selected)requestAnimationFrame(function(){var sc=sh.body;sc.scrollTop+=selected.getBoundingClientRect().top-sc.getBoundingClientRect().top-(sc.clientHeight-selected.offsetHeight)/2;});}
  function alive(id){return root.__alive!==false&&id===generation;}
  function select(index,animate,remote){
    if(!tabs.length)return; active=Math.max(0,Math.min(tabs.length-1,index));
    track.classList.toggle("no-slide",!animate);track.style.transform="translateX("+(-active*100)+"%)";
    tabs.forEach(function(t,i){t.button.classList.toggle("active",i===active);t.button.setAttribute("aria-selected",String(i===active));t.button.tabIndex=i===active?0:-1;t.pane.setAttribute("aria-hidden",String(i!==active));t.pane.inert=i!==active;});
    var b=tabs[active].button;tabbar.scrollLeft=Math.max(0,b.offsetLeft+(b.offsetWidth-tabbar.clientWidth)/2);
    if(keyword){ensureActive();scheduleSearchFill();}if(root.__syncTop)root.__syncTop();if(animate&&!remote&&window.WatchTogether)WatchTogether.view("search",{scope:active===0?"all":tabs[active].m.id});
  }
  function setup(list){
    modules=(list||[]).filter(function(m){return m.enabled;});
    var current=Settings.get("currentSource", ""), idx=modules.findIndex(function(m){return m.id===current;});
    if(idx>0)modules.unshift(modules.splice(idx,1)[0]);
    modules.forEach(function(m){SourceInfo[m.id]=m;});
    tabs=[{name:"全部"}].concat(modules.map(function(m){return {name:m.displayName||m.name||m.id,m:m};}));
    tabbar.innerHTML="";track.innerHTML="";
    tabs.forEach(function(t,i){
      t.button=el('<button class="scope-tab" role="tab" id="scope-'+i+'" aria-controls="scope-pane-'+i+'">'+esc(t.name)+(i===0?'<span class="scope-all-arrow" aria-hidden="true">'+icon("chevDown")+'</span>':"")+'</button>');
      t.button.onclick=function(){if(i===0&&active===0){showScopes(t.button,true);return;}select(i,true);};t.button.onkeydown=function(e){if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();select(active+(e.key==="ArrowRight"?1:-1),true);tabs[active].button.focus();}};tabbar.appendChild(t.button);
      t.pane=el('<div class="search-result-pane" role="tabpanel" id="scope-pane-'+i+'" aria-labelledby="scope-'+i+'"></div>');track.appendChild(t.pane);
      infiniteScroll(t.pane,function(){if(keyword&&!allBatch&&!states.some(function(x){return x.loading;}))next(i);},function(){return active===i&&!!keyword;});
      if(i===0){["wheel","touchstart","pointerdown","keydown"].forEach(function(k){t.pane.addEventListener(k,function(){jumpSelection=0;},{passive:true});});}
      t.pane.addEventListener("scroll",function(){if(queued)return;queued=true;requestAnimationFrame(function(){queued=false;if(active===i&&keyword&&t.pane.scrollTop>0&&t.pane.scrollTop+t.pane.clientHeight>=t.pane.scrollHeight-100)next(i);});},{passive:true});
      t.pane.addEventListener("wheel",function(e){if(active===i&&keyword&&e.deltaY>0&&t.pane.scrollTop+t.pane.clientHeight>=t.pane.scrollHeight-3)next(i);},{passive:true});
    });
    select(params&&params.scope==="all"?0:modules.length?1:0,false);
  }
  function scheduleSearchFill(){var t=tabs[active];if(t&&t.pane.__checkPagination)t.pane.__checkPagination();}
  root.__checkPagination=scheduleSearchFill;
  function loadModules(){tabbar.innerHTML='<span class="scope-loading">正在读取视频源…</span>';return call("modules.list").then(setup).catch(function(e){tabbar.innerHTML="";tabbar.appendChild(errorView(e.message,function(){ready=loadModules();}));throw e;});}
  ready=loadModules();ready.catch(function(){});root.__watchView=function(v){ready.then(function(){if(!root.__alive||!root.isConnected)return;var i=v.scope==="all"?0:tabs.findIndex(function(t){return t.m&&t.m.id===v.scope;});if(i>=0)select(i,true,true);}).catch(function(){});};
  function renderHistory(){var id=generation;call("searchHistory.list").then(function(list){if(!alive(id)||keyword)return;history.innerHTML='<div class="search-history"><div class="hd">搜索历史 <span class="sp"></span><button class="btn btn-sm" id="clear-h">清空</button></div><div class="tag-cloud"></div></div>';var box=history.querySelector(".tag-cloud");(list||[]).forEach(function(q){var c=el('<div class="history-chip"><button class="chip">'+esc(q)+'</button><button class="history-delete" aria-label="删除搜索历史：'+esc(q)+'">'+icon("close")+'</button></div>');c.firstChild.onclick=function(){input.value=q;search();};c.lastChild.onclick=function(){call("searchHistory.remove",{query:q}).then(renderHistory).catch(function(e){toast(e.message);});};box.appendChild(c);});history.querySelector("#clear-h").onclick=function(){call("searchHistory.clear").then(renderHistory);};}).catch(function(){});}
  function group(x,all){
    var box=el('<section class="search-group"><div class="search-group-head"><strong>'+esc(x.m.displayName||x.m.name||x.m.id)+'</strong><span class="search-count"></span></div><div class="card-grid"></div><div class="search-group-footer"><span class="search-status"></span><button class="btn btn-sm search-more">加载更多</button></div></section>');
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
    return call("source.search",{source:x.m.id,query:keyword,page:x.page+1}).then(function(res){if(!alive(id))return;var list=Array.isArray(res)?res:res&&res.items||[];var added=0;list.forEach(function(d){if(!d)return;var key=d.sourceId!=null?String(d.sourceId):d.id!=null?String(d.id):JSON.stringify([d.title||d.name,d.cover||d.coverUrl]);if(x.seen.has(key))return;x.seen.add(key);x.items.push(d);added++;});x.page++;x.more=!!(res&&res.hasMore)&&added>0;x.warning=res&&res.warning||"";if(res&&res.hasMore&&!added)x.warning="该来源未返回新结果，已停止重复分页";}).catch(function(e){if(alive(id)){if(e.loginRequired){x.accountBlocked=true;x.more=false;x.error="";}else x.error=e.message||String(e);}}).finally(function(){if(alive(id)){x.loading=false;update(x);scheduleSearchFill();}});
  }
  function batch(first){
    if(allBatch)return;var id=generation,pending=states.filter(function(x){return x.more&&!x.loading&&!x.error&&(!first||x.page===0);});if(!pending.length)return;
    allBatch=true;update(pending[0]);var cursor=0;
    function worker(){if(!alive(id)||cursor>=pending.length)return Promise.resolve();var x=pending[cursor++];if(first&&x.page>0)return worker();return load(x,id).then(worker);}
    Promise.all(Array.from({length:Math.min(4,pending.length)},worker)).finally(function(){if(alive(id)){allBatch=false;states.forEach(update);scheduleSearchFill();}});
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
  root.__resume=function(){if(!savedScroll)return;var saved=savedScroll;function restore(){if(!root.isConnected)return;tabs.forEach(function(t,i){t.pane.scrollTop=saved.panes[i]||0;});history.scrollTop=saved.history;tabbar.scrollLeft=saved.tabbar;if(root.__syncTop)root.__syncTop();}restore();requestAnimationFrame(restore);};
  root.querySelector("#go").onclick=search;input.addEventListener("keydown",function(e){if(e.key==="Enter")search();});renderHistory();if(params&&params.query){input.value=params.query;search();}else setTimeout(function(){if(root.isConnected)input.focus();},150);
};

/* ================= DETAIL ================= */
Pages.detail = function (root, params) {
  var source = params.source, sourceId = params.sourceId;
  root.classList.add("detail-page");
  var summary = params.drama || {};
  var state = { drama: null, chapters: [], fav: false, progress: {}, history: null, rangeStart: 0 };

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
      '<span class="topbar-title">影视详情</span><button type="button" class="icon-btn detail-browser" id="detail-browser" title="在浏览器中打开" aria-label="在浏览器中打开影视详情">'+icon("external")+'</button></div>' +
      '<div class="detail-hero"><div class="bg" style="background-image:url(\'' + esc(px(cover, d.coverReferer || d.referer || "")) + '\')"></div>' +
      '<div class="fg">' +
      '<div class="detail-cover">' + coverImg(cover, d.coverReferer || d.referer || "", d.title || d.name) + "</div>" +
      '<div class="detail-info"><div class="detail-kicker">影视详情 / FILM</div><div class="detail-title">' + esc(d.title || d.name || "加载中…") + "</div>" +
      '<div class="detail-meta" id="meta"></div><div class="detail-tags" id="tags"></div></div></div></div>' +
      '<div class="detail-content"><div class="detail-actions" id="actions"></div>' +
      '<div class="detail-desc" id="desc"></div>' +
      '<div id="eps"></div></div>';
    sourceCover(root.querySelector(".detail-cover"),d,source);bindTitleCopy(root.querySelector(".detail-title"),d.title||d.name);
    root.querySelector("#back").onclick = function () { Router.back(); };
    var browser=root.querySelector("#detail-browser");browser.onclick=function(){var url=detailWebUrl(state.drama||summary);if(!url){toast("该视频源未提供可访问的网页详情地址");return;}call("device.openExternal",{url:url}).catch(function(e){toast(e.message);});};
    topbarScrollWatch(root);
  }

  function renderInfo() {
    var d = state.drama;
    var meta = [];
    if (d.onlineDate) meta.push(esc(d.onlineDate));
    if (d.categoryName) meta.push(esc(d.categoryName));
    if (d.totalEpisode || d.episodeCount) meta.push("共 " + (d.totalEpisode || d.episodeCount) + " 集");
    if (d.channelName) meta.push(esc(d.channelName));
    if (d.heat) meta.push("热度 " + esc(d.heat));
    root.querySelector("#meta").innerHTML = meta.join(" · ");
    var tags = root.querySelector("#tags");
    (d.tags || []).slice(0, 6).forEach(function (t) {
      tags.appendChild(el('<span class="t">' + esc(t) + "</span>"));
    });
    var descText = d.desc || d.intro || "";
    var desc = root.querySelector("#desc");
    if (descText) {
      desc.innerHTML = '<div class="detail-section-label">故事简介</div><div class="txt">' + esc(descText) + '</div><span class="more">展开</span>';
      desc.querySelector(".more").onclick = function () {
        desc.classList.toggle("open");
        this.textContent = desc.classList.contains("open") ? "收起" : "展开";
      };
    }
    renderActions();
    renderEps();
  }

  function renderActions() {
    var box = root.querySelector("#actions");
    box.innerHTML = "";
    var resume = state.history;
    var label = "播放";
    var idx = 0;
    if (resume && resume.chapterId) {
      for (var i = 0; i < state.chapters.length; i++) {
        if (state.chapters[i].id === resume.chapterId) {
          idx = i;
          label = "续播 " + (resume.chapterTitle || state.chapters[i].title || "");
          break;
        }
      }
    }
    var playBtn = el('<button class="btn btn-primary" style="flex:1">' + icon("play") + esc(label) + "</button>");
    playBtn.onclick = function () { openPlayer(idx); };
    if (!state.chapters.length) playBtn.disabled = true;
    box.appendChild(playBtn);
    var favBtn = el('<button class="btn">' + icon(state.fav ? "heart" : "heartO") + (state.fav ? "已收藏" : "收藏") + "</button>");
    favBtn.onclick = function () {
      var d = state.drama;
      if (state.fav) {
        call("fav.remove", { ids: [d.id] }).then(function () {
          state.fav = false; renderActions(); toast("已取消收藏");
        });
      } else {
        call("fav.add", { item: {
          dramaId: d.id, source: source, sourceId: sourceId,
          title: d.title || d.name, cover: d.cover || d.coverUrl || "", coverReferer: d.coverReferer || d.referer || "",
          sourceName: d.channelName || source, totalEpisode: d.totalEpisode || state.chapters.length
        } }).then(function () {
          state.fav = true; renderActions(); toast("已收藏");
        });
      }
    };
    box.appendChild(favBtn);
    if(state.chapters.length){var dl=el('<button class="btn">缓存</button>');dl.onclick=function(){cacheEpisodeSheet(source,state.drama,state.chapters);};box.appendChild(dl);}
  }

  function renderEps() {
    var box = root.querySelector("#eps");
    box.innerHTML = "";
    if (!state.chapters.length) return;
    var head = el('<div class="section-head"><span class="t">集数</span><span class="s">' + state.chapters.length + " 集</span></div>");
    box.appendChild(head);
    var GROUP = 30;
    var ids=state.chapters.map(function(_,i){return i;});if(state.episodeReversed)ids.reverse();
    head.appendChild(episodeOrderButton(function(on){state.episodeReversed=on;state.rangeStart=0;renderEps();},state.episodeReversed));
    if (state.chapters.length > GROUP) {
      var rt = el('<div class="range-tabs"></div>');
      for (var s = 0; s < state.chapters.length; s += GROUP) {
        (function (start) {
          var end = Math.min(start + GROUP, state.chapters.length);
          var b = el('<button class="rt' + (start === state.rangeStart ? " active" : "") + '">' + (ids[start]+1) + "-" + (ids[end-1]+1) + "</button>");
          b.onclick = function () {
            state.rangeStart = start;
            rt.querySelectorAll(".rt").forEach(function (x) { x.classList.remove("active"); });
            b.classList.add("active");
            renderGrid();
          };
          rt.appendChild(b);
        })(s);
      }
      box.appendChild(rt);
    }
    var grid = el('<div class="ep-grid"></div>');
    box.appendChild(grid);
    function renderGrid() {
      grid.innerHTML = "";
      var longTitles = state.chapters.filter(function (c) {
        return c.title && !/^第\s*\d+\s*集$/.test(c.title) && !/^\d+$/.test(c.title);
      }).length > state.chapters.length / 2;
      var end = Math.min(state.rangeStart + GROUP, state.chapters.length);
      for (var i = state.rangeStart; i < end; i++) {
        (function (idx) {
          var c = state.chapters[idx];
          var watched = !!state.progress[state.drama.id + "|" + c.id];
          var b = el('<button class="ep-btn' + (longTitles ? " long" : "") + (watched ? " watched" : "") + '">' +
            esc(longTitles ? c.title : (c.currentEpisode || idx + 1)) + "</button>");
          episodeCacheBadge(b,source,state.drama,c);b.onclick = function () { openPlayer(idx); };
          grid.appendChild(b);
        })(ids[i]);
      }
    }
    renderGrid();pollEpisodeCache();
  }

  function openPlayer(idx) {
    Player.open({
      source: source, drama: state.drama, chapters: state.chapters, index: idx,
      history: state.history
    });
  }

  function load() {
    renderShell();
    root.querySelector("#eps").innerHTML = '<div class="loading-box"><div class="spinner"></div></div>';
    Promise.all([
      call("source.detail", { source: source, sourceId: sourceId }),
      call("fav.contains", { dramaId: summary.id || source + ":" + sourceId }).catch(function () { return false; }),
      call("progress.all").catch(function () { return {}; }),
      call("history.list", {}).catch(function () { return []; })
    ]).then(function (rs) {
      var res = rs[0] || {};
      state.result = res;
      state.drama = res.drama || summary;
      state.chapters = res.chapters || [];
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
    }).catch(function (e) {
      root.querySelector("#eps").innerHTML = "";
      root.querySelector("#eps").appendChild(errorView("详情加载失败：" + e.message, load));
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
    '<button class="icon-btn" id="search">' + icon("search") + "</button>" +
    '<button class="icon-btn" id="edit">' + icon("edit") + "</button>" +
    '<button class="icon-btn danger" id="clear">' + icon("trash") + "</button></div>" +
    '<div id="searchrow" style="display:none;padding:0 14px 8px"><div class="searchbar">' + icon("search") +
    '<input id="q" placeholder="搜索历史…"></div></div>' +
    '<div id="manage"></div><div class="rowlist" id="list"></div>';
  topbarScrollWatch(root);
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
    root.querySelector("#edit").innerHTML = icon(state.edit ? "close" : "edit");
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

  root.querySelector("#edit").onclick = function () {
    state.edit = !state.edit;
    state.selected = {};
    render();
  };
  root.querySelector("#clear").onclick = function () {
    if (!state.allItems.length) return;
    confirmDlg({ title: "清空历史", body: "删除全部播放历史？此操作不可恢复。", danger: true, okText: "全部删除" }).then(function (ok) {
      if (ok) call("history.clear").then(function () { state.selected = {}; load(); toast("已清空"); });
    });
  };
  root.querySelector("#search").onclick = function () {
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
 var bar=el('<div class="library-date-tabs" role="tablist" aria-label="观看日期时间轴"></div>');header.appendChild(bar);if(!isDesktop()){var measure=function(){header.style.setProperty("--library-title-height",top.getBoundingClientRect().height+"px");};requestAnimationFrame(measure);if(window.ResizeObserver)new ResizeObserver(measure).observe(top);}var days=["all"],touch=null,raf=0,scrollLock=0;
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
 function drawRows(list,row,edit){if(edit){state.items.forEach(function(it){list.appendChild(row(it));});return;}var groups=new Map();state.items.forEach(function(it){var k=libraryDay(it[field]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(it);});days.slice(1).forEach(function(k){var entries=groups.get(k)||[];var h=el('<div class="library-day-heading"><i></i><strong></strong><span></span></div>');h.dataset.libraryDay=k;h.querySelector("strong").textContent=label(k);h.querySelector("span").textContent=entries.length+" 项";list.appendChild(h);if(!entries.length)list.appendChild(el('<div class="library-day-empty">当天没有记录</div>'));entries.forEach(function(it){list.appendChild(row(it));});});var pad=el('<div class="library-end-space" aria-hidden="true"></div>');list.appendChild(pad);requestAnimationFrame(function(){if(!root.isConnected)return;var last=Array.from(list.querySelectorAll("[data-library-day]")).pop();if(last)pad.style.height=Math.max(0,root.clientHeight-header.offsetHeight-(list.getBoundingClientRect().bottom-last.getBoundingClientRect().top)+pad.offsetHeight-15)+"px";});}
 return {drawRows:drawRows,update:function(){var now=new Date(),y=new Date(now);y.setDate(y.getDate()-1);days=["all"].concat(Array.from(new Set([libraryDay(now.getTime()),libraryDay(y.getTime())].concat(state.allItems.map(function(it){return libraryDay(it[field]);})))).sort(function(a,b){if(a==="unknown")return 1;if(b==="unknown")return -1;return b.localeCompare(a);}));if(!days.includes(state.day))state.day="all";state.items=state.allItems.slice();var sig=days.join("|");if(bar.dataset.signature!==sig){bar.dataset.signature=sig;bar.replaceChildren();days.forEach(function(k){var b=el('<button class="library-node" role="tab"><span></span><i></i></button>');b.dataset.day=k;b.querySelector("span").textContent=label(k);b.onclick=function(){pick(k);};bar.appendChild(b);});}setActive(state.day,false);}};
}

/* ================= FAVORITES ================= */
Pages.favorites = function (root) {
  var state = { edit: false, selected: {}, items: [], allItems:[], query: "", day:"all" };
  root.innerHTML =
    '<div class="topbar"><span class="topbar-title">我的收藏</span>' +
    '<button class="icon-btn" id="search">' + icon("search") + "</button>" +
    '<button class="icon-btn" id="edit">' + icon("edit") + "</button>" +
    '<button class="icon-btn danger" id="clear">' + icon("trash") + "</button></div>" +
    '<div id="searchrow" style="display:none;padding:0 14px 8px"><div class="searchbar">' + icon("search") +
    '<input id="q" placeholder="搜索收藏…"></div></div>' +
    '<div id="manage"></div><div class="rowlist" id="list"></div>';
  topbarScrollWatch(root);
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
    root.querySelector("#edit").innerHTML = icon(state.edit ? "close" : "edit");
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
  root.querySelector("#edit").onclick = function () { state.edit = !state.edit; state.selected = {}; render(); };
  root.querySelector("#clear").onclick = function () {
    if (!state.allItems.length) return;
    confirmDlg({ title: "清空收藏", body: "移除全部收藏？此操作不可恢复。", danger: true, okText: "全部移除" }).then(function (ok) {
      if (ok) call("fav.clear").then(function () { state.selected = {}; load(); toast("已清空"); });
    });
  };
  root.querySelector("#search").onclick = function () {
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

Pages.settings = function (root) {
  root.innerHTML = '<div class="topbar"><span class="topbar-title">设置</span></div><div id="groups"></div>';

  var g = root.querySelector("#groups");

  var g1 = el('<div class="set-group"><div class="set-group-title">内容</div></div>');
  g1.appendChild(setItem({ icon: "grid", label: "视频源", sub: "安装、更新、编辑、排序视频源", arrow: true, onClick: function () { Router.push("sources"); } }));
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

  var g2 = el('<div class="set-group"><div class="set-group-title">播放</div></div>');
  g2.appendChild(setItem({ icon: "play", label: "播放设置", sub: "倍速、手势、解码、画质增强、定时关闭等", arrow: true, onClick: function () { Router.push("playback"); } }));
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
  g3.appendChild(setItem({icon:"grid",label:"外观主题",sub:"十五套完整外观 · 实时预览",value:(APPEARANCES.find(function(a){return a.id===Settings.get("appearance","studio");})||APPEARANCES[0]).name.split(" · ")[0],arrow:true,onClick:function(){Router.push("appearance");}}));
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
  root.classList.add("appearance-page");
  var current=Settings.get("appearance","studio"),selected=current,view="home";
  root.innerHTML='<div class="topbar"><button class="icon-btn" id="back">'+icon("back")+'</button><span class="topbar-title">外观主题</span></div><div class="appearance-wrap"><div class="appearance-heading"><div class="appearance-eyebrow">YOUR VIEWING SPACE</div><h2>选择你的观影空间</h2><p>布局、配色、列表、导航与弹窗随外观统一切换，原有深浅色设置仍然有效。</p></div><div class="appearance-gallery"><div class="appearance-selector"><div class="appearance-selector-head"><strong>主题收藏</strong><small>15 套 · 选择后预览</small></div><div class="appearance-choices" role="group" aria-label="外观"></div></div><div class="appearance-live"><div class="appearance-preview-head"><strong>实时预览</strong><span>示例内容 · 本地渲染</span></div><div class="appearance-view-tabs" role="group"></div><div class="appearance-frame-shell"><iframe title="实时外观预览" sandbox="allow-same-origin" class="appearance-frame"></iframe></div><div class="appearance-apply"><span id="appearance-status"></span><button class="btn btn-primary" id="appearance-apply">应用外观</button></div></div></div></div>';
  var choices=root.querySelector(".appearance-choices"),viewTabs=root.querySelector(".appearance-view-tabs"),frame=root.querySelector("iframe"),apply=root.querySelector("#appearance-apply"),status=root.querySelector("#appearance-status");
  var options=APPEARANCES;
  options.forEach(function(o){var b=el('<button class="appearance-choice" data-appearance="'+o.id+'"><div class="appearance-swatch '+o.id+'"><i></i><i></i><i></i></div><div><strong>'+o.name+'</strong><small>'+o.desc+'</small></div><span class="appearance-check">'+icon("check")+'</span></button>');b.onclick=function(){selected=o.id;draw();};choices.appendChild(b);});
  [{id:"home",name:"首页"},{id:"search",name:"搜索"},{id:"detail",name:"详情"},{id:"player",name:"播放"},{id:"settings",name:"设置"},{id:"library",name:"收藏 / 历史"},{id:"menus",name:"菜单 / 气泡"},{id:"dialogs",name:"确认弹窗"},{id:"playerSettings",name:"播放器设置"}].forEach(function(o){var b=el('<button class="chip" data-preview="'+o.id+'">'+o.name+'</button>');b.onclick=function(){view=o.id;draw();};viewTabs.appendChild(b);});
  function posters(){return '<div class="card-grid">'+["远山来信","海风与夜","光影纪行","冬日回声","城市之间","慢慢走"].map(function(t,i){return '<div class="card"><div class="card-cover preview-poster poster-'+i+'"><span>0'+(i+1)+'</span><div class="preview-poster-title">'+t+'</div></div><div class="card-title">'+t+'</div></div>';}).join("")+'</div>';}
  function eps(){return '<div class="section-head"><span class="t">集数</span><span class="s">12 集</span></div><div class="ep-grid">'+Array.from({length:12},function(_,i){return '<button class="ep-btn'+(i===1?' active':'')+'">'+(i+1)+'</button>';}).join("")+'</div>';}
  function top(title){return '<div class="topbar"><button class="icon-btn">'+icon("back")+'</button><span class="topbar-title">'+title+'</span></div>';}
  function nav(){return '<nav class="tabbar">'+NAV.map(function(n){return '<button class="nav-item'+(n.id===(view==="settings"?"settings":view==="library"?"favorites":"home")?' active':'')+'">'+icon(n.icon)+'<span>'+n.label+'</span></button>';}).join("")+'</nav>';}
  function sample(){
    if(view==="menus")return top("菜单预览")+'<div style="padding:12px">'+posters()+'</div><div class="sheet center player-anchor-v12 app-anchor-menu open" style="--menu-left:12px;--menu-width:calc(100% - 24px);--anchor-edge:55px;--menu-max-height:75%;--arrow-x:65%;--menu-opacity:1"><div class="sheet-title"><span>影视菜单</span><span class="sp"></span><button class="icon-btn">'+icon("close")+'</button></div><div class="sheet-body"><div class="scope-menu-list">'+[["download","保存图片"],["copy","复制名称"],["heartO","收藏影视"],["settings","更多设置"]].map(function(x){return '<button class="app-menu-option">'+icon(x[0])+'<span>'+x[1]+'</span></button>';}).join("")+'</div></div></div>';
    if(view==="dialogs")return top("弹窗预览")+posters()+'<div class="dialog-mask"><div class="dialog"><div class="dialog-title">保存外观设置？</div><div class="dialog-body">新外观会应用到所有页面、菜单和播放器组件。</div><div class="dialog-actions"><button class="btn">取消</button><button class="btn btn-primary">确定</button></div></div></div>';
    if(view==="playerSettings")return '<div class="preview-video" style="height:100%;background:var(--bg)"></div><div class="sheet center player-anchor-v12 player-settings-v7 player-settings-v8 open" style="--menu-left:8px;--menu-width:calc(100% - 16px);--anchor-edge:14px;--menu-max-height:95%;--menu-opacity:1;--arrow-x:75%"><div class="sheet-title"><span>播放设置</span><span class="sp"></span><button class="icon-btn">'+icon("close")+'</button></div><div class="category-filter" role="tablist">'+[["grid","操作"],["play","播放"],["cpu","解码"],["spark","画质"],["volume","音效"],["list","弹幕"]].map(function(x,i){return '<button class="chip'+(i===1?' active':'')+'" role="tab">'+icon(x[0])+'<span>'+x[1]+'</span></button>';}).join("")+'</div><div class="sheet-body"><div class="category-panel"><section class="ps-section"><div class="ps-label">播放选项</div><div class="ps-row"><span class="lbl">自动播放下一集</span><div class="switch on"></div></div><div class="ps-row"><span class="lbl">记忆播放进度</span><div class="switch"></div></div><div class="ps-label">默认倍速</div><div class="chips"><button class="chip">0.75×</button><button class="chip active">1.0×</button><button class="chip">1.5×</button></div></section><section class="ps-section"><div class="ps-label">跳过片头</div><div class="custom-range" style="--range-pct:38%"><div class="custom-range-track"><i></i><b></b></div></div></section></div></div></div>';
    if(view==="home")return '<div class="topbar home-topbar"><button class="source-chip">示例视频源 '+icon("chevDown")+'</button><span class="home-topbar-spacer"></span><div class="home-topbar-actions"><button class="btn btn-sm home-search-button">'+icon("search")+'<span>搜索</span></button><button class="btn btn-sm home-category-button">全部分类</button></div></div><div class="catalog-nav"><div class="tabs"><button class="tab active">推荐</button><button class="tab">电影</button><button class="tab">剧集</button><button class="tab">动漫</button></div></div>'+posters();
    if(view==="search")return '<div class="topbar"><div class="searchbar">'+icon("search")+'<input value="光影" readonly></div><button class="btn btn-primary">搜索</button></div><div class="search-scope-tabs"><button class="scope-tab">全部</button><button class="scope-tab active">当前源</button><button class="scope-tab">视频源 B</button></div><section class="search-group"><div class="search-group-head"><strong>当前源</strong><span>6 部</span></div>'+posters()+'</section>';
    if(view==="detail")return top("影视详情")+'<div class="detail-hero"><div class="fg"><div class="detail-cover preview-poster poster-0"><span>01</span></div><div class="detail-info"><div class="detail-kicker">影视详情 / FILM</div><div class="detail-title">远山来信</div><div class="detail-meta">2026 · 剧情 · 12 集</div><div class="detail-tags"><span class="t">温暖</span><span class="t">旅行</span></div></div></div></div><div class="detail-content"><div class="detail-actions"><button class="btn btn-primary" style="flex:1">'+icon("play")+' 播放</button><button class="btn">'+icon("heartO")+' 收藏</button></div><div class="detail-desc"><div class="detail-section-label">故事简介</div><div class="txt">沿着山间小路，一段关于重逢与远方的故事缓缓展开。</div></div><div id="eps">'+eps()+'</div></div>';
    if(view==="player")return '<div class="player-page portrait" style="height:auto;min-height:100%"><div class="player-stage preview-video"><div class="preview-scene">'+icon("play")+'</div><div class="preview-progress"><i></i></div></div><div class="player-info"><div class="pi-head"><div class="pi-kicker"><i></i> 正在观看 <span>NOW PLAYING</span></div><div class="pi-title">远山来信 '+icon("chevRight")+'</div><div class="pi-sub">第 2 集 · 示例视频源</div><div class="player-title-actions"><button class="title-action">'+icon("heartO")+'收藏</button><button class="title-action">'+icon("monitor")+'投屏</button><button class="title-action">'+icon("download")+'缓存</button></div></div><div class="ep-panel-embed"><div class="episode-label">播放线路 <span>2 条</span></div><div class="line-chips route-list"><button class="route-choice active"><span class="route-number">01</span><span class="route-name">高清线路</span></button><button class="route-choice"><span class="route-number">02</span><span class="route-name">备用线路</span></button></div>'+eps()+'</div></div></div>';
    if(view==="settings")return top("设置")+'<div id="groups"><div class="set-group"><div class="set-group-title">内容</div>'+setItem({icon:"grid",label:"视频源",sub:"安装、更新和管理",arrow:true}).outerHTML+setItem({icon:"download",label:"下载管理",arrow:true}).outerHTML+'</div><div class="set-group"><div class="set-group-title">播放</div>'+setItem({icon:"play",label:"播放设置",sub:"手势、倍速、画质",arrow:true}).outerHTML+'</div><div class="set-group"><div class="set-group-title">外观</div>'+setItem({icon:"brightness",label:"外观主题",value:(APPEARANCES.find(function(a){return a.id===selected;})||APPEARANCES[0]).name.split(" · ")[0],arrow:true}).outerHTML+'</div></div>';
    return top("我的片单")+'<div class="rowlist">'+["远山来信","海风与夜","光影纪行"].map(function(t,i){return '<div class="row"><div class="row-cover portrait preview-poster poster-'+i+'"></div><div class="row-body"><div class="row-title">'+t+'</div><div class="row-sub">示例视频源 · 第 '+(i+1)+' 集</div></div><button class="icon-btn">'+icon("play")+'</button></div>';}).join("")+'</div>';
  }
  var previewStyle="";
  try{previewStyle=Array.from(document.styleSheets).filter(function(sheet){return sheet.href&&/app\.css(?:[?#]|$)/.test(sheet.href)||sheet.ownerNode&&sheet.ownerNode.id==="preview-test-css";}).map(function(sheet){return Array.from(sheet.cssRules).map(function(rule){return rule.cssText;}).join("\n");}).join("\n");}catch(_){}
  function draw(){
    choices.querySelectorAll("button").forEach(function(b){var yes=b.dataset.appearance===selected;b.classList.toggle("active",yes);b.setAttribute("aria-pressed",String(yes));});viewTabs.querySelectorAll("button").forEach(function(b){b.classList.toggle("active",b.dataset.preview===view);});
    var cls=(document.body.classList.contains("light")?"light ":"")+(selected==="classic"?"":"appearance-"+selected+" ")+((view==="player"||view==="playerSettings")?"player-open":"");
    frame.srcdoc='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base href="'+esc(location.href)+'">'+(previewStyle?'<style>'+previewStyle+'</style>':'<link rel="stylesheet" href="app.css">')+'<style>body{overflow:hidden}#app{pointer-events:none}.preview-page{position:absolute;inset:0;overflow:auto;padding-bottom:70px}.player-open .preview-page{padding-bottom:0}.preview-page .topbar{position:relative}.preview-page #eps{margin-bottom:16px}.tabbar{display:flex!important}.preview-page .detail-hero{margin-top:8px}</style></head><body data-design="'+esc(selected)+'" class="'+cls+'"><div id="app"><div class="preview-page '+(view==="home"?"home-page":view==="search"?"search-pager-page":"")+'">'+sample()+'</div>'+(view!=="player"&&view!=="playerSettings"?nav():"")+'</div></body></html>';
    apply.disabled=selected===current;apply.textContent=selected===current?"正在使用":"应用外观";status.textContent=selected===current?"当前外观":"预览中 · 尚未保存";
  }
  apply.onclick=function(){var next=selected;apply.disabled=true;call("settings.set",{key:"appearance",value:next}).then(function(){Settings.data.appearance=next;current=next;applyTheme();draw();toast("外观已切换");}).catch(function(e){apply.disabled=false;toast("保存失败："+e.message);});};
  root.querySelector("#back").onclick=function(){Router.back();};draw();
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
    "<div>版本 " + esc(App.info.version || "1.0.7") + " · " + (isDesktop() ? "Windows" : "Android") + "</div>" +
    "<div>数据目录：" + esc(App.info.dataDir || "") + "</div>" +
    '<div style="margin-top:16px;text-align:left;line-height:1.9">' +
    "本应用为开源学习项目，不存储、不上传、不分发任何影视内容，所有内容均来自用户自行安装的第三方视频源模块。" +
    "视频源模块会访问其清单中声明的第三方站点，请只安装可信来源的模块。" +
    "观看内容仅供个人学习交流，请支持正版。模块中的广告、链接等均由第三方提供，请自行鉴别。" +
    "</div></div>";
  [["官方网站","https://uaoan.github.io/UYouMuPlayer/","link"],["开源地址","https://github.com/uaoan/UYouMuPlayer","link"],["QQ群 · 913067425","https://qm.qq.com/q/AEPKLYf7A4","info"]].forEach(function(o){root.querySelector(".about-box").appendChild(setItem({icon:o[2],label:o[0],arrow:true,onClick:function(){externalLink(o[1]);}}));});
  root.querySelector(".about-box").appendChild(setItem({icon:"history",label:"更新日志",sub:"查看各版本的更新内容",arrow:true,onClick:function(){Router.push("updateLog");}}));
  var support=el('<section class="about-support"><h3>支持作者</h3><p>优幕永久免费。赞助完全自愿，不影响任何功能，所得用于持续开发与维护。</p></section>');
  var donate=setItem({icon:"heart",label:"赞助",sub:"查看微信 / 支付宝收款码",arrow:true,onClick:openSponsorSheet});support.appendChild(donate);
  support.appendChild(setItem({icon:"link",label:"爱发电赞助",sub:"其他赞助方式（浏览器打开）",arrow:true,onClick:function(){externalLink("https://afdian.com/a/uaoan");}}));
  root.querySelector(".about-box").appendChild(support);
  root.querySelector("#back").onclick = function () { Router.back(); };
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
  var state = { items: [], query: "", selecting:false, chosen:new Set() };
  root.innerHTML =
    '<div class="topbar"><button class="icon-btn" id="back">' + icon("back") + "</button>" +
    '<span class="topbar-title">视频源</span>' +
    '<button class="icon-btn" id="search">' + icon("search") + "</button>" +
    '<button class="icon-btn" id="add">' + icon("plus") + "</button></div>" +
    '<div id="searchrow" style="display:none;padding:0 14px 8px"><div class="searchbar">' + icon("search") +
    '<input id="q" placeholder="搜索视频源…"></div></div>' +
    '<div class="rowlist" id="list"></div>';
  root.querySelector("#back").onclick = function () { Router.back(); };
  root.querySelector("#add").onclick = showAddSheet;
  root.classList.add("sources-page-v3");
  var fab=el('<button type="button" class="source-add-fab btn btn-primary" aria-label="添加视频源">'+icon("plus")+'<span>添加</span></button>');
  root.appendChild(fab);
  // A fixed element outside the scrolling list, with page ownership and no global timer leak.
  var scrollTimer=0;
  function showFab(){if(!fab.isConnected)return;fab.classList.remove("is-scrolling");fab.removeAttribute("aria-hidden");fab.tabIndex=0;}
  function hideFab(){if(!fab.isConnected)return;fab.classList.add("is-scrolling");fab.setAttribute("aria-hidden","true");fab.tabIndex=-1;clearTimeout(scrollTimer);scrollTimer=setTimeout(showFab,250);}
  // Re-render after a source import may reuse this root: replace its handler rather than accumulate listeners.
  if(root.__sourceFabScroll)root.removeEventListener("scroll",root.__sourceFabScroll);
  root.__sourceFabScroll=hideFab;root.addEventListener("scroll",hideFab,{passive:true});
  fab.onclick=showAddSheet;

  var manage=el('<button class="icon-btn" title="批量管理视频源" aria-label="批量管理视频源">'+icon("trash")+'</button>');root.querySelector("#add").before(manage);var bulk=el('<div class="source-bulk" hidden></div>');root.querySelector("#list").before(bulk);
  manage.onclick=function(){state.selecting=!state.selecting;state.chosen.clear();render();};
  function deleteSources(ids){if(!ids.length)return;confirmDlg({title:"删除视频源",body:"确定卸载 "+ids.length+" 个视频源？"}).then(async function(ok){if(!ok)return;var failed=0;for(var id of ids){try{await call("modules.uninstall",{id:id});}catch(e){failed++;}}state.selecting=false;state.chosen.clear();HomeCache.cats=null;HomeCache.data={};load();toast(failed?failed+" 个删除失败":"删除完成");});}
  function selectedExportIds(ids){
    var installed=new Set(state.items.map(function(m){return m.id;}));
    var chosen=Array.from(new Set(ids)).filter(function(id){return installed.has(id);});
    if(!chosen.length)toast("请先选择视频源");return chosen;
  }
  function exportSources(ids){ids=selectedExportIds(ids);if(!ids.length)return;call("device.exportModules",{ids:ids}).catch(function(e){toast(e.message);});}
  function sourceLan(receive,ids){if(!receive){ids=selectedExportIds(ids);if(!ids.length)return;}openLanTransfer({kind:"modules",receive:receive,ids:ids,onDone:function(){invalidateSourceHome();if(root.isConnected)load();}});}
  function showProbe(){
    var body=el('<div class="source-probe"><div class="probe-intro"><strong>视频源健康检测</strong><p>检测分类与首页目录接口、站点响应延迟和下载样本速度；不代表每一条播放线路均有效。</p></div><div class="probe-progress" role="status"></div><div class="probe-results"></div><button class="btn btn-primary btn-block probe-run">重新测速</button></div>');
    var closed=false,runId=0;sheet({title:"一键测速",body:body,center:true,onClose:function(){closed=true;runId++;}});
    var status=body.querySelector(".probe-progress"),results=body.querySelector(".probe-results"),btn=body.querySelector(".probe-run");
    async function run(){var rev=++runId,items=state.items.slice(),next=0,done=0;results.replaceChildren();btn.disabled=true;status.textContent="0 / "+items.length+" 已检测";var rows=items.map(function(m){var row=el('<article class="probe-row"><strong></strong><span class="probe-state">等待检测</span><div class="probe-metrics"></div></article>');row.querySelector("strong").textContent=m.displayName||m.name||m.id;results.appendChild(row);return row;});
      async function worker(){while(!closed&&rev===runId&&next<items.length){var i=next++,m=items[i],row=rows[i],badge=row.querySelector(".probe-state"),metrics=row.querySelector(".probe-metrics");badge.textContent="检测中…";try{var r=await call("modules.probe",{id:m.id});if(closed||rev!==runId)return;badge.textContent=r.catalogOk?(r.reachable?"接口正常":"接口可用 · 站点未确认"):"接口未通过";badge.dataset.state=r.catalogOk?"ok":"warn";var speed=typeof r.bytesPerSecond==="number"?(r.bytesPerSecond/1024).toFixed(1)+" KiB/s":"未测得";metrics.textContent="延迟 "+(r.latencyMs==null?"—":r.latencyMs+" ms")+" · 速度 "+speed+" · HTTP "+(r.http||"—")+" · 目录 "+(r.catalogMs==null?"—":r.catalogMs+" ms / "+(r.catalogCount||0)+" 条")+(r.bytes!=null?" · 样本 "+(r.bytes/1024).toFixed(1)+" KiB":"")+(r.catalogError||r.networkError?"\n"+(r.catalogError||r.networkError):"");}catch(e){if(closed||rev!==runId)return;badge.textContent="检测失败";badge.dataset.state="warn";metrics.textContent=e.message;}status.textContent=(++done)+" / "+items.length+" 已检测";}}
      await Promise.all(Array.from({length:Math.min(3,items.length)},worker));if(!closed&&rev===runId){btn.disabled=false;status.textContent=items.length?"检测完成 · "+done+" 个视频源":"暂无已安装视频源";}}
    btn.onclick=run;run();
  }
  var sourceActions=root.querySelector("#add"),exportMenu=el('<button class="icon-btn" title="导入 / 导出" aria-label="导入 / 导出">'+icon("download")+'</button>');
  function showExportMenu(anchor){var b=el('<div class="scope-menu-list"></div>');var sh=sheet({title:"视频源导入 / 导出",body:b,menuAnchor:anchor});[["导出全部 ZIP",function(){exportSources(state.items.map(function(m){return m.id;}));}],["多选导出 ZIP",function(){state.selecting=true;state.chosen.clear();render();}],["局域网导出全部",function(){sourceLan(false,state.items.map(function(m){return m.id;}));}],["局域网导入",function(){sourceLan(true,[]);}]].forEach(function(o){var btn=el('<button class="app-menu-option"><span>'+o[0]+'</span>'+icon("chevRight")+'</button>');btn.onclick=function(){sh.close();o[1]();};b.appendChild(btn);});}
  if(isDesktop()){sourceActions.before(exportMenu);exportMenu.onclick=function(){showExportMenu(exportMenu);};var actions=el('<button class="icon-btn" aria-label="视频源设置" title="视频源设置">'+icon("settings")+'</button>');sourceActions.before(actions);actions.onclick=function(){var b=el('<div class="scope-menu-list"></div>'),sh=sheet({title:"视频源设置",body:b,menuAnchor:actions});[["一键测速",showProbe],["导入 / 导出",function(){showExportMenu(actions);}],["添加视频源",showAddSheet]].forEach(function(o){var bt=el('<button class="app-menu-option"><span>'+o[0]+'</span>'+icon("chevRight")+'</button>');bt.onclick=function(){sh.close();o[1]();};b.appendChild(bt);});};}else{
    sourceActions.title="视频源设置";sourceActions.setAttribute("aria-label","视频源设置");sourceActions.innerHTML=icon("settings");
    sourceActions.onclick=function(){var b=el('<div class="scope-menu-list"></div>');var sh=sheet({title:"视频源操作",body:b,menuAnchor:sourceActions});[["一键测速",showProbe],["导入 / 导出",function(){showExportMenu(sourceActions); }],["添加视频源",showAddSheet]].forEach(function(o){var btn=el('<button class="app-menu-option"><span>'+o[0]+'</span>'+icon("chevRight")+'</button>');btn.onclick=function(){sh.close();o[1]();};b.appendChild(btn);});};
  }
  function bulkDraw(){bulk.hidden=!state.selecting;bulk.replaceChildren();if(!state.selecting)return;[["全选",function(){state.items.forEach(function(m){state.chosen.add(m.id);});render();}],["取消选择",function(){state.chosen.clear();render();}],["导出所选 ZIP ("+state.chosen.size+")",function(){exportSources(Array.from(state.chosen));}],["局域网导出所选",function(){sourceLan(false,Array.from(state.chosen));}],["删除所选 ("+state.chosen.size+")",function(){deleteSources(Array.from(state.chosen));}],["删除全部",function(){deleteSources(state.items.map(function(m){return m.id;}));}]].forEach(function(o){var b=el('<button class="btn btn-sm">'+o[0]+'</button>');b.onclick=o[1];bulk.appendChild(b);});}

  root.querySelector("#search").onclick = function () {
    var row = root.querySelector("#searchrow");
    var show = row.style.display === "none";
    row.style.display = show ? "" : "none";
    if (show) root.querySelector("#q").focus();
    else { state.query = ""; render(); }
  };
  root.querySelector("#q").addEventListener("input", debounce(function () { state.query = this.value; render(); }, 200));
  var list = root.querySelector("#list");

  function load() {
    call("modules.list").then(function (items) {
      state.items = items || [];
      render();
      call("modules.checkUpdates", {}).then(function (ups) {
        state.updates = {};
        (ups || []).forEach(function (u) { state.updates[u.id] = u; });
        render();
      }).catch(function () {});
    });
  }

  function render() {
    list.innerHTML = "";bulkDraw();
    var items = state.items.filter(function (m) {
      if (!state.query) return true;
      var q = state.query.toLowerCase();
      return (m.displayName || m.name || "").toLowerCase().indexOf(q) >= 0 || m.id.indexOf(q) >= 0;
    });
    if (!items.length) {
      list.innerHTML = emptyView(state.query ? "没有匹配的视频源" : "还没有安装视频源\n点击右上角 + 添加", "grid",
        state.query ? "" : '<button class="btn btn-primary" id="add2">添加视频源</button>');
      var b = list.querySelector("#add2");
      if (b) b.onclick = showAddSheet;
      return;
    }
    items.forEach(function (m) {
      var up = state.updates && state.updates[m.id];
      var row = el('<div class="store-item">' +
        '<div class="store-icon">' + esc((m.displayName || m.name || "?").charAt(0)) + "</div>" +
        '<div class="store-body"><div class="store-name">' + esc(m.displayName || m.name) +
        (m.adult ? '<span class="badge badge-adult">限制级</span>' : "") +
        (m.experimental ? '<span class="badge">实验兼容</span>' : "") +
        (up ? '<span class="badge badge-update">可更新 ' + esc(up.latest) + "</span>" : "") +
        (!m.enabled ? '<span class="badge badge-off">已停用</span>' : "") +
        "</div>" +
        '<div class="store-desc">' + esc(m.description || m.id) + "</div>" +
        '<div class="store-ver">v' + esc(m.version || "?") + " · " + esc((m.hosts || []).slice(0, 3).join(" ")) + "</div></div>" +
        '<div class="move-btns">' +
        '<button class="icon-btn" data-mv="up">' + icon("up") + "</button>" +
        '<button class="icon-btn" data-mv="down">' + icon("down") + "</button></div>" +
        '<div class="switch' + (m.enabled ? " on" : "") + '" data-a="toggle"></div>' +
        '<button class="icon-btn small" data-a="more">' + icon("more") + "</button></div>");
      row.querySelector('[data-a="toggle"]').onclick = function () {
        call("modules.enable", { id: m.id, enabled: !m.enabled }).then(function () {
          m.enabled = !m.enabled;
          this.classList.toggle("on", m.enabled);
          HomeCache.cats = null;
          render();
        }.bind(this));
      };
      row.querySelector('[data-mv="up"]').onclick = function () { move(m.id, -1); };
      row.querySelector('[data-mv="down"]').onclick = function () { move(m.id, 1); };
      row.querySelector('[data-a="more"]').onclick = function () { showMore(m, up); };
      row.onclick=function(e){if(e.target.closest("button,input,.switch,.move-btns"))return;if(state.selecting){var c=row.querySelector("input[type=checkbox]");if(c)c.click();}else showMore(m,up);};
      if(state.selecting){var check=el('<input type="checkbox" aria-label="选择视频源">');check.checked=state.chosen.has(m.id);check.onchange=function(){if(check.checked)state.chosen.add(m.id);else state.chosen.delete(m.id);bulkDraw();};row.prepend(check);row.classList.add("source-selecting");}else bindLongReorder(row,m.id,list,function(from,to){var ids=movedIds(state.items,"id",from,to);if(ids)call("modules.reorder",{ids:ids}).then(load).catch(function(e){toast(e.message);});});
      list.appendChild(row);
    });
  }

  function move(id, dir) {
    var ids = state.items.map(function (x) { return x.id; });
    var i = ids.indexOf(id), j = i + dir;
    if (j < 0 || j >= ids.length) return;
    ids.splice(i, 1); ids.splice(j, 0, id);
    call("modules.reorder", { ids: ids }).then(load);
  }

  function showMore(m, up) {
    var body = el("<div></div>");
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
    act("编辑清单和 JS 规则", "edit", function () {
      call("modules.readFiles", {id:m.id}).then(function (data) {
        var panel = el('<div><div class="set-sub">修改会影响此模块的运行。仅保存你信任的规则；不能修改模块 ID。</div><div class="section-head">manifest.json</div><textarea class="text-input" style="width:100%;min-height:140px;font-family:monospace"></textarea><div class="section-head">main.js</div><textarea class="text-input" style="width:100%;min-height:240px;font-family:monospace"></textarea><button class="btn btn-primary" style="width:100%;margin-top:12px">保存模块</button></div>');
        var areas=panel.querySelectorAll("textarea"); areas[0].value=data.manifest; areas[1].value=data.main;
        var editor=sheet({title:"编辑 " + (m.displayName || m.name),body:panel,center:true});
        var button=panel.querySelector("button");
        button.onclick=function(){button.disabled=true;call("modules.replaceFiles",{id:m.id,manifest:areas[0].value,main:areas[1].value}).then(function(){HomeCache.cats=null; HomeCache.data={};editor.close();load();toast("规则已保存");}).catch(function(err){button.disabled=false;toast(err.message);});};
      }).catch(function(err){toast(err.message);});
    });
    if ((m.capabilities || []).indexOf("account") >= 0) act("账号 / 登录", "lock", function () { openAccountSheet(m.id); });
    if (up) {
      act("更新到 v" + up.latest, "update", function () {
        toast("正在更新…", 1500);
        call("modules.update", { id: m.id }).then(function () { toast("更新完成"); invalidateSourceHome(); load(); })
          .catch(function (e) { toast("更新失败：" + e.message); });
      });
    } else {
      act("检查更新", "refresh", function () {
        call("modules.checkUpdates", { force: true }).then(function (ups) {
          var found = (ups || []).filter(function (u) { return u.id === m.id; })[0];
          if (found) { window.showUpdateDialog([found]); load(); }
          else toast("已是最新版本");
        }).catch(function (e) { toast("检查失败：" + e.message); });
      });
    }
    act("导出 ZIP 模块包", "share", function(){exportSources([m.id]);});
    act("局域网导出", "monitor", function(){sourceLan(false,[m.id]);});
    act("卸载", "trash", function () {
      confirmDlg({ title: "卸载视频源", body: "卸载「" + (m.displayName || m.name) + "」？播放历史与收藏会保留。", danger: true, okText: "卸载" }).then(function (ok) {
        if (ok) call("modules.uninstall", { id: m.id }).then(function () { HomeCache.cats = null; load(); toast("已卸载"); });
      });
    }, true);
    var sh = sheet({ title: m.displayName || m.name, body: body });
  }

  function showAddSheet() {
    var body = el("<div></div>");
    var tabs = el('<div class="chips" style="margin-bottom:12px">' +
      '<button class="chip active" data-t="online">在线仓库</button>' +
      '<button class="chip" data-t="file">本地文件</button>' +
       '<button class="chip" data-t="manual">手动输入</button><button class="chip" data-t="lan">局域网导入</button></div>');
    var content = el("<div></div>");
    body.appendChild(tabs);
    body.appendChild(content);
    var sh = sheet({ title: "添加视频源", body: body, center: true, onClose:function(){content.__repoActive=false;load();} });
    tabs.querySelectorAll(".chip").forEach(function (c) {
      c.onclick = function () {
        tabs.querySelectorAll(".chip").forEach(function (x) { x.classList.remove("active"); });
        c.classList.add("active");
        renderTab(c.getAttribute("data-t"));
      };
    });

    function renderTab(t) {
      content.__repoActive = false;
      var next = el("<div></div>");
      content.replaceWith(next); content=next; content.__repoActive=true;
      if (t === "online") renderOnline(content, sh);
      else if (t === "file") renderFile(content, sh);
      else if(t==="lan"){sh.close();sourceLan(true,state.items.map(function(m){return m.id;}));}
      else renderManual(content, sh);
    }
    renderTab("online");
  }

  load();
};

function renderOnline(content, sh) {
  var request = (content.__repoRequest || 0) + 1; content.__repoRequest=request;
  function active(){return content.__repoActive!==false && content.isConnected && content.__repoRequest===request;}
  content.innerHTML = '<div class="loading-box"><div class="spinner"></div><div class="hint">正在获取最新仓库…</div></div>';
  var state = { items: [], q: "", busy: false, errors: {} };
  call("index.list", {force:true}).then(function (items) {
    if(!active())return;
    state.items = items || [];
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
    refresh.disabled=state.busy;refresh.onclick=function(){if(!state.busy)renderOnline(content,sh);};content.appendChild(refresh);
    var installAll = el('<button class="btn btn-primary" style="width:100%;margin:0 0 12px">一键安装全部未安装视频源</button>');
    content.appendChild(installAll);installAll.disabled=state.busy;
    installAll.onclick = function () {
      if(state.busy)return;
      var pending = state.items.filter(function (m) { return !m.installed; });
      if (!pending.length) { toast("全部视频源已安装"); return; }
      confirmDlg({ title: "批量安装视频源", body: "将安装 " + pending.length + " 个未安装模块（包含仓库标注的限制级模块）。仅安装你信任且有权访问的站源。", okText: "开始安装" }).then(function (ok) {
        if (!ok || !active() || state.busy) return;
        state.busy=true;installAll.disabled = true;refresh.disabled=true;renderList();
        var chain = Promise.resolve(), failures = [], count = 0;
        pending.forEach(function (m, i) {
          chain = chain.then(function () {
            installAll.textContent = "安装中 " + (i + 1) + "/" + pending.length;
            return call("modules.installIndex", { id: m.id, version:m.version }).then(function (result) {
              m.installed = true; m.installedVersion = result.version; m.hasUpdate = false; count++;
              if(result.warning)state.errors[m.id]=result.warning;else delete state.errors[m.id];
            }).catch(function (err) { state.errors[m.id]=err.message;failures.push(m.name + "：" + err.message); });
          });
        });
        chain.then(function () {
          invalidateSourceHome();state.busy=false;if(!active())return;render();
          if (failures.length) confirmDlg({ title: "安装完成：成功 " + count + "，失败 " + failures.length, html: failures.map(esc).join("<br>"), okText: "知道了" });
          else toast("成功安装 " + count + " 个视频源");
        });
      });
    };
    var listBox = el("<div></div>");
    content.appendChild(listBox);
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
          (state.busy ? " disabled" : "") + ">" + btnLabel + "</button></div>");
        var btn = row.querySelector("button");
        btn.onclick = function () {
          if(state.busy)return;
          var updating=m.hasUpdate, reinstall=m.installed && !updating;
          function start(){
          if(!active()||state.busy)return;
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
    pickFile(isDesktop()?".json,.js":"*/*",true).then(function (f) {
      var pair=identifyModulePair(f.files);
      return call("modules.installFiles", pair);
    }).then(function (r) {
      toast("已安装 " + (r.name || r.id));
      HomeCache.cats = null;
      sh.close();
      if (Router.current && Router.current.page === "sources") Pages.sources(document.getElementById("page"));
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
    HomeCache.cats = null;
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
        chooseSheet(label, options, cur, function (v) { Settings.set(key, v); Pages.playback(root); });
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
    g4.appendChild(pick("播放内核","playerEngine","exo",[{v:"web",label:"WebView"},{v:"exo",label:"原生 ExoPlayer"}]));
    g4.appendChild(pick("ExoPlayer 解码方式","decoderMode","software",[{v:"auto",label:"自动"},{v:"hardware",label:"硬件"},{v:"software",label:"软件"}],"只在 ExoPlayer 内核生效"));
    g4.appendChild(setItem({label:"WebView 掉帧自动保护",sub:"持续大量丢帧时尝试原生内核，不改变默认内核设置",control:makeSwitch("webviewSmoothFallback",true)}));
    g1.appendChild(setItem({label:"后台画中画",sub:"系统支持时离开应用进入画中画",control:makeSwitch("backgroundPip",false)}));
  }else {if(App.platform==="windows")g4.appendChild(windowsKernelPanel());else g4.appendChild(setItem({label:"播放内核",sub:"系统自动解码",value:"WebView2"}));g1.appendChild(setItem({label:"最小化时小窗播放",control:makeSwitch("backgroundPip",false)}));}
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
  var b=el('<div><div class="ps-note">仅缓存您有权保存的媒体。支持 MP4 与普通独立 HLS 点播（含标准 AES-128，须拥有缓存授权）；总大小可能为估算值。</div><div class="ps-row"><button class="btn btn-sm" id="all">全选</button><button class="btn btn-sm" id="none">取消全选</button></div><div class="cache-episodes"></div><button class="btn btn-primary btn-block" id="submit">加入缓存队列</button></div>');
  var list=b.querySelector(".cache-episodes");chapters.forEach(function(c,i){var r=el('<label class="cache-choice"><input type="checkbox" data-index="'+i+'"'+(i===selectedIndex?" checked":"")+'>'+esc(c.title||"第 "+(i+1)+" 集")+'</label>');var mark=el('<small class="cache-choice-state"></small>');r.appendChild(mark);list.appendChild(r);});
  var submitButton=b.querySelector("#submit");submitButton.disabled=true;
  function updateStates(){return call("downloads.list").then(function(tasks){var states=new Map();(tasks||[]).forEach(function(t){var k=cacheIdentity(t.source,t.drama,t.chapter);if(states.get(k)!=="completed")states.set(k,t.status);});list.querySelectorAll("input").forEach(function(input){var status=states.get(cacheIdentity(source,drama,chapters[Number(input.dataset.index)]));input.disabled=["completed","downloading","queued"].includes(status);if(input.disabled)input.checked=false;input.parentNode.querySelector(".cache-choice-state").textContent=({completed:"已下载",downloading:"下载中",queued:"等待中",paused:"已暂停",error:"失败 · 可重试"})[status]||"";});submitButton.disabled=false;}).catch(function(e){toast("无法读取下载状态："+e.message);submitButton.disabled=false;});}updateStates();
  function check(on){list.querySelectorAll("input:not(:disabled)").forEach(function(c){c.checked=on;});}b.querySelector("#all").onclick=function(){check(true);};b.querySelector("#none").onclick=function(){check(false);};
  var sh=sheet({title:"选择缓存剧集",body:b,forceRight:isDesktop()||document.body.classList.contains("fullscreen-player")});sh.root.classList.add("episode-side-v3");var sort=episodeOrderButton(function(){Array.from(list.children).reverse().forEach(function(n){list.appendChild(n);});});b.querySelector(".ps-row").appendChild(sort);b.querySelector("#submit").onclick=function(){var chosen=Array.from(list.querySelectorAll("input:checked:not(:disabled)")).map(function(c){var i=Number(c.dataset.index);return Object.assign({},chapters[i],{currentEpisode:chapters[i].currentEpisode||i+1,cachePreferredLine:i===selectedIndex?preferredLine:undefined});});if(!chosen.length){toast("请选择剧集");return;}this.disabled=true;call("downloads.add",{source:source,drama:drama,chapters:chosen,collectionId:collectionId||undefined}).then(function(r){sh.close();toast("已加入 "+r.added+" 集");}).catch(function(e){toast(e.message);b.querySelector("#submit").disabled=false;});};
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
  var notes={web:"WebView：真实 Web Audio 均衡、压缩及限幅；GPU 或 WebAssembly CPU 像素增强与插值放大（非 AI 超分）。Android 自动模式优先 GPU，CPU 需手动选择且限制处理分辨率。",exo:"ExoPlayer：原生均衡器和颜色滤镜（依赖设备）。Android 13 及以上可尝试 GPU 锐化；Android 13+ 支持 GPU 自适应边缘细节增强（非真实超分）；原生压缩器、渲染上限及负增益不可用。"};
  var body=el('<div class="effects-panel"><div class="ps-note">'+esc(notes[engine]||notes.web)+'</div></div>');
  var defaults={audioPreset:"off",audioStrength:50,audioBass:0,audioVoice:0,audioTreble:0,audioThreshold:0,audioGain:0,superRes:0,superPrecision:"balanced",superCap:"auto",enhanceBackend:"auto",pictureBrightness:100,pictureContrast:100,pictureSaturation:100,colorTemp:0,sharpen:0,anime4k:false};
  var target=el('<div class="effect-audio"></div>');body.appendChild(target);target.appendChild(el('<div class="ps-note">'+esc(notes[engine]||notes.web)+'</div>'));
  var controls=[];function change(k,v,save){Settings.data[k]=v;if(save)Settings.set(k,v);if(onChange)onChange();}
  function select(label,k,opts){var r=el('<div class="ps-row custom-select-row"><span class="lbl">'+esc(label)+'</span><button type="button" class="custom-select" aria-haspopup="dialog"></button></div>'),b=r.lastChild;function render(){var v=Settings.get(k,defaults[k]),o=opts.find(function(x){return String(x[0])===String(v);});b.innerHTML='<span>'+esc(o?o[1]:v)+'</span>'+icon("chevRight");}render();b.onclick=function(){chooseSheet(label,opts.map(function(o){return {v:o[0],label:o[1]};}),Settings.get(k,defaults[k]),function(v){change(k,v,true);render();});};controls.push(render);target.appendChild(r);}
  function range(label,k,min,max,step,unit){var r=el('<div class="ps-section"><div class="ps-label">'+label+' <span class="val"></span></div><input type="range" min="'+min+'" max="'+max+'" step="'+step+'"></div>'),i=r.lastChild,val=r.querySelector(".val");function render(){i.value=Settings.get(k,defaults[k]);val.textContent=i.value+unit;}render();i.oninput=function(){val.textContent=i.value+unit;change(k,Number(i.value),false);};i.onchange=function(){change(k,Number(i.value),true);};controls.push(render);target.appendChild(r);}
  select("音效预设","audioPreset",[["off","关闭"],["voice","人声"],["bass","低音"],["cinema","影院"],["night","夜间"]]);range("增强强度","audioStrength",0,100,5,"%");range("低频","audioBass",-12,12,1," dB");range("人声频段","audioVoice",-12,12,1," dB");range("高频","audioTreble",-12,12,1," dB");range("压缩阈值偏移","audioThreshold",-15,15,1," dB");range("输出增益","audioGain",engine==="exo"?0:-12,6,1," dB");
  target=el('<div class="effect-picture"></div>');body.appendChild(target);
  if(engine!=="exo")select("增强后端","enhanceBackend",[["auto",isDesktop()?"自动 GPU / CPU":"自动 GPU（流畅优先）"],["cpu","CPU 像素增强"]]);
  select(engine==="exo"?"边缘细节增强":"超分辨率","superRes",[[0,"关"],[1,"轻"],[2,"中"],[3,"高"]]);select("精度","superPrecision",[["smooth","流畅"],["balanced","均衡"],["quality","高清"]]);select("渲染上限","superCap",[["auto","自动"],["1440","1440P"],["2160","2160P"]]);range("锐化","sharpen",0,100,5,"%");range("亮度","pictureBrightness",50,150,5,"%");range("对比度","pictureContrast",50,150,5,"%");range("饱和度","pictureSaturation",0,200,5,"%");range("色温（冷暖近似）","colorTemp",-100,100,5,"");
  if(engine==="exo"){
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
