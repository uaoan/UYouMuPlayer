/* LogVar integration: independent of the existing danmaku engine and video source. */
var LogVar = (function(){
  function normalize(s){return String(s||"").replace(/【[^】]*】/g,"").replace(/\s*from\s+[\w.\-]+\s*$/i,"").replace(/\s*[（(](?:19|20)\d{2}[）)]\s*$/g,"").normalize("NFKC").toLowerCase().replace(/[\s·:：!！?？,，.。\-]/g,"");}
  function episodeNumber(e){var raw=e.episodeNumber,n=Number(raw);if(raw!==undefined&&raw!==null&&String(raw).trim()&&Number.isInteger(n)&&n>0)return n;var m=String(e.episodeTitle||"").match(/第\s*(\d+)\s*[话集期篇]|(?:^|\s)E(?:P)?\s*(\d+)(?=\D|$)|^\s*(\d{1,4})(?=\s|[.、:：\-]|$)/i);return m?Number(m[1]||m[2]||m[3]):null;}
  function episodeAt(list,n,allowSingle){var exact=list.filter(function(e){return episodeNumber(e)===n;});if(exact.length===1)return exact[0];if(exact.length>1)return null;if(allowSingle&&list.length===1&&n===1&&episodeNumber(list[0])===null)return list[0];return null;}
  function autoWork(list,title){var q=normalize(title);if(!q)return null;var exact=list.filter(function(w){return normalize(w.title)===q;});var lv=exact.filter(function(w){return w.provider==="logvar";});return lv.length===1?lv[0]:lv.length>1?null:exact.length===1?exact[0]:null;}
  function bytes(n){if(n<0)return "未知";if(n<1024)return n+" B";if(n<1048576)return (n/1024).toFixed(1)+" KB";return (n/1048576).toFixed(2)+" MB";}
  function providerName(p){return p==="dandan"?"弹弹Play":"LogVar";}
  function workProviderName(w){return w && w.via==="dandan" ? "弹弹Play" : providerName(w && w.provider);}
  function cleanDmErr(msg){var t=String(msg||"").trim();t=t.replace(/from \/?[0-9a-fA-F:.]+\s*\(port\s*\d+\)/g,"").replace(/\/[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/g,"").replace(/\(port\s*\d+\)/g,"").replace(/after\s*\d+\s*ms/g,"响应超时");if(/weeblify|failed to connect|timeout/i.test(t))return "";return t.slice(0,60);}
  function withTimeout(p, ms){return Promise.race([p, new Promise(function(_,rej){setTimeout(function(){rej(new Error("timeout"));},ms);})]);}
  function search(q,c){var providers=["logvar"];return Promise.all(providers.map(function(provider){return withTimeout(call("logvar.search",{keyword:q,provider:provider}), 125000).then(function(v){return {items:v||[],error:""};},function(e){return {items:[],error:cleanDmErr(e && e.message)};});})).then(function(res){var items=res.flatMap(function(r){return r.items;});var errs=res.map(function(r){return r.error;}).filter(Boolean);if(items.length>0)errs=[];return {items:items,errors:errs};});}
  function epList(w){return call("logvar.episodes",{provider:w.provider,id:w.id});}
  function comments(w,e){var id=e.episodeId;if(id==null||id==="")return Promise.reject(new Error("剧集缺少弹幕 ID"));return call("logvar.comments",{provider:w.provider,episodeId:String(id)});}
  function startForPlayback(){return call("logvar.settings").then(function(c){if(!c.enabled)return;return call("logvar.status").then(function(s){if(c.remote||(s.installed&&s.nodeAvailable!==false&&s.launchReady!==false))return call("logvar.start");});}).catch(function(){});}
  function matched(ctx,c,record){
    if(record&&record.mode==="original")return Promise.resolve(null);
    if(!c.enabled)return Promise.resolve(null);
    var work=record&&record.work;
    var pick=work?Promise.resolve(work):search(ctx.title,c).then(function(r){return autoWork(r.items,ctx.title);});
    return pick.then(function(w){if(!w)return null;return epList(w).then(function(list){var n=ctx.episode+(record?Number(record.offset||0):0),ep=null;
      if(record&&record.anchorEpisode===ctx.episode&&record.anchorId!=null)ep=list.find(function(e){return String(e.episodeId)===String(record.anchorId);});
      if(!ep&&record&&record.ordinal===true){var index=ctx.episode+Number(record.ordinalOffset||0)-1;ep=list[index];}
      if(!ep)ep=episodeAt(list,n,ctx.single);
      if(!ep)return null;return comments(w,ep).then(function(items){return {items:items||[],label:workProviderName(w)+" · "+w.title+" · "+(ep.episodeTitle||"第 "+n+" 集"),work:w};});
    });});
  }
  function settingsPanel(ctx,onChange){
    try { call("logvar.configure",{enabled:true}).then(function(nc){ if(nc){ c.enabled=true; if(c.dual===undefined)c.dual=true; var sw=sh&&sh.body?sh.body.querySelectorAll(".switch, .lv-switch, [role=switch]"):[]; for(var si=0;si<sw.length;si++){sw[si].classList.add("on");sw[si].classList.add("active");sw[si].setAttribute("aria-checked","true");} } }).catch(function(){}); } catch(_) {}
    var body=el('<div class="lv-panel lv-panel-v2">'+
      '<section class="lv-card lv-current" hidden>'+
        '<div class="lv-current-head"><span class="lv-current-ico">'+icon("film")+'</span><div><strong>当前影视匹配</strong><small>当前播放的影视与弹幕来源</small></div></div>'+
        '<div class="lv-current-info"></div>'+
        '<div class="lv-match-actions"><button type="button" class="btn lv-match"><span class="lv-action-icon">'+icon("search")+'</span><span class="lv-action-copy"><strong>搜索并选择弹幕</strong><small>查找影视 · 选择剧集与弹幕来源</small></span><span class="lv-action-arrow" aria-hidden="true">'+icon("chevRight")+'</span></button><div class="lv-match-secondary"><button type="button" class="btn lv-original"><strong>恢复原弹幕</strong><small>使用视频源自带弹幕</small></button><button type="button" class="btn lv-auto"><strong>恢复自动匹配</strong><small>按影视和集数智能匹配</small></button></div></div>'+
      '</section>'+
      '<section class="lv-card lv-hero">'+
        '<span class="lv-hero-icon">'+icon("danmaku")+'</span>'+
        '<div class="lv-hero-copy"><strong>开启弹幕匹配</strong><small>优先显示视频源原弹幕；没有原弹幕时，自动按影视名和集数匹配。</small></div>'+
        '<label class="lv-switch" title="开启弹幕匹配"><input type="checkbox" class="lv-enabled" aria-label="开启弹幕匹配"><span class="lv-switch-track"><i></i></span></label>'+
      '</section>'+
      '<section class="lv-card lv-option-card">'+
        '<div class="lv-option-copy"><strong>同时搜索弹弹Play</strong><small>多个备用弹幕来源，匹配更全</small></div>'+
        '<label class="lv-switch lv-switch-sm" title="同时搜索弹弹Play"><input type="checkbox" class="lv-dual" aria-label="同时搜索弹弹Play"><span class="lv-switch-track"><i></i></span></label>'+
      '</section>'+
      '<section class="lv-card lv-runtime">'+
        '<div class="lv-runtime-head"><div class="lv-runtime-title"><span class="lv-runtime-ico">'+icon("cpu")+'</span><div><strong>本地运行环境</strong><small>检测 Node.js 与 LogVar 是否已下载到本机</small></div></div><span class="lv-overall" data-state="checking">检测中</span></div>'+
        '<div class="lv-status" aria-live="polite">正在检查本地运行环境…</div>'+
        '<div class="lv-deps">'+
          '<div class="lv-dep"><span class="lv-dep-ico">'+icon("download")+'</span><div class="lv-dep-copy"><strong>Node.js</strong><small class="lv-node-detail">检测中…</small></div><span class="lv-dep-state lv-node-state" data-state="checking">检测中</span></div>'+
          '<div class="lv-dep"><span class="lv-dep-ico">'+icon("danmaku")+'</span><div class="lv-dep-copy"><strong>LogVar</strong><small class="lv-logvar-detail">检测中…</small></div><span class="lv-dep-state lv-logvar-state" data-state="checking">检测中</span></div>'+
        '</div>'+
        '<div class="lv-progress-card" hidden><div class="lv-progress-head"><span class="lv-progress-label">正在下载运行环境…</span><span class="lv-progress-pct"></span></div><progress class="lv-progress" max="100" value="0"></progress><div class="lv-transfer"></div></div>'+
        '<div class="lv-actions"><button type="button" class="btn btn-primary lv-download">'+icon("download")+'<span>在线下载</span></button><button type="button" class="btn lv-reinstall" hidden>'+icon("refresh")+'<span>重新安装 / 更新</span></button><button type="button" class="btn lv-cancel" hidden>取消下载</button><button type="button" class="btn btn-primary lv-start" hidden>'+icon("play")+'<span>启动服务</span></button><button type="button" class="btn lv-stop" hidden>停止服务</button><button type="button" class="btn icon-btn lv-refresh" title="重新检测" aria-label="重新检测本地环境">'+icon("refresh")+'</button></div>'+
        '<div class="lv-runtime-foot"><span class="lv-node"></span><button type="button" class="lv-diag-link lv-diagnostic">复制诊断</button></div>'+
      '</section>'+
      '<div class="lv-hint">'+icon("info")+'<span>没有检测到 Node.js 或 LogVar 时，点击“在线下载”会自动获取并安装；完成后自动启动本地弹幕服务。</span></div>'+
    '</div>');
    var q=function(sel){return body.querySelector(sel);},closed=false,timer=0,busy=false,config=null,startPending=false,lastNote="",lastNoteAt=0,lastStatus=null;
    body.prepend(q(".lv-current"));
    var lastPhase=null;
    var sh=sheet({title:"弹幕配置",body:body,unanchored:true,center:true,onClose:function(){closed=true;clearTimeout(timer);}});
    sh.root.classList.add("lv-settings-sheet");
    function note(msg){var now=Date.now();if(!closed&&(msg!==lastNote||now-lastNoteAt>3500)){lastNote=msg;lastNoteAt=now;toast(msg);}}
    function startService(force){if(startPending||closed)return;startPending=true;q(".lv-start").disabled=true;call("logvar.start",{force:!!force}).then(function(){if(force)note("已启动本地弹幕服务");change();},function(e){if(!closed)q(".lv-status").textContent=e.message;}).finally(function(){startPending=false;if(lastStatus)draw(lastStatus);});}
    function change(){if(onChange)onChange();}
    function cfg(p){return call("logvar.configure",p).then(function(c){config=c;renderConfig();change();return c;}).catch(function(e){note(e.message);if(config)renderConfig();throw e;});}
    function renderConfig(){if(!config)return;q(".lv-enabled").checked=!!config.enabled;q(".lv-dual").checked=!!config.dual;}
    function setDep(stateEl,detailEl,state,label,detail){stateEl.dataset.state=state;stateEl.textContent=label;detailEl.textContent=detail;}
    function draw(s){if(closed)return;lastStatus=s;var previous=lastPhase;lastPhase=s.phase;if(previous&&previous!=="installed"&&s.phase==="installed"&&config&&config.enabled){change();}
      var active=["resolving","downloading","extracting","canceling"].includes(s.phase);
      var installed=!!s.installed;
      var nodeErr=!!s.usesBundledNode&&s.nodeAvailable===false;
      var nodeDone=installed||(active&&Number(s.componentIndex)>=2);
      var logvarDone=installed;
      var running=!!s.running,starting=!!s.starting;
      var overallText=active?(s.phase==="extracting"?"处理中":s.phase==="resolving"?"准备中":"下载中"):s.phase==="error"?"安装失败":running?"运行中":starting?"启动中":installed?(nodeErr?"组件缺失":"已就绪"):"未安装";
      var overallState=active?"busy":s.phase==="error"?"error":running||starting?"ok":installed?(nodeErr?"warn":"ok"):"idle";
      var ob=q(".lv-overall");ob.textContent=overallText;ob.dataset.state=overallState;
      var statusText="";
      if(active){var compName=s.component==="node"?"Node.js":s.component==="logvar"?"LogVar":"";statusText=(s.phase==="resolving"?"正在获取依赖清单…":s.phase==="extracting"?"正在校验并解压"+(compName?" "+compName:"")+"…":s.phase==="canceling"?"正在取消下载…":"正在下载 "+(compName||"运行环境")+"…")+(compName?" · 第 "+(s.componentIndex||1)+" / 2 项":"");}
      else if(s.phase==="error")statusText="安装失败："+(s.error||"请重试");
      else if(s.phase==="canceled")statusText="已取消下载，可重新在线下载";
      else if(installed&&nodeErr)statusText="依赖已下载，但当前 APK 缺少 Node 启动器，请安装完整新版 APK";
      else if(installed)statusText=running?"本地服务运行中 · 127.0.0.1:9321":starting?"正在启动本地服务…":"本地运行环境已就绪";
      else statusText="尚未检测到本地运行环境，点击“在线下载”即可自动安装";
      if(s.serviceError&&!active&&installed&&!running)statusText+=" · "+s.serviceError;
      q(".lv-status").textContent=statusText;
      var ns=q(".lv-node-state"),nd=q(".lv-node-detail");
      if(active&&s.component==="node"){var pct=s.percent==null?null:s.percent.toFixed(0);setDep(ns,nd,"busy",s.phase==="extracting"?"解压中":pct!=null?pct+"%":"下载中","正在"+(s.phase==="extracting"?"解压 Node.js ":"下载 Node.js ")+(s.received>0?bytes(s.received)+(s.total>0?" / "+bytes(s.total):""):""));}
      else if(nodeErr){setDep(ns,nd,"error","缺失","当前 APK 未包含 Node 启动器，请安装完整新版 APK");}
      else if(nodeDone){setDep(ns,nd,"ok","已就绪",s.nodeVersion?"版本 "+s.nodeVersion+(s.usesBundledNode&&s.bundledNodeVersion?" · 运行中 "+s.bundledNodeVersion:""):"已下载到本地");}
      else if(active){setDep(ns,nd,"busy","等待中","准备下载 Node.js…");}
      else {setDep(ns,nd,"idle","未检测到","尚未下载 Node.js，可在线下载");}
      var ls=q(".lv-logvar-state"),ld=q(".lv-logvar-detail");
      if(active&&s.component==="logvar"){var pct2=s.percent==null?null:s.percent.toFixed(0);setDep(ls,ld,"busy",s.phase==="extracting"?"解压中":pct2!=null?pct2+"%":"下载中","正在"+(s.phase==="extracting"?"解压 LogVar ":"下载 LogVar ")+(s.received>0?bytes(s.received)+(s.total>0?" / "+bytes(s.total):""):""));}
      else if(logvarDone){setDep(ls,ld,"ok","已就绪",s.logvarVersion?"版本 "+s.logvarVersion:"已下载到本地");}
      else if(active){setDep(ls,ld,"busy","等待中","等待 Node.js 下载完成");}
      else {setDep(ls,ld,"idle","未检测到","尚未下载 LogVar，可在线下载");}
      var pc=q(".lv-progress-card");pc.hidden=!active;var p=q(".lv-progress");
      if(active){q(".lv-progress-label").textContent=s.phase==="resolving"?"正在获取依赖清单…":s.phase==="extracting"?"正在校验并解压"+(s.component==="logvar"?" LogVar":" Node.js")+"…":s.phase==="canceling"?"正在取消…":"正在下载"+(s.component==="logvar"?" LogVar":" Node.js")+"…";q(".lv-progress-pct").textContent=s.percent==null?"":s.percent.toFixed(0)+"%";if(s.percent==null)p.removeAttribute("value");else p.value=s.percent;q(".lv-transfer").textContent=s.received>0?bytes(s.received)+" / "+bytes(s.total)+(s.speed>0?" · "+bytes(s.speed)+"/s":""):"";}
      else {q(".lv-transfer").textContent="";}
      q(".lv-download").hidden=installed||active;q(".lv-download").disabled=nodeErr||startPending;
      q(".lv-reinstall").hidden=!installed||active;q(".lv-reinstall").disabled=startPending;
      q(".lv-cancel").hidden=!active;q(".lv-cancel").disabled=s.phase==="canceling";
      q(".lv-start").hidden=!installed||running||active;q(".lv-start").disabled=startPending||starting||active||nodeErr||s.launchReady===false;
      q(".lv-stop").hidden=!(running||starting);q(".lv-stop").disabled=!running&&!starting;
      q(".lv-node").textContent=(s.abi?"架构 "+s.abi+" · ":"")+(s.nodeVersion?"Node "+s.nodeVersion+" / LogVar "+(s.logvarVersion||""):"尚未安装运行时");
    }
    function poll(){if(closed)return;call("logvar.status").then(draw,function(e){if(!closed)q(".lv-status").textContent=e.message;}).finally(function(){if(!closed)timer=setTimeout(poll,500);});}
    function download(){if(closed)return;note("开始下载本地运行环境…");call("logvar.download").then(draw,function(e){note(e.message);});}
    q(".lv-enabled").onchange=function(){var on=this.checked;cfg({enabled:on}).then(function(){if(!on)return;call("logvar.status").then(function(s){if(!s.installed){if(!["resolving","downloading","extracting","canceling"].includes(s.phase))download();}else if(s.nodeAvailable!==false&&s.launchReady!==false)startService(false);});}).catch(function(){});};
    q(".lv-dual").onchange=function(){cfg({dual:this.checked}).catch(function(){});};
    q(".lv-refresh").onclick=function(){if(closed)return;clearTimeout(timer);q(".lv-status").textContent="正在重新检测本地运行环境…";poll();};
    q(".lv-diagnostic").onclick=function(){var s=lastStatus||{};var report=["LogVar 本地服务诊断","平台："+(s.platform||"未知"),"架构："+(s.abi||"未知"),"依赖已下载："+!!s.installed,"Node 启动器存在："+!!s.nodeAvailable,"下载 Node："+(s.nodeVersion||"未知"),"启动器加载的 Node："+(s.bundledNodeVersion||"未知"),"服务运行："+!!s.running,q(".lv-status").textContent,q(".lv-node").textContent].join("\n");call("device.copy",{text:report}).then(function(){note("运行诊断已复制");},function(e){note(e.message);});};
    q(".lv-download").onclick=download;q(".lv-reinstall").onclick=download;q(".lv-cancel").onclick=function(){call("logvar.cancel").then(draw,function(e){note(e.message);});};
    q(".lv-start").onclick=function(){startService(true);};q(".lv-stop").onclick=function(){call("logvar.stop").then(function(){note("已停止本地弹幕服务");},function(e){note(e.message);});};
    function current(){if(!ctx)return;call("logvar.match",{key:ctx.key}).then(function(r){if(!closed)q(".lv-current-info").textContent=ctx.title+" · 第 "+ctx.episode+" 集\n"+(r&&r.mode==="original"?"优先原弹幕":r&&r.work?"已匹配："+workProviderName(r.work)+" · "+r.work.title:"自动匹配")+(ctx.label?"\n当前显示："+ctx.label():"");});}
    function saveMatch(v){if(busy)return Promise.reject(new Error("正在保存，请稍后重试"));busy=true;return call("logvar.match",{key:ctx.key,value:v}).then(function(){current();change();note("已更新弹幕匹配");},function(e){note(e.message);throw e;}).finally(function(){busy=false;});}
    if(ctx){q(".lv-current").hidden=false;q(".lv-original").onclick=function(){saveMatch({mode:"original"}).catch(function(){});};q(".lv-auto").onclick=function(){saveMatch(null).catch(function(){});};q(".lv-match").onclick=function(){if(!config||!config.enabled){note("请先开启弹幕匹配");return;}matchPanel(ctx,config,saveMatch);};current();}
    call("logvar.settings").then(function(c){if(closed)return;config=c;renderConfig();function go(){if(closed)return;poll();}if(c.remote||c.token){call("logvar.configure",{remote:"",token:""}).then(function(n){if(closed)return;config=n;renderConfig();},function(){}).finally(go);}else go();},function(e){note(e.message);});
    return sh;
  }
  function matchPanel(ctx,c,save){
    var body=el('<div class="lv-panel lv-match-modern lv-match-v2">'+
      '<div class="lvm-top"><div class="lvm-now-card"><span class="lvm-now-badge">'+icon("play")+' 正在匹配</span><strong class="lvm-title"></strong><span class="lvm-now"></span></div></div>'+
      '<div class="lvm-steps" aria-label="匹配步骤"><span class="active"><i>1</i>选择作品</span><span><i>2</i>选择剧集</span><span><i>3</i>确认应用</span></div>'+
      '<div class="lvm-searchbox"><span class="lvm-search-ico" aria-hidden="true">'+icon("search")+'</span><input class="lv-query" placeholder="输入影视名称搜索弹幕" aria-label="影视名称"><button type="button" class="lv-go"><span>搜索</span>'+icon("search")+'</button></div>'+
      '<div class="lvm-headbar"><button type="button" class="lvm-back" hidden>'+icon("back")+'<span>返回搜索结果</span></button><div class="lvm-heading"><strong class="lvm-section">影视搜索结果</strong><span class="lvm-count"></span></div></div>'+
      '<div class="lv-match-note" role="status" aria-live="polite" hidden></div>'+
      '<div class="lv-results"><div class="lvm-search-results"></div><div class="lvm-detail-results" hidden></div></div>'+
      '<div class="lvm-confirm" hidden><div class="lvm-confirm-copy"><span class="lvm-confirm-tag">'+icon("check")+' 已选择</span><strong class="lvm-selected"></strong><small class="lvm-selected-stats" role="status" aria-live="polite"></small><small class="lvm-confirm-note">确认后替换本集弹幕，后续剧集沿用此匹配。</small></div><button type="button" class="lvm-apply"><span>应用匹配</span>'+icon("check")+'</button></div>'+
    '</div>'),q=function(s){return body.querySelector(s);},rev=0,applyRev=0,closed=false,selected=null,view="search",sh=sheet({title:"搜索并选择弹幕",body:body,unanchored:true,center:true,onBack:backToResults,onClose:function(){closed=true;rev++;applyRev++;cancelRender();stopStats();if(posterObserver)posterObserver.disconnect();sh.body.removeEventListener("scroll",onScroll);}});
    sh.root.classList.add("lv-match-sheet");q(".lv-query").value=ctx.title;q(".lvm-title").textContent=ctx.title;q(".lvm-now").textContent="当前播放 · 第 "+ctx.episode+" 集";
    function valid(r){return !closed&&r===rev;}
    function step(n){body.querySelectorAll(".lvm-steps span").forEach(function(x,i){x.classList.toggle("active",i===n);x.classList.toggle("done",i<n);});}
    function message(text){q(".lv-match-note").textContent=text||"";q(".lv-match-note").hidden=!text;}
    function btn(label,sub,fn,tag){var b=el('<button type="button" class="lv-result"><span class="lvm-result-icon" aria-hidden="true"></span><span class="lvm-result-copy"><strong></strong><small></small></span><span class="lvm-result-arrow" aria-hidden="true">'+icon("chevRight")+'</span></button>');b.querySelector(".lvm-result-icon").textContent=tag||"▶";b.querySelector("strong").textContent=label;b.querySelector("small").textContent=sub;b.onclick=fn;return b;}
    function poster(url){var box=el('<span class="lvm-poster"></span>');box.innerHTML=coverImg(url,"","").replace(' src="',' data-lv-src="');var img=box.querySelector("img");if(img){if(posterObserver)posterObserver.observe(img);else loadPoster(img);}return box;}
    function number(v){return v!==null&&v!==undefined&&String(v).trim()!==""&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;}
    function duration(v){var n=number(v);if(n===null||n<=0)return "时长未知";n=Math.floor(n);var h=Math.floor(n/3600),m=Math.floor(n%3600/60),sec=String(n%60).padStart(2,"0");return (h?h+":"+String(m).padStart(2,"0"):String(m))+":"+sec;}
    // Retain the actual search DOM (including decoded covers) while browsing episodes.
    var results=q(".lvm-search-results"),detailResults=q(".lvm-detail-results"),searchInfo=null,searchScroll=0,searchAnchor=null,searchAnchorY=0;
    var renderFrame=0,searchBuild=null,episodeBuild=null,selectedButton=null,episodeCache=new Map(),statsCache=new Map(),statsPending=new Map();
    var statsObserver=null,statsJobs=[],statsVisible=new Set(),statsTimer=0,statsActive=0,lastScroll=0;
    function loadPoster(img){if(img.dataset.lvSrc){img.src=img.dataset.lvSrc;delete img.dataset.lvSrc;}}
    var posterObserver=typeof IntersectionObserver!=="undefined"?new IntersectionObserver(function(entries){entries.forEach(function(entry){if(entry.isIntersecting&&entry.target.isConnected){posterObserver.unobserve(entry.target);loadPoster(entry.target);}});},{root:sh.body,rootMargin:"180px 0px"}):null;
    function clearPane(pane){if(posterObserver)pane.querySelectorAll("img[data-lv-src]").forEach(function(img){posterObserver.unobserve(img);});pane.replaceChildren();}
    function remember(map,key,value,limit){map.delete(key);map.set(key,value);if(map.size>limit)map.delete(map.keys().next().value);}
    // Work in small batches, yielding a paint between batches even on slow WebViews.
    function cancelRender(){if(renderFrame)cancelAnimationFrame(renderFrame);renderFrame=0;}
    function scheduleRender(){if(renderFrame||closed)return;renderFrame=requestAnimationFrame(renderBatch);}
    function renderBatch(){renderFrame=0;if(closed)return;var build=view==="search"?searchBuild:episodeBuild;if(!build)return;var fragment=document.createDocumentFragment(),start=performance.now(),n=0;
      while(build.index<build.items.length&&n<12&&(n===0||performance.now()-start<5)){var node=build.make(build.items[build.index],build.index++);if(node)fragment.appendChild(node);n++;}
      build.target.appendChild(fragment);
      if(build.index<build.items.length)scheduleRender();else if(view==="search")searchBuild=null;else episodeBuild=null;
    }
    function stopStats(){selectionBusy=false;if(statsObserver)statsObserver.disconnect();statsObserver=null;clearTimeout(statsTimer);statsTimer=0;statsJobs=[];statsVisible.clear();}
    function onScroll(){lastScroll=performance.now();scheduleStats();}
    sh.body.addEventListener("scroll",onScroll,{passive:true});
    function scheduleStats(){clearTimeout(statsTimer);if(closed||view!=="episodes"||!statsJobs.length)return;statsTimer=setTimeout(pumpStats,Math.max(140,180-(performance.now()-lastScroll)));}
    function pumpStats(){statsTimer=0;if(closed||view!=="episodes"||statsActive||selectionBusy)return;if(performance.now()-lastScroll<175){scheduleStats();return;}
      // Do not request every episode just because it was visible during a fast fling.
      var bounds=sh.body.getBoundingClientRect();
      var job=statsJobs.find(function(j){if(j.done||!j.node.isConnected||statsObserver&&!statsVisible.has(j))return false;var rect=j.node.getBoundingClientRect();return rect.bottom>bounds.top&&rect.top<bounds.bottom+80;});
      if(!job)return;job.done=true;if(statsObserver)statsObserver.unobserve(job.node);statsVisible.delete(job);
      if(completeStats(job.e,statsCache.get(job.key))){job.draw(statsCache.get(job.key));scheduleStats();return;}
      statsActive++;fetchStats(job).then(job.draw,function(){job.draw(statsCache.get(job.key)||{});}).finally(function(){statsActive--;scheduleStats();});
    }
    function mergedStats(e,v){v=v||{};var count=number(e.commentCount),time=number(e.videoDuration);if(count===null)count=number(v.commentCount);if(!time)time=number(v.videoDuration);return {commentCount:count,videoDuration:time>0?time:null};}
    function completeStats(e,v){var m=mergedStats(e,v);return m.commentCount!==null&&m.videoDuration!==null;}
    function statsText(e,v,settled){var m=mergedStats(e,v);return (m.commentCount===null?(settled?"弹幕数未提供":"弹幕数未知"):Math.floor(m.commentCount).toLocaleString("zh-CN")+" 条弹幕")+" · "+(m.videoDuration===null&&settled?"时长未提供":duration(m.videoDuration));}
    function fetchStats(job){var pending=statsPending.get(job.key);if(pending)return pending;pending=Promise.resolve().then(function(){return call("logvar.episodeStats",{provider:job.w.provider,episodeId:String(job.e.episodeId)});}).then(function(v){var old=statsCache.get(job.key)||{},next=mergedStats(old,v||{});if(next.commentCount!==null||next.videoDuration!==null)remember(statsCache,job.key,next,400);return next;}).finally(function(){statsPending.delete(job.key);});statsPending.set(job.key,pending);return pending;}
    // Selected episode takes priority over idle viewport prefetch. Never apply before the
    // request settles; a missing server field remains honest and does not block matching forever.
    var selectionBusy=false,selectionTask=null;
    function preflight(pick,job){var r=rev,a=applyRev;function current(){return valid(r)&&a===applyRev&&selected===pick;}var text=q(".lvm-selected-stats"),apply=q(".lvm-apply");var known=statsCache.get(job.key)||{};
      if(completeStats(job.e,known)){selectionBusy=false;text.textContent=statsText(job.e,known,true);apply.disabled=false;scheduleStats();return;}
      selectionBusy=true;apply.disabled=true;text.textContent="正在加载弹幕数量和时长…";job.draw(known,"loading");job.done=true;if(statsObserver)statsObserver.unobserve(job.node);statsVisible.delete(job);
      // Only one selected request at a time, coalesce same-episode requests, and skip obsolete queued picks.
      var previous=selectionTask||Promise.resolve();var task=previous.catch(function(){}).then(function(){if(!current())return;var pending=statsPending.get(job.key);return (pending||fetchStats(job)).catch(function(){return statsCache.get(job.key)||{};}).then(function(v){if(!current())return v;if(completeStats(job.e,v))return v;return fetchStats(job);});}).then(function(v){if(!current())return;v=v||statsCache.get(job.key)||{};job.draw(v,true);text.textContent=statsText(job.e,v,true);},function(){if(!current())return;var v=statsCache.get(job.key)||{};job.draw(v,true);text.textContent=statsText(job.e,v,true)+" · 查询失败，重新选择可重试";}).finally(function(){if(selectionTask===task)selectionTask=null;if(current()){selectionBusy=false;apply.disabled=false;scheduleStats();}});selectionTask=task;
    }
    function showEpisodeStats(w,e,node){var meta=el('<small class="lvm-episode-meta"></small>');node.querySelector(".lvm-result-copy").appendChild(meta);var key=JSON.stringify([w.provider,w.id,String(e.episodeId)]),r=rev;
      function draw(v,settled){if(closed||view!=="episodes"||r!==rev)return;var text=settled==="loading"?"正在加载弹幕数量和时长…":statsText(e,v,settled===true);if(meta.textContent!==text)meta.textContent=text;}
      var cached=statsCache.get(key);draw(cached||{});var job={w:w,e:e,node:node,key:key,draw:draw,done:false};node.__lvStats=job;if(completeStats(e,cached))return;statsJobs.push(job);if(statsObserver)statsObserver.observe(node);scheduleStats();
    }
    function restoreSearchHeader(){step(0);q(".lvm-back").hidden=true;q(".lvm-confirm").hidden=true;q(".lvm-section").textContent="影视搜索结果";q(".lvm-count").textContent=searchInfo?searchInfo.count:"";message(searchInfo?searchInfo.message:"");}
    function backToResults(){if(view!=="episodes"||closed)return false;rev++;applyRev++;cancelRender();stopStats();episodeBuild=null;selected=null;selectedButton=null;view="search";clearPane(detailResults);detailResults.hidden=true;results.hidden=false;restoreSearchHeader();
      // Restore the clicked card's offset as well as scrollTop (e.g. after rotation).
      sh.body.scrollTop=searchScroll;
      if(searchAnchor&&searchAnchor.isConnected){if(isDesktop())searchAnchor.focus({preventScroll:true});var delta=searchAnchor.getBoundingClientRect().top-sh.body.getBoundingClientRect().top-searchAnchorY;if(Math.abs(delta)>1)sh.body.scrollTop+=delta;}
      if(searchBuild)scheduleRender();return true;
    }
    function showResults(result){searchInfo={count:result.items.length+" 个来源",message:(result.items.length?"":"没有找到结果，请尝试其他关键词。")+(result.errors.length?(result.items.length?"":"\n")+result.errors.join("\n"):"")};restoreSearchHeader();var groups=new Map();result.items.forEach(function(w){var key=normalize(w.title)||w.title;var group=groups.get(key)||[];group.push(w);groups.set(key,group);});
      // Count individual sources rather than whole groups toward the frame budget.
      var tasks=[],sources=null;groups.forEach(function(items){items.forEach(function(w,i){tasks.push({w:w,group:i===0?items:null});});});
      searchBuild={items:tasks,index:0,target:results,make:function(task){var group=null,w=task.w,items=task.group;if(items){group=el('<section class="lvm-work"><div class="lvm-work-layout"><div class="lvm-work-content"><header><strong></strong><span></span></header><div class="lvm-source-list"></div></div></div></section>');group.querySelector(".lvm-work-layout").prepend(poster((items.find(function(w){return w.imageUrl;})||{}).imageUrl));group.querySelector("header strong").textContent=items[0].title;group.querySelector("header span").textContent=items.length+" 个来源";sources=group.querySelector(".lvm-source-list");}var b=btn(workProviderName(w)+(w.source?" / "+w.source:""),[w.type,w.episodeCount?w.episodeCount+" 集":""].filter(Boolean).join(" · ")||"选择剧集",function(){choose(w,b);},w.provider==="dandan"?"D":"L");sources.appendChild(b);return group;}};scheduleRender();
    }
    function run(){var keyword=q(".lv-query").value.trim();if(!keyword||closed)return;var r=++rev;applyRev++;cancelRender();stopStats();view="search";selected=null;selectedButton=null;searchInfo=null;searchBuild=null;episodeBuild=null;searchAnchor=null;searchScroll=0;clearPane(results);clearPane(detailResults);results.hidden=false;detailResults.hidden=true;restoreSearchHeader();sh.body.scrollTop=0;message("正在搜索弹幕源（首次使用自动准备本地弹幕引擎，稍候片刻）…");search(keyword,c).then(function(result){if(valid(r))showResults(result);}).catch(function(e){if(valid(r))message(e.message);});}
    function cachedEpisodes(w){var key=JSON.stringify([w.provider,w.id]);if(episodeCache.has(key))return episodeCache.get(key);var pending=epList(w).then(function(list){return Array.isArray(list)?list:[];},function(e){if(episodeCache.get(key)===pending)episodeCache.delete(key);throw e;});remember(episodeCache,key,pending,24);return pending;}
    function choose(w,anchor){if(view!=="search"||closed)return;searchScroll=sh.body.scrollTop;searchAnchor=anchor;searchAnchorY=anchor.getBoundingClientRect().top-sh.body.getBoundingClientRect().top;cancelRender();stopStats();var r=++rev;applyRev++;view="episodes";step(1);selected=null;selectedButton=null;q(".lvm-confirm").hidden=true;q(".lvm-back").hidden=false;q(".lvm-section").textContent=w.title;q(".lvm-count").textContent=workProviderName(w);results.hidden=true;detailResults.hidden=false;clearPane(detailResults);message("正在读取剧集…");sh.body.scrollTop=0;
      // Give navigation/loading feedback a frame before starting work or using cached results.
      requestAnimationFrame(function(){if(!valid(r))return;cachedEpisodes(w).then(function(list){if(!valid(r))return;message(list.length?"请选择与当前第 "+ctx.episode+" 集对应的剧集。":"没有可用剧集");var grid=el('<div class="lvm-episodes"></div>'),detail=el('<div class="lvm-episode-work"><div><strong></strong><small></small></div></div>');detail.prepend(poster(w.imageUrl||(list.find(function(e){return e.imageUrl;})||{}).imageUrl));detail.querySelector("strong").textContent=w.title;detail.querySelector("small").textContent=workProviderName(w)+" · "+list.length+" 集";detailResults.append(detail,grid);
        if(typeof IntersectionObserver!=="undefined"){var observer=new IntersectionObserver(function(entries){if(statsObserver!==observer||!valid(r))return;entries.forEach(function(entry){var job=entry.target.__lvStats;if(!job||job.done)return;if(entry.isIntersecting)statsVisible.add(job);else statsVisible.delete(job);});scheduleStats();},{root:sh.body,rootMargin:"80px 0px"});statsObserver=observer;}
        episodeBuild={items:list,index:0,target:grid,make:function(e,i){if(e.episodeId==null)return null;var n=episodeNumber(e),label=e.episodeTitle||"第 "+(i+1)+" 项",b=btn(label,n===ctx.episode?"当前集候选":"选择对应剧集",function(){applyRev++;if(selectedButton){var oldJob=selectedButton.__lvStats;if(oldJob)oldJob.draw(statsCache.get(oldJob.key)||{});selectedButton.classList.remove("selected");selectedButton.setAttribute("aria-pressed","false");}selectedButton=b;b.classList.add("selected");b.setAttribute("aria-pressed","true");step(2);selected={w:w,e:e,record:{mode:"matched",work:w,offset:n==null?0:n-ctx.episode,anchorEpisode:ctx.episode,anchorId:String(e.episodeId),ordinal:n==null,ordinalOffset:i+1-ctx.episode}};q(".lvm-selected").textContent=workProviderName(w)+" · "+label;q(".lvm-confirm").hidden=false;message("");preflight(selected,b.__lvStats);},String(n||i+1));b.setAttribute("aria-pressed","false");if(n===ctx.episode)b.classList.add("suggested");showEpisodeStats(w,e,b);return b;}};scheduleRender();},function(e){if(valid(r))message(e.message);});});
    }
    q(".lvm-apply").onclick=function(){if(!selected||selectionBusy)return;var pick=selected,r=rev,a=++applyRev;function current(){return valid(r)&&a===applyRev&&selected===pick;}q(".lvm-apply").disabled=true;message("正在验证弹幕…");comments(pick.w,pick.e).then(function(items){if(!current())return;if(!items.length){message("该集没有弹幕，请选择其他来源或剧集。");q(".lvm-apply").disabled=false;return;}return Promise.resolve(save(pick.record)).then(function(){if(current())sh.close();},function(err){if(current()){message(err.message);q(".lvm-apply").disabled=false;}});},function(err){if(current()){message(err.message);q(".lvm-apply").disabled=false;}});};
    q(".lvm-back").onclick=backToResults;q(".lv-go").onclick=run;q(".lv-query").onkeydown=function(e){if(e.key==="Enter")run();};run();return sh;
  }
  return {settingsPanel:settingsPanel,startForPlayback:startForPlayback,matched:matched,autoWork:autoWork,episodeAt:episodeAt,episodeNumber:episodeNumber,normalize:normalize};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=LogVar;