/* Category filters ported from the uploaded douban-api.zip. */
var CATEGORY_DIMS={"movie":[{"key":"genre","label":"类型","options":[{"value":"剧情","label":"剧情"},{"value":"喜剧","label":"喜剧"},{"value":"动作","label":"动作"},{"value":"爱情","label":"爱情"},{"value":"科幻","label":"科幻"},{"value":"动画","label":"动画"},{"value":"悬疑","label":"悬疑"},{"value":"惊悚","label":"惊悚"},{"value":"恐怖","label":"恐怖"},{"value":"犯罪","label":"犯罪"},{"value":"同性","label":"同性"},{"value":"音乐","label":"音乐"},{"value":"歌舞","label":"歌舞"},{"value":"传记","label":"传记"},{"value":"历史","label":"历史"},{"value":"战争","label":"战争"},{"value":"西部","label":"西部"},{"value":"奇幻","label":"奇幻"},{"value":"冒险","label":"冒险"},{"value":"灾难","label":"灾难"},{"value":"武侠","label":"武侠"}]},{"key":"country","label":"地区","options":[{"value":"中国大陆","label":"中国大陆"},{"value":"美国","label":"美国"},{"value":"香港","label":"香港"},{"value":"台湾","label":"台湾"},{"value":"日本","label":"日本"},{"value":"韩国","label":"韩国"},{"value":"英国","label":"英国"},{"value":"法国","label":"法国"},{"value":"德国","label":"德国"},{"value":"意大利","label":"意大利"},{"value":"西班牙","label":"西班牙"},{"value":"印度","label":"印度"},{"value":"泰国","label":"泰国"},{"value":"俄罗斯","label":"俄罗斯"},{"value":"加拿大","label":"加拿大"},{"value":"澳大利亚","label":"澳大利亚"},{"value":"爱尔兰","label":"爱尔兰"},{"value":"瑞典","label":"瑞典"},{"value":"巴西","label":"巴西"},{"value":"丹麦","label":"丹麦"},{"value":"伊朗","label":"伊朗"}]},{"key":"year","label":"年代","options":[{"value":"","label":"全部"},{"value":"2020,2029","label":"2020年代"},{"value":"2026,2026","label":"2026"},{"value":"2025,2025","label":"2025"},{"value":"2024,2024","label":"2024"},{"value":"2023,2023","label":"2023"},{"value":"2022,2022","label":"2022"},{"value":"2021,2021","label":"2021"},{"value":"2020,2020","label":"2020"},{"value":"2019,2019","label":"2019"},{"value":"2010,2019","label":"2010年代"},{"value":"2000,2009","label":"2000年代"},{"value":"1990,1999","label":"90年代"},{"value":"1980,1989","label":"80年代"},{"value":"1970,1979","label":"70年代"},{"value":"1960,1969","label":"60年代"},{"value":"1900,1959","label":"更早"}]},{"key":"sort","label":"排序","options":[{"value":"S","label":"评分最高"},{"value":"U","label":"综合排序"},{"value":"T","label":"热度最高"},{"value":"R","label":"最新上线"}]}],"tv":[{"key":"kind","label":"分类","options":[{"value":"电视剧","label":"电视剧"},{"value":"综艺","label":"综艺"}]},{"key":"genre","label":"类型","options":[{"value":"剧情","label":"剧情"},{"value":"喜剧","label":"喜剧"},{"value":"爱情","label":"爱情"},{"value":"古装","label":"古装"},{"value":"武侠","label":"武侠"},{"value":"家庭","label":"家庭"},{"value":"犯罪","label":"犯罪"},{"value":"科幻","label":"科幻"},{"value":"悬疑","label":"悬疑"},{"value":"恐怖","label":"恐怖"},{"value":"历史","label":"历史"},{"value":"战争","label":"战争"},{"value":"动作","label":"动作"},{"value":"冒险","label":"冒险"},{"value":"儿童","label":"儿童"},{"value":"传记","label":"传记"},{"value":"惊悚","label":"惊悚"},{"value":"灾难","label":"灾难"},{"value":"同性","label":"同性"},{"value":"音乐","label":"音乐"},{"value":"歌舞","label":"歌舞"},{"value":"运动","label":"运动"},{"value":"真人秀","label":"真人秀"},{"value":"脱口秀","label":"脱口秀"}]},{"key":"country","label":"地区","options":[{"value":"中国大陆","label":"中国大陆"},{"value":"美国","label":"美国"},{"value":"香港","label":"香港"},{"value":"台湾","label":"台湾"},{"value":"日本","label":"日本"},{"value":"韩国","label":"韩国"},{"value":"英国","label":"英国"},{"value":"法国","label":"法国"},{"value":"德国","label":"德国"},{"value":"意大利","label":"意大利"},{"value":"西班牙","label":"西班牙"},{"value":"印度","label":"印度"},{"value":"泰国","label":"泰国"},{"value":"俄罗斯","label":"俄罗斯"},{"value":"加拿大","label":"加拿大"},{"value":"澳大利亚","label":"澳大利亚"},{"value":"爱尔兰","label":"爱尔兰"},{"value":"瑞典","label":"瑞典"},{"value":"巴西","label":"巴西"},{"value":"丹麦","label":"丹麦"},{"value":"伊朗","label":"伊朗"}]},{"key":"year","label":"年代","options":[{"value":"","label":"全部"},{"value":"2020,2029","label":"2020年代"},{"value":"2026,2026","label":"2026"},{"value":"2025,2025","label":"2025"},{"value":"2024,2024","label":"2024"},{"value":"2023,2023","label":"2023"},{"value":"2022,2022","label":"2022"},{"value":"2021,2021","label":"2021"},{"value":"2020,2020","label":"2020"},{"value":"2019,2019","label":"2019"},{"value":"2010,2019","label":"2010年代"},{"value":"2000,2009","label":"2000年代"},{"value":"1990,1999","label":"90年代"},{"value":"1980,1989","label":"80年代"},{"value":"1970,1979","label":"70年代"},{"value":"1960,1969","label":"60年代"},{"value":"1900,1959","label":"更早"}]},{"key":"platform","label":"平台","options":[{"value":"腾讯视频","label":"腾讯视频","supported":true},{"value":"爱奇艺","label":"爱奇艺","supported":true},{"value":"优酷","label":"优酷","supported":true},{"value":"哔哩哔哩","label":"哔哩哔哩","supported":true},{"value":"咪咕视频","label":"咪咕视频","supported":true},{"value":"湖南卫视","label":"湖南卫视","supported":false},{"value":"Netflix","label":"Netflix","supported":false},{"value":"HBO","label":"HBO","supported":false},{"value":"BBC","label":"BBC","supported":false},{"value":"NHK","label":"NHK","supported":false},{"value":"CBS","label":"CBS","supported":false},{"value":"NBC","label":"NBC","supported":false},{"value":"tvN","label":"tvN","supported":false}]},{"key":"sort","label":"排序","options":[{"value":"S","label":"评分最高"},{"value":"U","label":"综合排序"},{"value":"T","label":"热度最高"},{"value":"R","label":"最新上线"}]}]};
function categoryPane(root,params,embedded){
 params=params||{};
 root.classList.add("category-page");
 if(embedded){root.innerHTML='<div class="category-inline"></div><div class="category-results"></div><button class="btn btn-block category-more" hidden>加载更多</button>';}
 else{root.innerHTML='<div class="topbar"><span class="topbar-title">'+(isDesktop()?"分类":"发现")+'</span><button class="btn btn-sm" id="category-popup">'+icon("tune")+' 筛选</button></div><div class="category-inline"></div><div class="category-results"></div><button class="btn btn-block category-more" hidden>加载更多</button>';}
 var autoFailed=false,type="movie",filters={sort:"S"},dims=CATEGORY_DIMS.movie,inline=root.querySelector(".category-inline"),results=root.querySelector(".category-results"),popup=root.querySelector("#category-popup"),more=root.querySelector(".category-more"),page=0,seq=0,busy=false,hasMore=false,seen=new Set(),animeDims=window.__animeDimsCache||null,expanded={},rowOffsets={},filterMode=Settings.get("categoryHorizontalFilters",false),measureFns=[],openPop=null;
 if(!popup)popup=el('<button type="button" hidden></button>');
 if(["movie","tv","anime"].includes(params.categoryType)){type=params.categoryType;dims=type==="anime"?[]:CATEGORY_DIMS[type];filters=Object.assign({sort:type==="anime"?"updatedAt":"S"},params.categoryFilters||{});}
 root.__checkpoint=function(){return {categoryType:type,categoryFilters:filters};};
 function norm(arr){return (arr||[]).map(function(x){return typeof x==="object"?{value:String(x.value),label:String(x.label)}:{value:String(x),label:String(x)};}).filter(function(x){return x.value!=="全部";});}
 function animeFilters(data){data=data||{};var fbS=["恋爱","纯爱","搞笑","日常","奇幻","热血","战斗","冒险","科幻","悬疑","推理","校园","治愈","异世界","穿越","魔法","机甲","运动","音乐","偶像","美食","历史","动作","喜剧","爱情","恐怖","惊悚"];var stRaw=(data.styles&&data.styles.length)?data.styles:((data.types&&data.types.length)?data.types:fbS);var stOpts=norm(stRaw),seenS={};stOpts=stOpts.filter(function(o){if(seenS[o.value]||!o.label)return false;seenS[o.value]=1;return true;});var yrOpts=norm(data.years);if(!yrOpts.length){var cy=new Date().getFullYear()+1;for(var yy=cy;yy>=1990;yy--)yrOpts.push({value:String(yy),label:String(yy)});var data_fb=0;}return [{key:"country",label:"地区",options:norm(data.countries)},{key:"style",label:"类型",options:stOpts},{key:"year",label:"年份",options:yrOpts},{key:"quarter",label:"季度",options:norm(data.quarter)},{key:"kind",label:"形态",options:norm(data.animeKinds)},{key:"status",label:"状态",options:norm(data.progressStatuses)}].concat([{key:"sort",label:"排序",options:[{value:"updatedAt",label:"最近更新"},{value:"releaseTime",label:"上映时间"},{value:"compositeScore",label:"评分"},{value:"compositePopularity",label:"人气"}]}]);}
 function panel(target,close){measureFns.length=0;target.querySelectorAll(".category-filter-row").forEach(function(r){if(r.__resize)r.__resize.disconnect();if(r.dataset.filterKey&&r.querySelector(".chips"))rowOffsets[r.dataset.filterKey]=r.querySelector(".chips").scrollLeft;});target.replaceChildren();if(!embedded){var tabs=el('<div class="tabs category-type-tabs"></div>');target.appendChild(tabs);[["movie","电影"],["tv","电视剧"],["anime","动画"]].forEach(function(x){var b=el('<button class="tab'+(x[0]===type?' active':'')+'">'+x[1]+'</button>');b.onclick=function(){if(type!==x[0]){if(close)close();switchType(x[0]);}};tabs.appendChild(b);});}
 dims.forEach(function(dim){if(!dim.options||!dim.options.length)return;var key=type+":"+dim.key+":"+(close?"popup":"inline"),row=el('<div class="category-filter-row"><strong></strong><div class="category-filter-controls"><div class="chips"></div><button class="category-expand btn btn-sm" hidden></button></div></div>'),controls=row.lastChild,chips=controls.firstChild,toggle=controls.lastChild;row.dataset.filterKey=key;row.firstChild.textContent=dim.label;var opts=dim.options.slice();if(dim.key!=="sort"&&!opts.some(function(o){return !o.value;}))opts.unshift({value:"",label:"全部"});opts.forEach(function(o){var b=el('<button class="chip"></button>');b.textContent=o.label;b.disabled=o.supported===false;b.classList.toggle("active",(filters[dim.key]||"")===o.value);b.dataset.val=o.value;b.onclick=function(){filters[dim.key]=o.value;var scope=root.querySelectorAll(".category-filter-row");for(var si=0;si<scope.length;si++){var sr=scope[si];if(sr.dataset.filterKey===key){var cbs=sr.querySelectorAll(".chip");for(var ci=0;ci<cbs.length;ci++)cbs[ci].classList.toggle("active",cbs[ci].dataset.val===o.value);}}if(close){var inlineScope=inline.querySelectorAll(".category-filter-row");for(var ii=0;ii<inlineScope.length;ii++){var irow=inlineScope[ii];if(irow.dataset.filterKey===type+":"+dim.key+":inline"){var ibs=irow.querySelectorAll(".chip");for(var bi=0;bi<ibs.length;bi++)ibs[bi].classList.toggle("active",ibs[bi].dataset.val===o.value);}}}if(!close)measure();reload();};chips.appendChild(b);});target.appendChild(row);
 var horizontal = false;
 if(horizontal){controls.classList.add("horizontal");toggle.hidden=true;chips.addEventListener("scroll",function(){if(chips.isConnected)rowOffsets[key]=chips.scrollLeft;},{passive:true});// Capture at the whole row, including the label and disabled chips, before the page scroller.
 if(isDesktop())row.addEventListener("wheel",function(e){
   if(!isDesktop()||e.ctrlKey||e.defaultPrevented)return;
   var max=chips.scrollWidth-chips.clientWidth;
   if(max<1)return;
   var dx=Number(e.deltaX)||0,dy=Number(e.deltaY)||0;
   var delta=Math.abs(dx)>Math.abs(dy)?dx:dy;
   if(!delta)return;
   var scale=e.deltaMode===1?Math.max(16,parseFloat(getComputedStyle(chips).lineHeight)||0):e.deltaMode===2?chips.clientWidth:1;
   if(e.cancelable)e.preventDefault();e.stopPropagation();
   chips.scrollLeft=Math.max(0,Math.min(max,chips.scrollLeft+delta*scale));
   rowOffsets[key]=chips.scrollLeft;
 },{capture:true,passive:false});requestAnimationFrame(function(){if(!chips.isConnected)return;if(rowOffsets[key]!==undefined)chips.scrollLeft=rowOffsets[key];else{var active=chips.querySelector(".chip.active");if(active){var left=active.offsetLeft-chips.offsetLeft;if(left+active.offsetWidth>chips.clientWidth)chips.scrollLeft=left;}}});return;}
 function measure(force){if(!row.isConnected)return;if(force!==true&&controls.__mW===controls.clientWidth&&controls.__mH===controls.offsetHeight)return;controls.__mW=controls.clientWidth;controls.__mH=controls.offsetHeight;var buttons=Array.from(chips.children);if(close){buttons.forEach(function(b){b.hidden=false;});toggle.hidden=true;controls.classList.add("expanded");return;}var ws=buttons.map(function(b){return b.getBoundingClientRect().width;});var total=ws.reduce(function(n,w){return n+w;},0)+Math.max(0,buttons.length-1)*6;var cw=controls.clientWidth,tw=toggle.getBoundingClientRect().width;var overflow=total>cw+1;toggle.hidden=!overflow&&!expanded[key];toggle.textContent=expanded[key]?"收起":"展开";toggle.setAttribute("aria-expanded",String(!!expanded[key]));controls.classList.toggle("expanded",!!expanded[key]);var limit=cw-tw-6,used=0;buttons.forEach(function(b,i){var show=true;if(!expanded[key]&&overflow){if(used+ws[i]>limit+1)show=false;else used+=ws[i]+6;}if(b.hidden===show)b.hidden=!show;});}
 toggle.onclick=function(){expanded[key]=!expanded[key];measure(true);};measureFns.push(measure);requestAnimationFrame(measure);if(window.ResizeObserver){var lastWidth=-1,ro=new ResizeObserver(function(){if(controls.clientWidth!==lastWidth){lastWidth=controls.clientWidth;measure();}});ro.observe(controls);row.__resize=ro;}});
 if(type==="anime"&&!animeDims){if(!close){var b=el('<div class="category-filter-loading" style="padding:6px 2px;color:var(--text2);font-size:12px">正在加载动漫筛选项…</div>');target.appendChild(b);loadAnimeDims();}}if(close){var done=el('<button class="btn btn-primary btn-block">完成筛选</button>');done.onclick=close;target.appendChild(done);}}
 var animeLoading=false;
 function loadAnimeDims(cb){if(animeDims){if(cb)cb();return;}if(animeLoading)return;animeLoading=true;call("category.filters").then(function(data){animeDims=animeFilters(data);window.__animeDimsCache=animeDims;animeLoading=false;if(type==="anime"&&root.__alive!==false){dims=animeDims;panel(inline);if(openPop&&openPop.body&&openPop.body.isConnected)panel(openPop.body,openPop.close);}if(cb)cb();}).catch(function(){animeLoading=false;});}
 function switchType(t){if(type===t)return;type=t;filters={sort:t==="anime"?"updatedAt":"S"};animeDims=animeDims||window.__animeDimsCache||null;dims=t==="anime"?(animeDims||[]):CATEGORY_DIMS[t];panel(inline);reload();if(t==="anime"&&!animeDims)loadAnimeDims();}
 popup.onclick=function(){var body=el('<div class="category-popup-body"></div>');var sh=sheet({title:"分类筛选",body:body,menuAnchor:embedded?(document.getElementById("discoverAction")||popup):popup,onClose:function(){openPop=null;body.querySelectorAll(".category-filter-row").forEach(function(r){if(r.__resize)r.__resize.disconnect();});}});var closeFn=function(){sh.close();};openPop={body:body,close:closeFn};panel(body,closeFn);};root.__openCategoryFilter=function(){popup.onclick();};
 function reload(){UiCheckpoint.later();autoFailed=false;seq++;page=0;busy=false;hasMore=true;seen.clear();results.replaceChildren();more.hidden=true;return load();}
 // Display only the integer portion of a finite rating; keep the original value for details/sorting.
 function badgeRating(value){if(value==null||String(value).trim()==="")return "";var n=Number(value);return Number.isFinite(n)?String(Math.trunc(n)):"";}
 function load(){if(busy||!hasMore)return Promise.resolve(false);busy=true;var request=seq,first=page===0;more.hidden=false;more.disabled=true;more.textContent="正在加载…";if(first)results.innerHTML=skeletonGrid(8);return call("category.list",Object.assign({type:type,page:page+1},filters)).then(function(r){if(request!==seq||root.__alive===false)return;if(first)results.innerHTML='<div class="card-grid"></div>';var grid=results.querySelector(".card-grid"),previousCount=seen.size;(r.items||[]).forEach(function(x){if(!x.title||seen.has(x.id))return;seen.add(x.id);var rating=badgeRating(x.rate);var card=el('<button class="card category-card"><div class="card-cover">'+coverImg(x.cover,type==="anime"?"https://anifun.cn/":"https://movie.douban.com/",x.title)+(rating!==""?'<span class="card-badge">'+esc(rating)+'</span>':"")+'</div><div class="card-title">'+esc(x.title)+'</div><small class="category-card-meta">'+esc(x.subtitle||"")+'</small></button>');function detail(){if(!card.isConnected)return;var b=el('<div class="category-detail category-detail-v2"><div class="card-cover">'+coverImg(x.cover,type==="anime"?"https://anifun.cn/":"https://movie.douban.com/",x.title)+'</div><div class="category-detail-info"><h3>'+esc(x.title)+'</h3>'+(x.rate?'<strong class="category-rating">'+esc(x.rate)+'</strong>':'')+'<p>'+esc(x.subtitle||"暂无更多简介")+'</p></div></div>');posterMenu(card,x,b);}
 var timer=0,press=null,suppress=0;function cancel(){clearTimeout(timer);timer=0;press=null;}card.addEventListener("pointerdown",function(e){if(e.button!==0)return;cancel();press={id:e.pointerId,x:e.clientX,y:e.clientY};timer=setTimeout(function(){if(!press)return;suppress=Date.now()+1000;cancel();detail();},520);});card.addEventListener("pointermove",function(e){if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)cancel();});["pointerup","pointercancel","pointerleave"].forEach(function(k){card.addEventListener(k,cancel);});card.oncontextmenu=function(e){e.preventDefault();cancel();if(Date.now()<suppress)return;suppress=Date.now()+1000;detail();};card.onclick=function(){if(Date.now()<suppress)return;Router.push("search",{query:x.title,scope:"all"});};card.onkeydown=function(e){if(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10")){e.preventDefault();detail();}};var coverEl=card.querySelector(".card-cover img");if(coverEl&&!isDesktop())coverEl.loading="lazy";grid.appendChild(card);});page++;hasMore=!!r.hasMore&&seen.size>previousCount;more.textContent=hasMore?"加载更多":"没有更多了";more.disabled=!hasMore;if(!seen.size&&!hasMore)results.innerHTML=emptyView("暂无符合条件的内容","film");}).catch(function(e){if(request!==seq)return;autoFailed=true;if(first){results.replaceChildren(errorView(e.message, reload));more.hidden=true;}else{more.textContent="加载失败 · 点击重试";more.disabled=false;}return false;}).finally(function(){if(request===seq){busy=false;if(!autoFailed&&root.__checkPagination)root.__checkPagination();}});}
 root.__remeasure=function(){measureFns.forEach(function(f){try{f();}catch(_){}});};root.__resume=function(){var mode=Settings.get("categoryHorizontalFilters",false);if(mode!==filterMode){filterMode=mode;panel(inline);}requestAnimationFrame(function(){if(root.__remeasure)root.__remeasure();});};
 more.onclick=function(){autoFailed=false;load();};infiniteScroll(root,function(){if(!autoFailed)load();});panel(inline);if(type==="anime")loadAnimeDims();reload();pullRefresh(root,reload);root.__refresh=reload;
}

/* Mobile "分类" page: top-left 分类 / 直播 tabs + nested ViewPager2-style swipe. */
Pages.category=function(root,params){
 params=params||{};
 if(window.PluginHub&&PluginHub.isPluginActive&&PluginHub.isPluginActive())return PluginHub.renderCategory(root,params);
 if(isDesktop())return categoryPane(root,params,false);
 return Pages.discover(root,params);
};
Pages.discover=function(root,params){
 params=params||{};
 root.classList.add("category-page","discover-page");
 if(!root.__alive)root.__alive=true;
 root.innerHTML=
  '<div class="topbar discover-topbar">'+
   '<div class="discover-main-tabs" role="tablist" aria-label="分类与直播">'+
    '<button class="discover-main-tab" role="tab" data-m="category">分类</button>'+
    '<button class="discover-main-tab" role="tab" data-m="live">直播</button>'+
   '</div>'+
   '<button class="btn btn-sm" id="discoverAction" type="button"></button>'+
  '</div>'+
  '<div class="dmain-pager"><div class="dmain-track">'+
   '<section class="dmain-pane dmain-category" role="tabpanel">'+
    '<div class="discover-subtabs" role="tablist" aria-label="分类频道">'+
     '<span class="dst-thumb" aria-hidden="true"></span>'+
     '<button class="discover-subtab" role="tab" data-t="movie"><span class="dst-ico">'+icon("film")+'</span><span class="dst-label">电影</span></button>'+
     '<button class="discover-subtab" role="tab" data-t="tv"><span class="dst-ico">'+icon("monitor")+'</span><span class="dst-label">电视剧</span></button>'+
     '<button class="discover-subtab" role="tab" data-t="anime"><span class="dst-ico">'+icon("spark")+'</span><span class="dst-label">动漫</span></button>'+
    '</div>'+
    '<div class="discover-pager"><div class="discover-track"></div></div>'+
   '</section>'+
   '<section class="dmain-pane dmain-live live-page" role="tabpanel"></section>'+
  '</div></div>';
 var names=["movie","tv","anime"],subTabsEl=root.querySelector(".discover-subtabs"),subEls=Array.from(root.querySelectorAll(".discover-subtab")),mainTabs=Array.from(root.querySelectorAll(".discover-main-tab")),actionBtn=root.querySelector("#discoverAction"),innerViewport=root.querySelector(".discover-pager"),innerTrack=root.querySelector(".discover-track"),outerViewport=root.querySelector(".dmain-pager"),outerTrack=root.querySelector(".dmain-track"),categoryPaneEl=root.querySelector(".dmain-category"),livePane=root.querySelector(".dmain-live");
 var panes=[],built=[false,false,false],active=-1,mainActive=0,liveBuilt=false,idrag=null,odrag=null,isuppress=0,osuppress=0;
 var innerBuildTimer=0,outerBuildTimer=0;
 var initType=params.categoryType||params.discoverTab||"";
 var initMain=(initType==="live")?1:(initType?0:(Settings.get("discoverMainTab","category")==="live"?1:0));
 var initInner=names.indexOf(initType)>=0?initType:Settings.get("discoverTab","movie");

 names.forEach(function(n){var pane=el('<div class="discover-pane" role="tabpanel"></div>');pane.dataset.tab=n;pane.__alive=true;pane.setAttribute("aria-hidden","true");pane.inert=true;innerTrack.appendChild(pane);panes.push(pane);});
 function currentInner(){return active<0?Math.max(0,names.indexOf(initInner)):active;}
 function ensure(i){
  if(built[i])return panes[i];
  built[i]=true;var pane=panes[i];pane.__alive=true;
  categoryPane(pane,{categoryType:names[i],categoryFilters:params.categoryFilters,_discover:true},true);
  return pane;
 }
 function ensureLive(){
  if(liveBuilt)return livePane;
  liveBuilt=true;livePane.__alive=true;
  if(window.Pages&&Pages.live)Pages.live(livePane,{embedded:true});else livePane.innerHTML='<div class="discover-empty-tab">直播页不可用</div>';
  return livePane;
 }
 function updateAction(){if(mainActive===1)actionBtn.innerHTML=icon("plus")+'<span>添加直播源</span>';else actionBtn.innerHTML=icon("tune")+'<span>筛选</span>';}
 function applyInner(){
  innerTrack.style.transform="translateX("+(-active*100)+"%)";
  subTabsEl.style.setProperty("--tab-index",String(Math.max(0,active)));
  subEls.forEach(function(b,k){var on=k===active;b.classList.toggle("active",on);b.setAttribute("aria-selected",String(on));b.tabIndex=on?0:-1;});
  panes.forEach(function(p,k){var on=k===active;p.setAttribute("aria-hidden",String(!on));p.inert=!on;});
 }
 var lastPaneTop={},subTabsHidden=false;
 function setSubTabsHidden(hide){if(!!hide===subTabsHidden)return;subTabsHidden=!!hide;categoryPaneEl.classList.toggle("subtabs-hidden",subTabsHidden);}
 function handlePaneScroll(e){var pane=e.target;if(!pane||!pane.classList||!pane.classList.contains("discover-pane")||pane.getAttribute("aria-hidden")==="true")return;var top=pane.scrollTop||0,prev=lastPaneTop[pane.dataset.tab]||0,delta=top-prev;lastPaneTop[pane.dataset.tab]=top;if(top<=14)setSubTabsHidden(false);else if(delta>7&&top>38)setSubTabsHidden(true);else if(delta<-7)setSubTabsHidden(false);if(root.__syncTop)root.__syncTop();}
 root.addEventListener("scroll",handlePaneScroll,{capture:true,passive:true});
 function selectInner(i,animate){
  i=Math.max(0,Math.min(names.length-1,i));var need=!built[i],target=panes[i];active=i;
  setSubTabsHidden(false);if(target)lastPaneTop[names[i]]=target.scrollTop||0;
  if(need&&target){target.innerHTML='<div class="category-inline"></div><div class="category-results">'+skeletonGrid(4)+'</div>';}
  if(animate)innerTrack.classList.remove("no-slide");else innerTrack.classList.add("no-slide");
  applyInner();
  if(root.__syncTop)root.__syncTop();
  if(!animate)requestAnimationFrame(function(){if(root.isConnected)innerTrack.classList.remove("no-slide");});
  if(mainActive===0)Settings.set("discoverTab",names[active]);
  clearTimeout(innerBuildTimer);
  if(need){innerBuildTimer=setTimeout(function(){if(root.__alive===false||active!==i||built[i])return;ensure(i);applyInner();var p=panes[i];if(p&&p.__resume)p.__resume();},animate?70:0);return;}
  var p=panes[active];if(p&&p.__resume&&animate)p.__resume();
 }
 function applyMain(){
  outerTrack.style.transform="translateX("+(-mainActive*100)+"%)";
  mainTabs.forEach(function(b,k){var on=k===mainActive;b.classList.toggle("active",on);b.setAttribute("aria-selected",String(on));b.tabIndex=on?0:-1;});
  categoryPaneEl.setAttribute("aria-hidden",String(mainActive!==0));categoryPaneEl.inert=mainActive!==0;
  livePane.setAttribute("aria-hidden",String(mainActive!==1));livePane.inert=mainActive!==1;
  root.classList.toggle("discover-on-live",mainActive===1);
  if(mainActive===0)setSubTabsHidden(false);
  updateAction();
 }
 function selectMain(i,animate){
  i=Math.max(0,Math.min(1,i));var needLive=i===1&&!liveBuilt;mainActive=i;
  if(needLive){livePane.innerHTML='<div class="live-toolbar"><div class="live-source-label"><span>直播源</span><span class="sk sk-line live-shell-line"></span></div></div><div class="live-grid card-grid">'+Array.from({length:6},function(){return '<div class="live-skeleton-card"><div class="sk sk-cover"></div><div class="sk sk-line"></div><div class="sk sk-line"></div></div>';}).join("")+'</div>';}
  if(animate)outerTrack.classList.remove("no-slide");else outerTrack.classList.add("no-slide");
  applyMain();
  if(!animate)requestAnimationFrame(function(){if(root.isConnected)outerTrack.classList.remove("no-slide");});
  Settings.set("discoverMainTab",mainActive===1?"live":"category");
  if(root.__syncTop)root.__syncTop();
  clearTimeout(outerBuildTimer);
  if(needLive){outerBuildTimer=setTimeout(function(){if(root.__alive===false||mainActive!==1||liveBuilt)return;ensureLive();applyMain();},animate?80:0);return;}
  if(mainActive===1){if(livePane.__resume&&animate)livePane.__resume();}
  else if(panes[active]&&panes[active].__resume&&animate){panes[active].__resume();}
 }
 mainTabs.forEach(function(b,i){b.onclick=function(){if(i!==mainActive)selectMain(i,true);};b.onkeydown=function(e){if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();selectMain(mainActive+(e.key==="ArrowRight"?1:-1),true);}};});
 subEls.forEach(function(b,i){b.onclick=function(){if(i!==active)selectInner(i,true);};b.onkeydown=function(e){if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();selectInner(active+(e.key==="ArrowRight"?1:-1),true);}};});
 actionBtn.onclick=function(){
  if(mainActive===1){if(livePane.__openLiveAdd)livePane.__openLiveAdd();else if(window.toast)toast("直播页加载中…");}
  else{var p=panes[active];if(p&&p.__openCategoryFilter)p.__openCategoryFilter();}
 };
 // ---- outer 分类 / 直播 pager drag ----
 function outerStartRaw(id,x,y){odrag={id:id,x:x,y:y,dx:0,axis:"",start:performance.now()};}
 function outerMove(e,id,x,y){
  if(!odrag||odrag.id!==id)return false;
  var dx=x-odrag.x,dy=y-odrag.y;
  if(!odrag.axis&&Math.max(Math.abs(dx),Math.abs(dy))>10){odrag.axis=Math.abs(dx)>Math.abs(dy)*1.2?"x":"y";if(odrag.axis==="x"){try{outerViewport.setPointerCapture(id);}catch(_){}outerTrack.classList.add("no-slide");}}
  if(odrag.axis!=="x")return false;
  odrag.dx=dx;var d=dx;if((mainActive===0&&dx>0)||(mainActive===1&&dx<0))d*=.23;
  outerTrack.style.transform="translateX(calc("+(-mainActive*100)+"% + "+d+"px))";
  if(e.cancelable)e.preventDefault();return true;
 }
 function outerFinish(cancel,id){
  if(!odrag||odrag.id!==id)return;var g=odrag;odrag=null;
  if(g.axis!=="x"){outerTrack.classList.remove("no-slide");return;}
  osuppress=Date.now()+350;
  var threshold=Math.min(90,outerViewport.clientWidth*.2),swipe=Math.abs(g.dx)>threshold||(Math.abs(g.dx)>28&&Math.abs(g.dx)/Math.max(1,performance.now()-g.start)>.42);
  var next=mainActive+(!cancel&&swipe?(g.dx<0?1:-1):0);
  selectMain(Math.max(0,Math.min(1,next)),true);
 }
 outerViewport.addEventListener("pointerdown",function(e){if(e.button!==0||e.isPrimary===false)return;if(e.target.closest(".discover-pager,.discover-subtabs,button:not(.card),input,textarea,select,a,.live-toolbar"))return;outerStartRaw(e.pointerId,e.clientX,e.clientY);});
 outerViewport.addEventListener("pointermove",function(e){outerMove(e,e.pointerId,e.clientX,e.clientY);},{passive:false});
 outerViewport.addEventListener("pointerup",function(e){outerFinish(false,e.pointerId);});
 outerViewport.addEventListener("pointercancel",function(e){outerFinish(true,e.pointerId);});
 outerViewport.addEventListener("lostpointercapture",function(e){if(e.target===outerViewport)outerFinish(true,e.pointerId);});
 outerViewport.addEventListener("click",function(e){if(Date.now()<osuppress){e.preventDefault();e.stopPropagation();}},true);
 // ---- inner 电影 / 电视剧 / 动漫 pager drag; hands over to the outer pager at edges ----
 innerViewport.addEventListener("pointerdown",function(e){if(e.button!==0||e.isPrimary===false)return;if(e.target.closest("button:not(.card),input,textarea,select,a,.catalog-nav,.category-inline"))return;idrag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,axis:"",start:performance.now()};});
 innerViewport.addEventListener("pointermove",function(e){
  if(!idrag||idrag.id!==e.pointerId)return;
  var dx=e.clientX-idrag.x,dy=e.clientY-idrag.y;
  if(!idrag.axis&&Math.max(Math.abs(dx),Math.abs(dy))>10){
   idrag.axis=Math.abs(dx)>Math.abs(dy)*1.2?"x":"y";
   if(idrag.axis==="x"){try{innerViewport.setPointerCapture(e.pointerId);}catch(_){}innerTrack.classList.add("no-slide");}
  }
  if(idrag.axis!=="x")return;
  if((active===names.length-1&&dx<0&&mainActive===0)||(active===0&&dx>0&&mainActive===1)){
   var x0=idrag.x,y0=idrag.y;idrag=null;innerTrack.classList.remove("no-slide");outerStartRaw(e.pointerId,x0,y0);outerMove(e,e.pointerId,e.clientX,e.clientY);return;
  }
  idrag.dx=dx;var d=dx;if((active===0&&dx>0)||(active===names.length-1&&dx<0))d*=.23;
  innerTrack.style.transform="translateX(calc("+(-active*100)+"% + "+d+"px))";
  if(e.cancelable)e.preventDefault();
 },{passive:false});
 function innerFinish(cancel,id){
  if(!idrag||idrag.id!==id)return;var g=idrag;idrag=null;
  if(g.axis!=="x"){innerTrack.classList.remove("no-slide");return;}
  isuppress=Date.now()+350;
  if(cancel){selectInner(active,true);return;}
  var threshold=Math.min(90,innerViewport.clientWidth*.2),swipe=Math.abs(g.dx)>threshold||(Math.abs(g.dx)>28&&Math.abs(g.dx)/Math.max(1,performance.now()-g.start)>.42);
  selectInner(active+(swipe?(g.dx<0?1:-1):0),true);
 }
 innerViewport.addEventListener("pointerup",function(e){innerFinish(false,e.pointerId);});
 innerViewport.addEventListener("pointercancel",function(e){innerFinish(true,e.pointerId);});
 innerViewport.addEventListener("lostpointercapture",function(e){if(e.target===innerViewport)innerFinish(true,e.pointerId);});
 innerViewport.addEventListener("click",function(e){if(Date.now()<isuppress){e.preventDefault();e.stopPropagation();}},true);
 root.__checkpoint=function(){return {discoverTab:mainActive===1?"live":names[currentInner()],discoverMain:mainActive===1?"live":"category"};};
 root.__switchDiscover=function(name){if(name==="live"){selectMain(1,true);return;}var i=names.indexOf(name);if(i>=0){if(mainActive!==0)selectMain(0,false);if(i!==active)selectInner(i,true);}};
 root.__handleBack=function(){if(mainActive===1){selectMain(0,true);return true;}return false;};
 root.__suspend=function(){if(panes[active]&&panes[active].__suspend)panes[active].__suspend();if(liveBuilt&&livePane.__suspend)livePane.__suspend();};
 root.__resume=function(){try{var p=panes[active];if(mainActive===0&&p){if(p.__resume)p.__resume();if(p.__remeasure)requestAnimationFrame(p.__remeasure);}else if(mainActive===1&&liveBuilt&&livePane.__resume){livePane.__resume();}}catch(_){}requestAnimationFrame(function(){if(root.__syncTop)root.__syncTop();});};
 // Initial render: show a lightweight shell and skeleton immediately, then build filters/cards after first paint.
 var startIdx=Math.max(0,names.indexOf(initInner));
 active=startIdx;
 if(panes[startIdx])panes[startIdx].innerHTML='<div class="category-inline"></div><div class="category-results">'+skeletonGrid(8)+'</div>';
 innerTrack.classList.add("no-slide");applyInner();
 if(initMain===1){mainActive=1;}
 outerTrack.classList.add("no-slide");applyMain();
 function bootDiscoverPanes(){
  if(root.__alive===false)return;
  if(active===startIdx&&!built[startIdx])ensure(startIdx);
  if(mainActive===1&&!liveBuilt){liveBuilt=true;livePane.__alive=true;if(window.Pages&&Pages.live)Pages.live(livePane,{embedded:true});}
  applyInner();applyMain();if(root.__syncTop)root.__syncTop();
 }
 requestAnimationFrame(function(){
  if(root.isConnected){innerTrack.classList.remove("no-slide");outerTrack.classList.remove("no-slide");}
  requestAnimationFrame(function(){setTimeout(bootDiscoverPanes,0);});
 });
 root.__warmRest=function(){if(root.__alive===false)return;names.forEach(function(n,i){if(i!==active&&!built[i])setTimeout(function(){if(root.__alive!==false&&!built[i])ensure(i);},40);});setTimeout(function(){if(root.__alive!==false&&!liveBuilt)ensureLive();},220);};
 if(root.__syncTop)root.__syncTop();
};
// Warm the Android 分类 tab while the app is idle so the first bottom-tab switch is instant.
var DiscoverPrewarm={root:null};
window.prewarmDiscover=function(){
 if(isDesktop()||!App.ready)return;
 if(Router.current&&Router.current.page==="category")return;
 if(!window.mainTabs)return;
 if(mainTabs.category&&mainTabs.category.root&&mainTabs.category.root.__alive)return;
 if(DiscoverPrewarm.root&&DiscoverPrewarm.root.__alive)return;
 try{
  var root=document.createElement("div");root.id="page";root.className="page category-page discover-page";root.__alive=true;
  DiscoverPrewarm.root=root;
  Pages.discover(root,{});
  if(root.__alive!==false){mainTabs.category={page:"category",params:{},scroll:0,root:root};setTimeout(function(){if(root.__alive!==false&&root.__warmRest)root.__warmRest();},900);}
 }catch(e){console.warn("prewarm category failed",e);DiscoverPrewarm.root=null;}
};
// Keep all existing library operations; one Android entry contains the two original pages.
Pages.library=function(root){
 var names=["history","favorites"],selected=Settings.get("mobileLibraryTab","history"),index=selected==="favorites"?1:0,children=[],drag=null,suppress=0;
 root.classList.add("library-pager-page");root.innerHTML='<div class="library-merged-head"></div><div class="tabs library-merged-tabs" role="tablist"><span class="lmt-thumb" aria-hidden="true"></span><button class="tab" role="tab" data-t="history"><span class="lmt-ico">'+icon("history")+'</span><span class="lmt-label">历史</span></button><button class="tab" role="tab" data-t="favorites"><span class="lmt-ico">'+icon("heart")+'</span><span class="lmt-label">收藏</span></button></div><div class="library-pager"><div class="library-track"></div></div>';
 var tabs=root.querySelectorAll(".library-merged-tabs .tab"),head=root.querySelector(".library-merged-head"),tabbarEl=root.querySelector(".library-merged-tabs"),viewport=root.querySelector(".library-pager"),track=root.querySelector(".library-track");
 function ensure(i){if(children[i])return children[i];var child=el('<div class="page library-merged-content" role="tabpanel"></div>');child.__alive=true;track.insertBefore(child,track.children[i]||null);children[i]=child;Pages[names[i]](child);
  var lastLibY=0;child.addEventListener("scroll",function(ev){if(!root.isConnected)return;var tgt=(ev.target&&ev.target.scrollTop!==undefined)?ev.target:child;var y=child.scrollTop||tgt.scrollTop||0,dy=y-lastLibY;if(Math.abs(dy)<2)return;lastLibY=y;if(y<=10){tabbarEl.classList.remove("lib-tabs-hidden");}else if(dy>7){tabbarEl.classList.add("lib-tabs-hidden");}else if(dy<-7){tabbarEl.classList.remove("lib-tabs-hidden");}},{passive:true,capture:true});var top=child.querySelector(".library-sticky-head .topbar")||child.querySelector(".topbar");if(top){top.classList.add("library-merged-topbar");top.querySelectorAll("#back").forEach(function(b){b.removeAttribute("id");b.classList.add("merged-page-back");});head.appendChild(top);}return child;}
 ensure(0);ensure(1);
 function select(i,animate){index=Math.max(0,Math.min(1,i));track.classList.toggle("no-slide",!animate);track.style.transform="translateX("+(-100*index)+"%)";children.forEach(function(c,j){c.inert=j!==index;c.setAttribute("aria-hidden",String(j!==index));});tabs.forEach(function(b,j){b.classList.toggle("active",j===index);b.setAttribute("aria-selected",String(j===index));});tabbarEl.style.setProperty("--lmt-idx",String(index));tabbarEl.classList.remove("lib-tabs-hidden");head.querySelectorAll(".library-merged-topbar").forEach(function(t,j){t.classList.toggle("is-active",j===index);});Settings.set("mobileLibraryTab",names[index]);if(root.__syncTop)root.__syncTop();}
 tabs.forEach(function(b,i){b.onclick=function(){select(i,true);};});select(index,false);
 viewport.addEventListener("pointerdown",function(e){if(e.pointerType!=="touch"||!e.isPrimary||e.target.closest("button,input,textarea,.library-date-tabs,.move-btns"))return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,axis:"",t:performance.now()};});
 viewport.addEventListener("pointermove",function(e){if(!drag||drag.id!==e.pointerId)return;var dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.axis&&Math.max(Math.abs(dx),Math.abs(dy))>12){drag.axis=Math.abs(dx)>Math.abs(dy)*1.3?"x":"y";if(drag.axis==="x"){track.classList.add("no-slide");try{viewport.setPointerCapture(e.pointerId);}catch(_){}}}if(drag.axis!=="x")return;drag.dx=dx;if((index===0&&dx>0)||(index===1&&dx<0))dx*=.22;track.style.transform="translateX(calc("+(-100*index)+"% + "+dx+"px))";if(e.cancelable)e.preventDefault();});
 function finish(e,cancel){if(!drag||drag.id!==e.pointerId)return;var d=drag;drag=null;if(d.axis!=="x")return;suppress=Date.now()+350;var swipe=Math.abs(d.dx)>Math.min(90,viewport.clientWidth*.23)||(Math.abs(d.dx)>35&&Math.abs(d.dx)/Math.max(1,performance.now()-d.t)>.45);select(index+(!cancel&&swipe?(d.dx<0?1:-1):0),true);}
 viewport.addEventListener("pointerup",function(e){finish(e,false);});viewport.addEventListener("pointercancel",function(e){finish(e,true);});viewport.addEventListener("lostpointercapture",function(e){if(e.target===viewport)finish(e,true);});viewport.addEventListener("click",function(e){if(Date.now()<suppress){e.preventDefault();e.stopPropagation();}},true);
 root.__handleBack=function(){var c=children[index];return c.__handleBack?c.__handleBack():false;};root.__suspend=function(){children.forEach(function(c){if(c.__suspend)c.__suspend();});};root.__resume=function(){children.forEach(function(c){if(c.__resume)c.__resume();});};
};
