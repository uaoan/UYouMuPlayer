/* UMovie player: bilibili-style HTML player */
var Player = {
  active: false,
  st: null,
  open: function (opts) { Router.push("player", opts); },
  handleBack: function () {
    if (!this.active || !this.st) return false;
    if (this.st.fs) { this.toggleFS(); return true; }
    this.destroy();
    this.active = false;
    Router.back();
    return true;
  },
  toggleFS: function () { if (this.st && this.st.toggleFS) this.st.toggleFS(); },
  handleKey: function (e) {
    if (!this.active || !this.st || !this.st.onKey || !isDesktop()) return false;
    if (Overlays.length > 0) return false;
    var tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable) return false;
    return this.st.onKey(e);
  },
  destroy: function () { if (this.st && this.st.destroy) this.st.destroy(); }
};

// Every ordinary episode switch checks the current download index, not a stale UI badge.
function resolveEpisodeMedia(source,drama,chapter,index,requestId,sessionId,explicitCache,watchMedia,isCurrent,preferPan){
  function valid(){if(isCurrent&&!isCurrent())throw Error("播放请求已取消");}
  function local(id){valid();return call("downloads.play",{id:id}).then(function(m){return {url:m.url,hls:!!m.hls,partial:!!m.partial,offline:true,offlineCacheId:id};});}
  function network(){valid();return call("source.resolve",{source:source,dramaId:drama.id,dramaTitle:drama.title||drama.name||"",index:index+1,chapter:chapter,preferPan:preferPan||"",clientRequestId:requestId,clientSessionId:sessionId});}
  if(watchMedia)return call("watch.media",watchMedia).then(function(m){return {url:m.url,hls:m.hls,offline:true,watchRemote:true};});
  if(explicitCache)return local(chapter.offlineCacheId||explicitCache);
  return call("downloads.list").then(function(tasks){valid();var key=cacheIdentity(source,drama,chapter),match=(tasks||[]).find(function(t){return t.status==="completed"&&cacheIdentity(t.source,t.drama,t.chapter)===key;});return match?local(match.id):network();});
}

window.ensurePlayerBgShield = function () {
  if (!document || !document.head) return;
  var elS = document.getElementById("player-bg-shield");
  if (!elS) { elS = document.createElement("style"); elS.id = "player-bg-shield"; document.head.appendChild(elS); }
  if (!elS.textContent) elS.textContent =
    "html body.native-video.native-video.native-video.native-video.native-video.native-video, " +
    "html.native-video.native-video.native-video.native-video.native-video, " +
    "body.native-video.native-video.native-video.native-video.native-video #app, " +
    "body.native-video.native-video.native-video.native-video.native-video #main, " +
    "body.native-video.native-video.native-video.native-video.native-video .player-page, " +
    "body.native-video.native-video.native-video.native-video.native-video .player-stage, " +
    "body.native-video.native-video.native-video.native-video.native-video .video-wrap, " +
    "body.native-video.native-video.native-video.native-video.native-video #wrap, " +
    "body.native-video.native-video.native-video.native-video.native-video .player-stage-bg { " +
    "background: transparent !important; background-color: transparent !important; background-image: none !important; } " +
    "html body.native-video.native-video.native-video.native-video.native-video.native-video::before, " +
    "html body.native-video.native-video.native-video.native-video.native-video.native-video::after, " +
    "body.native-video.native-video.native-video.native-video #app::before, " +
    "body.native-video.native-video.native-video.native-video #app::after, " +
    "body.native-video.native-video.native-video.native-video .player-stage::before, " +
    "body.native-video.native-video.native-video.native-video .player-stage::after { content: none !important; display: none !important; opacity: 0 !important; visibility: hidden !important; } " +
    "body.native-video.native-video.native-video.native-video .player-stage { border: none !important; box-shadow: none !important; border-radius: 0 !important; } " +
    "html body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player:not(.native-video), " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player:not(.native-video) #app, " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player:not(.native-video) #main, " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player:not(.native-video) .player-page, " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player:not(.native-video) .player-stage { " +
    "background: #000 !important; background-color: #000 !important; background-image: none !important; } " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player::before, " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player::after, " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player #app::before, " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player #app::after { content: none !important; display: none !important; opacity: 0 !important; visibility: hidden !important; } " +
    "body.fullscreen-player.fullscreen-player.fullscreen-player.fullscreen-player .player-stage { border: none !important; border-radius: 0 !important; box-shadow: none !important; }";
  if (elS.parentNode !== document.head || document.head.lastElementChild !== elS) document.head.appendChild(elS);
};
Pages.player = function (root, params) {
  if(!params.loadHistory){Player.mount(root,params);return;}
  var h=params.history||{},pending=0;
  root.innerHTML='<div class="player-page history-loading"><div class="player-stage"><div class="p-top"><button class="icon-btn" id="history-back">'+icon("back")+'</button><div class="p-title">'+esc(h.title||"播放")+'</div></div><div class="history-wait"><div class="spinner"></div><span>正在加载剧集…</span></div></div></div>';
  root.querySelector("#history-back").onclick=function(){Router.back();};var box=root.querySelector(".history-wait");
  function resolve(){var attempt=++pending;box.innerHTML='<div class="spinner"></div><span>正在加载剧集…</span>';call("source.detail",{source:h.source,sourceId:h.sourceId||String(h.dramaId||"").replace(new RegExp("^"+h.source+":"),"")}).then(function(res){if(!root.__alive||!root.isConnected||attempt!==pending)return;var chapters=res&&res.chapters||[];if(!chapters.length)throw Error("没有可播放的剧集");var idx=chapters.findIndex(function(c){return String(c.id)===String(h.chapterId);});if(idx<0)idx=Math.max(0,Math.min(chapters.length-1,Number(h.episodeIndex)||0));Player.mount(root,Object.assign({},params,{loadHistory:false,drama:Object.assign({},params.drama,res.drama),chapters:chapters,index:idx,seasonGroups:res.seasonGroups||params.seasonGroups||null}));}).catch(function(e){if(!root.__alive||!root.isConnected||attempt!==pending)return;box.replaceChildren(errorView(e.message,resolve));});}
  resolve();
};

Player.mount = function (root, params) {
  var st = {
    source: params.source, watchRemote:!!params.watchMedia, sessionId:Date.now()+":"+Math.random(),
    drama: params.drama || {},
    chapters: params.chapters || [],
    index: params.index || 0,
    history: params.history || null,
    collections: Array.isArray(params.collections)?params.collections:[],collectionIndex:params.collectionIndex||0,
    seasonGroups: Array.isArray(params.seasonGroups)?params.seasonGroups.filter(function(g){return g&&g.sourceId&&g.drama;}):[],
    seasonIndex: 0,
    media: null, variants: [], lineIndex: 0,
    fs: false, locked: false, destroyed: false,
    speed: Settings.get("defaultSpeed", 1),
    boosted: false, boostPrev: 1,
    brightness: 0.6, volume: 1,
    timerEnd: 0, timerTotal: 0, timerLabel: "", stopAfterEpisode: false,
    resumeApplied: false, outroHandled: false,
    aspect: Settings.get("aspect", "contain")==="safeFit"?"contain":Settings.get("aspect", "contain"), zoom:1, zoomX:0, zoomY:0,
    gl: null, hls: null, saveTick: 0, histTick: 0, requestId: 0, attachId: 0, mediaReady: false, waitingLogin: false
  };
  // Build season groups from summary if adapter returned summary only, and locate current season index.
  if (!st.seasonGroups.length && params.drama && Array.isArray(params.drama.seasons) && params.drama.seasons.length > 1) {
    var dSummary = params.drama.seasons, built = [];
    for (var sgI = 0; sgI < dSummary.length; sgI++) {
      var sItem = dSummary[sgI];
      if (sItem && !sItem.isReserve) built.push({ source: st.source, sourceId: String(sItem.id), name: sItem.name || ('第' + (sItem.index || sgI + 1) + '季'), seasonIndex: sItem.index || sgI + 1, drama: Object.assign({}, params.drama, { id: 'hongguo:' + sItem.id, sourceId: String(sItem.id), title: sItem.title || params.drama.title, cover: sItem.cover || params.drama.cover }), chapters: String(sItem.id) === String(params.drama.sourceId) ? (params.chapters || []) : [] });
    }
    st.seasonGroups = built;
  }
  st.seasonGroups.sort(function (a, b) { return (Number(a.seasonIndex) || 0) - (Number(b.seasonIndex) || 0); });
  var initCurSId = String(st.drama.sourceId || String(st.drama.id || '').replace(/^hongguo:/, ''));
  st.seasonIndex = 0;
  for (var sgJ = 0; sgJ < st.seasonGroups.length; sgJ++) if (String(st.seasonGroups[sgJ].sourceId) === initCurSId) { st.seasonIndex = sgJ; break; }
  try { window.ensurePlayerBgShield(); } catch (_) {}
  this.st = st;
  this.active = true;
  if (!st.chapters.length) {
    this.active = false;
    root.innerHTML = emptyView("没有可播放的剧集", "alert", '<button class="btn" id="pb">返回</button>');
    root.querySelector("#pb").onclick = function () { Router.back(); };
    return;
  }
  st.chapter = st.chapters[st.index];

  var desktop = isDesktop();
  root.innerHTML =
    '<div class="player-page ' + (desktop ? "desktop" : "portrait") + '" id="ppage">' +
    '<div class="player-stage" id="stage">' +
    '<div class="video-wrap" id="wrap">' +
    '<video id="pv" playsinline webkit-playsinline preload="auto" crossorigin="anonymous"></video>' +
    '<canvas id="native-canvas"></canvas><canvas id="gl-canvas"></canvas><canvas id="soft-canvas"></canvas><canvas id="danmaku-canvas"></canvas></div>' +
    '<div class="gesture-layer" id="gesture"></div>' +
    '<div class="p-top">' +
    '<button class="icon-btn" id="p-back">' + icon("back") + "</button>" +
    '<div class="p-title" id="p-title"></div><span id="media-kind" class="media-kind">检测中</span>' +
    '<button class="icon-btn" id="p-timer">' + icon("timer") + '</button><span class="timer-badge" id="timer-badge"></span>' +
    '<button class="icon-btn cast-trigger" id="p-cast" aria-label="DLNA 投屏">'+icon("monitor")+'</button><button class="icon-btn" id="p-fav" aria-label="收藏">' + icon("heartO") + '</button><button class="icon-btn" id="p-cache" aria-label="缓存">' + icon("grid") + '</button><button class="icon-btn" id="p-watch" aria-label="一起看" title="一起看">' + icon("people") + '</button><button class="icon-btn" id="p-more">' + icon("more") + "</button></div>" +
    '<div class="p-bottom">' +
    '<div class="p-progress"><span class="p-time" id="t-cur">00:00</span>' +
    '<div class="p-bar" id="bar"><div class="track"><div class="buffered" id="buf"></div><div class="played" id="played"></div></div>' +
    '<div class="handle" id="handle"></div></div>' +
    '<span class="p-time" id="t-dur">00:00</span></div>' +
    '<div class="p-controls">' +
    '<button class="icon-btn" id="c-play">' + icon("play") + "</button>" +
    '<button class="icon-btn" id="c-next">' + icon("next") + "</button>" +
    '<span class="sp"></span>' +
    '<button class="p-text-btn" id="c-speed">倍速</button>' +
    '<button class="p-text-btn" id="c-dm">弹幕</button>' +
    '<button class="icon-btn" id="c-ep">' + icon("list") + "</button>" +
    '<button class="icon-btn" id="c-fs">' + icon("fullscreen") + "</button>" +
    "</div></div>" +
    '<button class="p-center-play" id="center-play">' + icon("play") + "</button>" +
    '<button class="lock-btn" id="lock">' + icon("unlock") + "</button>" +
    '<div class="pill" id="pill-seek"></div>' +
    '<div class="pill left" id="pill-bright"></div>' +
    '<div class="pill right" id="pill-vol"></div>' +
    '<div class="pill speed-pill" id="pill-speed"></div>' +
    '<div class="pill gesture-hud zoom-hud" id="pill-zoom"></div>' +
    '<button class="skip-btn" id="skip"></button>' +
    '<div class="p-loading" id="p-loading"><div class="spinner"></div><span id="buffer-caption">正在加载视频…</span><div class="ld-shimmer"><i></i></div><span id="buffer-speed" class="buffer-speed"></span></div>' +
    '<div class="p-error" id="p-error"><div id="err-msg"></div><div style="display:flex;gap:8px">' +
    '<button class="btn btn-sm btn-primary" id="err-retry">重试</button>' +
    '<button class="btn btn-sm btn-primary" id="err-pan" style="display:none">扫码登录网盘</button>' +
    '<button class="btn btn-sm" id="err-line" style="display:none">切换线路</button>' +
    '<button class="btn btn-sm" id="err-copy">复制链接</button><button class="btn btn-sm" id="err-back">返回</button></div></div>' +
    "</div>" +
    '<div class="player-info" id="pinfo">' +
    '<div class="pi-head"><div class="pi-kicker"><i></i> 正在观看 <span>NOW PLAYING</span></div><div class="pi-media"><div id="pi-cover"></div><div class="pi-media-text"><div class="pi-title" id="pi-title" role="button" tabindex="0"></div><div class="pi-sub" id="pi-sub"></div></div></div><div class="player-title-actions" id="title-actions"></div></div>' +
    '<div class="ep-panel-embed" id="ep-embed"></div>' +
    "</div></div>";

  var $ = function (id) { return root.querySelector("#" + id); };
  var video = $("pv"), stage = $("stage"), wrap = $("wrap"), gesture = $("gesture");
  var ppage = $("ppage");
  var ambient=el('<canvas class="safe-fit-ambient" width="64" height="36" aria-hidden="true"></canvas>');wrap.prepend(ambient);
  var ambientTick=setInterval(function(){var on=st.aspect==="safeFit"&&!native;ambient.hidden=!on;if(!on||st.transitioning||video.paused||!video.videoWidth||video.readyState<2)return;try{var a=ambient.getContext("2d"),r=Math.max(64/video.videoWidth,36/video.videoHeight),w=video.videoWidth*r,h=video.videoHeight*r;a.drawImage(video,(64-w)/2,(36-h)/2,w,h);}catch(_){}},250);
  var clock=el('<span class="player-clock" hidden></span>');$("c-next").after(clock);
  var fixedProgress=el('<div class="fixed-player-progress" hidden><i></i></div>');stage.appendChild(fixedProgress);
  var resetZoom=el('<button class="p-text-btn reset-screen" aria-label="还原屏幕" hidden>'+icon("refresh")+'<span>还原屏幕</span></button>');$("c-fs").before(resetZoom);
  function refreshExtras(){clock.hidden=!(st.fs&&Settings.get("fullscreenClock",false));if(!clock.hidden){var time=new Date().toLocaleTimeString("zh-CN",{hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"});if(clock.textContent!==time)clock.textContent=time;}fixedProgress.hidden=!Settings.get("fixedProgress",false);resetZoom.hidden=st.zoom===1&&st.zoomX===0&&st.zoomY===0;}
  var clockTick=setInterval(refreshExtras,1000);refreshExtras();
  function resetScreen(){st.zoom=1;st.zoomX=st.zoomY=0;resizeCanvases();refreshExtras();}
  resetZoom.onclick=resetScreen;
  function orientFullscreen(){if(!st.fs)return;var auto=Settings.get("autoVideoOrientation",false),valid=video.videoWidth>0&&video.videoHeight>0&&!st.transitioning;var mode=auto?(valid?(video.videoHeight>video.videoWidth?"portrait":"landscape"):(st.orientation||(!desktop&&innerHeight>innerWidth?"portrait":"landscape"))):"landscape";var portrait=mode==="portrait";if(st.orientation!==mode){st.orientation=mode;if(!desktop)call("device.orientation",{mode:mode}).catch(function(){});}ppage.classList.toggle("fs-vertical",portrait);}

  if(desktop){var control=stage.querySelector(".p-controls"),anchor=$("c-fs");["p-timer","timer-badge","p-cast","p-fav","p-cache","p-watch","p-more"].forEach(function(id){control.insertBefore($(id),anchor);});var volumeBtn=el('<button class="icon-btn" id="c-volume" aria-label="音量（滚轮或点击调节）">'+icon("volume")+'</button>');control.insertBefore(volumeBtn,anchor);[["c-ep","选集"],["p-cache","缓存"],["p-more","设置"],["p-cast","投屏"]].forEach(function(pair){var b=$(pair[0]);b.classList.add("desktop-text-control");b.setAttribute("aria-label",pair[1]);var label=document.createElement("span");label.className="desktop-control-label";label.textContent=pair[1];b.appendChild(label);});}

  function openCast(){Cast.open({source:st.source,drama:st.drama,chapters:st.chapters,index:st.index,media:st.variants[st.lineIndex]||st.media,cached:!!params.cached,pauseLocal:function(){if(!st.destroyed)video.pause();}});}
  $("p-cast").onclick=openCast;$("p-watch").onclick=function(){if(window.WatchTogether)WatchTogether.open();};
  var titleActions=$("title-actions");[["p-fav","收藏"],["p-cast","投屏"],["p-cache","缓存"],["p-watch","一起看"]].forEach(function(a){var b=el('<button class="title-action" data-control="'+a[0]+'">'+($(a[0]).querySelector("svg")?.outerHTML||"")+'<span>'+a[1]+'</span></button>');b.hidden=(a[0]==="p-cache"&&!!params.cached)||((a[0]==="p-cache"||a[0]==="p-cast")&&!!params.watchMedia);b.onclick=function(){window.PlayerMenuAnchor=b;$(a[0]).click();};titleActions.appendChild(b);});
  // Keep the HTML controls and timing engine shared; native playback only replaces the decoded media surface.
  var native = false, nativeState = {}, nativeGeneration = 0, nativeLayoutTimer = 0, audioGraph = null;
  var winNat = null, winNatSeq = 0, nativeCanvas = $("native-canvas");
  var htmlPlay = video.play.bind(video), htmlPause = video.pause.bind(video), htmlLoad = video.load.bind(video);
  function nativeCommand(action, args) {
    if (winNat) return winNativeCommand(action, args || {});
    return call("device.nativePlayback", Object.assign({action:action}, args||{}));
  }
  function sendNative(action,args) { return nativeCommand(action,args).catch(function(e){if(!st.destroyed) toast(e.message);}); }
  function nativeRect() { var b=stage.getBoundingClientRect(),w=video.offsetWidth,h=video.offsetHeight;return {x:b.left+(b.width-w)/2,y:b.top+(b.height-h)/2,w:w,h:h,viewport:window.innerWidth,clipX:b.left,clipY:b.top,clipW:b.width,clipH:b.height,zoom:st.zoom,zoomX:st.zoomX,zoomY:st.zoomY}; }

  /* ---------- Windows native cores (libVLC / mpv / VLC) painted inside HTML <canvas> ----------
   * No native video HWND is created: frames arrive over loopback HTTP into WebGL (or 2D fallback)
   * on #native-canvas (z-index 1). Danmaku (#danmaku-canvas, z-index 3), gesture layer, controls,
   * sheets and dialogs all live in the same DOM stacking context and always stay above video. */

  function winNativeCommand(action, args) {
    var sess = winNat;
    if (!sess || sess.closed) return Promise.resolve({ok:false});
    if (action === "layout") return Promise.resolve({ok:true});
    if (action === "preview" && !sess.id) return Promise.resolve({});
    if (action === "aspect") { sess.aspect = args.value || st.aspect; resizeCanvases(); }
    if (action === "seek") { sess.seekGuardUntil = Date.now() + 1400; sess.seekGuardPos = Number(args.value) || 0; setLoading(true); }
    if (action === "play" || action === "pause") { sess.pauseGuardUntil = Date.now() + 500; sess.pauseGuardVal = action === "pause"; sess.pausedOpt = action === "pause"; }
    function send() {
      if (sess.closed || !sess.id) return {ok:false};
      var payload = {session: sess.id, action: action};
      Object.keys(args || {}).forEach(function(k){ if (k !== "generation") payload[k] = args[k]; });
      return call("winPlayer.command", payload);
    }
    if (!sess.id) return (sess.openPromise || Promise.resolve()).then(function(){ return sess.closed ? {ok:false} : send(); }).catch(function(){ return {ok:false}; });
    return send();
  }

  function closeWinNative() {
    winNatSeq++;
    var s = winNat; winNat = null;
    if (!s) return;
    loggerWinNative("closeWinNative kernel=" + s.kernel + " frames=" + (s.framesDrawn || 0));
    s.closed = true;
    clearTimeout(s.pollTimer); s.pollTimer = 0;
    try { if (s.abort) s.abort.abort(); } catch (_) {}
    if (s.gl && s.glHandles) {
      try {
        var g = s.gl, h = s.glHandles;
        g.useProgram(null);
        if (h.tex) g.deleteTexture(h.tex);
        if (h.posBuf) g.deleteBuffer(h.posBuf);
        if (h.prog) g.deleteProgram(h.prog);
      } catch (_) {}
    }
    s.gl = null; s.glHandles = null; s.ctx2d = null; s.imgData = null;
    if (nativeCanvas) {
      nativeCanvas.style.display = "none";
      nativeCanvas.style.filter = "none";
      try { nativeCanvas.width = 2; nativeCanvas.height = 2; } catch (_) {}
    }
    if (video) video.style.opacity = "";
    if (s.id) call("winPlayer.close", {session: s.id}).catch(function(){});
    else s.closeAfterOpen = true;
  }

  function closeNative() {
    closeWinNative();
    if (!native) return;
    native=false; nativeGeneration++; nativeState={};
    document.body.classList.remove("native-video"); document.documentElement.classList.remove("native-video");
    if (!desktop) sendNative("close");
  }

  function initWinNativeRenderer(sess) {
    var w = Math.max(16, Number(sess.width) || 640), h = Math.max(16, Number(sess.height) || 360);
    nativeCanvas.width = w; nativeCanvas.height = h;
    var gl = null;
    try { gl = nativeCanvas.getContext("webgl", {alpha:false, antialias:false, depth:false, stencil:false, preserveDrawingBuffer:false, premultipliedAlpha:false}); } catch (_) {}
    if (gl) {
      var vsSrc = "attribute vec2 aPos;varying vec2 vUv;void main(){vUv=vec2(aPos.x*0.5+0.5,0.5-aPos.y*0.5);gl_Position=vec4(aPos,0.0,1.0);}";
      var fsSrc = "precision mediump float;uniform sampler2D uTex;uniform vec2 uTexel;uniform float uSwap,uSharp,uWarm;varying vec2 vUv;" +
        "vec3 rgbAt(vec2 uv){vec4 c=texture2D(uTex,uv);return uSwap>0.5?c.bgr:c.rgb;}" +
        "void main(){vec3 col=rgbAt(vUv);if(uSharp>0.001){vec3 nb=rgbAt(vUv+vec2(-uTexel.x,0.0))+rgbAt(vUv+vec2(uTexel.x,0.0))+rgbAt(vUv+vec2(0.0,-uTexel.y))+rgbAt(vUv+vec2(0.0,uTexel.y));col=clamp(col+(col-nb*0.25)*uSharp,0.0,1.0);}col.r+=uWarm*0.06;col.b-=uWarm*0.06;gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);}";
      function sh(type, src){ var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)){ var log=gl.getShaderInfoLog(s); gl.deleteShader(s); throw Error(log || "shader compile failed"); } return s; }
      try {
        var vs = sh(gl.VERTEX_SHADER, vsSrc), fs = sh(gl.FRAGMENT_SHADER, fsSrc);
        var prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
        gl.deleteShader(vs); gl.deleteShader(fs);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog) || "shader link failed");
        var posBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
        var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.useProgram(prog);
        var aPos = gl.getAttribLocation(prog, "aPos"); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
        sess.gl = gl;
        sess.glHandles = {prog:prog, tex:tex, posBuf:posBuf, uTex:gl.getUniformLocation(prog,"uTex"), uTexel:gl.getUniformLocation(prog,"uTexel"), uSwap:gl.getUniformLocation(prog,"uSwap"), uSharp:gl.getUniformLocation(prog,"uSharp"), uWarm:gl.getUniformLocation(prog,"uWarm")};
        return true;
      } catch (e) { loggerWinNative(e); return false; }
    }
    // 2D canvas fallback (only if WebGL context was not created on this canvas).
    try {
      var ctx = nativeCanvas.getContext("2d");
      if (!ctx) return false;
      sess.ctx2d = ctx; sess.imgData = ctx.createImageData(w, h);
      return true;
    } catch (_) { return false; }
  }
  function loggerWinNative(e){ try{ console.warn("[winNative]", e && (e.stack || e.message) || e); }catch(_){} }

  function drawWinNativeFrame(sess, pixels, w, h) {
    sess.framesDrawn = (sess.framesDrawn || 0) + 1; sess.gotFirstFrame = true; sess.lastDrawAt = Date.now();
    if (winNat === sess && native) { nativeState.width = w; nativeState.height = h; }
    if (sess.closed) return;
    var dimsChanged = nativeCanvas.width !== w || nativeCanvas.height !== h;
    if (dimsChanged) { nativeCanvas.width = w; nativeCanvas.height = h; if(sess.ctx2d) sess.imgData = sess.ctx2d.createImageData(w, h); resizeCanvases(); }
    if (sess.gl && sess.glHandles) {
      var gl = sess.gl, hd = sess.glHandles, needW = w, needH = h;
      try {
        gl.viewport(0, 0, needW, needH);
        gl.useProgram(hd.prog);
        gl.bindTexture(gl.TEXTURE_2D, hd.tex);
        if (sess.texW !== needW || sess.texH !== needH) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, needW, needH, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          sess.texW = needW; sess.texH = needH;
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, needW, needH, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        }
        gl.uniform1i(hd.uTex, 0);
        gl.uniform2f(hd.uTexel, 1 / needW, 1 / needH);
        gl.uniform1f(hd.uSwap, sess.pixelFormat === "bgra" ? 1 : 0);
        gl.uniform1f(hd.uSharp, (Number(Settings.get("sharpen", 0)) || 0) / 100 * 1.6);
        gl.uniform1f(hd.uWarm, (Number(Settings.get("colorTemp", 0)) || 0) / 100);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      } catch (e) { loggerWinNative(e); }
      return;
    }
    if (sess.ctx2d && sess.imgData) {
      var out = sess.imgData.data, bgr = sess.pixelFormat === "bgra", n = w * h;
      if (out.length < n * 4) return;
      var p = 0, o = 0;
      for (var i = 0; i < n; i++) {
        var c0 = pixels[o], c1 = pixels[o + 1], c2 = pixels[o + 2];
        if (bgr) { out[p] = c2; out[p + 1] = c1; out[p + 2] = c0; } else { out[p] = c0; out[p + 1] = c1; out[p + 2] = c2; }
        out[p + 3] = 255; p += 4; o += 4;
      }
      sess.ctx2d.putImageData(sess.imgData, 0, 0);
    }
  }

  function pumpWinNativeStream(sess, streamUrl) {
    if (sess.closed || !streamUrl) return;
    var ctrl = new AbortController(); sess.abort = ctrl;
    fetch(streamUrl, {signal: ctrl.signal, cache: "no-store"}).then(function(resp){
      if (!resp.ok || !resp.body) throw Error("原生帧流连接失败 (" + resp.status + ")");
      var reader = resp.body.getReader();
      var buf = new Uint8Array(1024 * 1024), off = 0, have = 0;
      function compact(needed){
        var rem = have - off;
        var cap = Math.max(rem + needed + 65536, Math.ceil(buf.length * 1.5));
        var next = new Uint8Array(cap); next.set(buf.subarray(off, have), 0);
        buf = next; off = 0; have = rem;
      }
      function ensure(n){
        if (have - off >= n) return Promise.resolve(true);
        if (buf.length - have < n) compact(n);
        return reader.read().then(function(r){
          if (r.done) return false;
          if (buf.length - have < r.value.length) compact(r.value.length);
          buf.set(r.value, have); have += r.value.length;
          return ensure(n);
        });
      }
      function loop(){
        if (sess.closed || st.destroyed) return Promise.resolve();
        return ensure(16).then(function(ok){
          if (!ok || sess.closed || st.destroyed) return;
          var dv = new DataView(buf.buffer, buf.byteOffset + off, 16);
          var type = dv.getInt32(0, true), w = dv.getInt32(4, true), h = dv.getInt32(8, true), len = dv.getInt32(12, true);
          if (type !== 1 && type !== 2 && type !== 3) throw Error("原生帧流协议数据异常");
          if (len < 0 || len > 64 * 1024 * 1024) throw Error("原生帧数据长度异常");
          return ensure(16 + len).then(function(ok2){
            if (!ok2 || sess.closed || st.destroyed) return;
            if (type === 3) throw Error("原生帧流已结束");
            if (type === 1 && len > 0 && w > 0 && h > 0) drawWinNativeFrame(sess, buf.subarray(off + 16, off + 16 + len), w, h);
            off += 16 + len;
            if (off >= buf.length) { buf = new Uint8Array(1024 * 1024); off = 0; have = 0; }
            else if (off > 4 * 1024 * 1024 && off * 2 > buf.length) compact(65536);
            return loop();
          });
        });
      }
      return loop();
    }).catch(function(e){
      if (sess.closed || st.destroyed || (e && e.name === "AbortError")) return;
      sess.streamError = (e && e.message) || "原生帧流中断";
      loggerWinNative(sess.streamError);
    });
  }

  function applyWinPictureFilter() {
    if (!nativeCanvas) return;
    var temp = Number(Settings.get("colorTemp", 0)) || 0;
    var b = Number(Settings.get("pictureBrightness", 100)), c = Number(Settings.get("pictureContrast", 100)), s = Number(Settings.get("pictureSaturation", 100));
    var f = b === 100 && c === 100 && s === 100 && !temp ? "none" : "brightness(" + b + "%) contrast(" + c + "%) saturate(" + s + "%)";
    if (temp) f += " sepia(" + (Math.abs(temp) / 200) + ") hue-rotate(" + (temp < 0 ? 165 : 0) + "deg)";
    nativeCanvas.style.filter = f;
  }

  function winNativeName(k){ var ex=Settings.get("windowsExternalKernelMap",{})||{}; if(ex[k]&&ex[k].name)return ex[k].name; return k === "mpv" ? "mpv" : k === "vlc" ? "VLC" : k.indexOf("ext_")===0 ? "外部内核" : "libVLC"; }

  function handleWinNativeFailure(sess, message, url, startPos, attachId, media, remaining) {
    if (sess.failureHandled || sess.closed || st.destroyed || attachId !== st.attachId) return;
    loggerWinNative("失败回退检查 kernel=" + sess.kernel + " msg=" + String(message) + " pos=" + nativeState.position + " framesPushed=" + sess.framesDrawn);
    sess.failureHandled = true;
    var pos = Number(nativeState.position) || startPos || 0;
    closeWinNative();
    if (remaining && remaining.length) {
      var next = remaining[0];
      toast(winNativeName(sess.kernel) + " 播放异常，正在尝试 " + winNativeName(next) + " 内核…");
      startWinNativeAttempt(media, url, pos, attachId, next, remaining.slice(1));
      return;
    }
    toast("原生内核暂无法播放，已回退 WebView 兼容模式（" + String(message || "解码失败").slice(0, 48) + "）");
    st._resume = pos > 0 ? {position: pos} : null; st.resumeApplied = false;
    attach(st.variants[st.lineIndex] || media, true, "webDefault");
  }

  function pollWinNativeStatus(sess, url, startPos, attachId, media, remaining) {
    function tick(){
      if (sess.closed || winNat !== sess || st.destroyed || attachId !== st.attachId) return;
      call("winPlayer.status", {session: sess.id}).then(function(s){
        if (sess.closed || winNat !== sess || st.destroyed || attachId !== st.attachId) return;
        s = s || {};
        if (s.error || Number(s.state) === 1) { handleWinNativeFailure(sess, s.error || "内核解码错误", url, startPos, attachId, media, remaining); return; }
        if (!s.frames && !st.mediaReady && Date.now() - sess.openedAt > 16000 && st.mediaKind !== "live") { handleWinNativeFailure(sess, "内核解帧超时", url, startPos, attachId, media, remaining); return; }
        if (sess.streamError && !s.frames) { handleWinNativeFailure(sess, sess.streamError, url, startPos, attachId, media, remaining); return; }
        var pos = Number(s.position) || 0, dur = Number(s.duration) || 0;
        if (sess.seekGuardUntil && Date.now() < sess.seekGuardUntil) { if (Math.abs(pos - sess.seekGuardPos) < 1.2) { sess.seekGuardUntil = 0; } else pos = sess.seekGuardPos; }
        var isPaused = !!s.paused;
        if (sess.pauseGuardUntil && Date.now() < sess.pauseGuardUntil) isPaused = sess.pauseGuardVal; else sess.pauseGuardUntil = 0;
        var stateCode = Number(s.state) || 3;
        var fNow = Number(s.frames) || 0;
        var posAdv = sess._lastPollPos != null && pos > sess._lastPollPos + 0.04;
        var moving = posAdv;
        if (!isPaused && stateCode !== 4 && !moving) sess._stillTicks = (sess._stillTicks || 0) + 1;
        else sess._stillTicks = 0;
        sess._lastPollFrames = fNow; sess._lastPollPos = pos;
        var gotFirst = !!(sess.gotFirstFrame || (sess.framesDrawn > 0) || fNow > 0);
        if (gotFirst) sess.gotFirstFrame = true;
        var inSeek = !!(sess.seekGuardUntil && Date.now() < sess.seekGuardUntil);
        var startupBuf = !gotFirst && (Date.now() - sess.openedAt < 28000);
        var nativeBuf = !!s.buffering || inSeek || startupBuf || (gotFirst && sess._stillTicks >= 3 && !isPaused);
        if (gotFirst || !startupBuf) st.transitioning = false;
        var effState = nativeBuf ? 2 : stateCode;
        nativeEvent({
          generation: sess.gen,
          state: effState,
          playing: !nativeBuf && !isPaused && (stateCode === 3 || !!s.playing) && stateCode !== 4,
          paused: isPaused || stateCode === 4,
          position: pos, duration: dur,
          width: Number(s.width) || nativeState.width || 0,
          height: Number(s.height) || nativeState.height || 0,
          buffered: Number(s.buffered) || 0,
          rate: Number(s.rate) || st.speed || 1,
          live: !!s.live, timelineKnown: true, recovering: nativeBuf
        });
        if (nativeBuf) setLoading(true);
        else if (gotFirst) setLoading(false);
        sess.pollTimer = setTimeout(tick, 200);
      }).catch(function(e){
        if (sess.closed || winNat !== sess || st.destroyed || attachId !== st.attachId) return;
        var msg = (e && e.message) || "";
        if (/会话|关闭/.test(msg) && Date.now() - sess.openedAt > 3000) { handleWinNativeFailure(sess, msg || "原生会话已断开", url, startPos, attachId, media, remaining); return; }
        sess.pollTimer = setTimeout(tick, 500);
      });
    }
    sess.pollTimer = setTimeout(tick, 120);
  }

  function startWinNativeAttempt(media, url, startPos, attachId, kernel, remaining) {
    if (st.destroyed || attachId !== st.attachId) return Promise.resolve(false);
    closeWinNative();
    st._kernelGateMsg = ""; st.transitioning = true; setLoading(true);
    var gen = ++nativeGeneration;
    var sess = {
      id: 0, kernel: kernel, gen: gen, pixelFormat: kernel === "mpv" ? "rgba" : "bgra",
      closed: false, openedAt: Date.now(), aspect: st.aspect, framesDrawn: 0
    };
    sess.openPromise = call("winPlayer.open", {
      kernel: kernel, url: url, positionSec: startPos || 0,
      volume: st.volume, speed: st.mediaKind === "live" ? 1 : st.speed,
      aspect: st.aspect, decoder: preferredDecoderMode(), live: st.mediaKind === "live"
    });
    winNat = sess;
    native = true;
    nativeState = {position: startPos || 0, duration: 0, paused: false, rate: st.speed || 1, state: 2, playing: false};
    applyWinPictureFilter();
    return sess.openPromise.then(function(r){
      if (!r || !r.session) throw Error("原生内核未返回会话");
      if (sess.closed || winNat !== sess || st.destroyed || attachId !== st.attachId) {
        call("winPlayer.close", {session: r.session}).catch(function(){});
        return false;
      }
      sess.id = r.session; sess.pixelFormat = r.pixelFormat || sess.pixelFormat; sess.openedAt = Date.now();
      if (sess.closeAfterOpen) { closeWinNative(); return false; }
      sess.width = Number(r.width) || 0; sess.height = Number(r.height) || 0;
      if (!initWinNativeRenderer(sess)) throw Error("播放器画布渲染器初始化失败");
      st.url = url; st.transitioning = true; setLoading(true);
      hideWinKernelOverlay();
      applyWinPictureFilter();
      nativeCanvas.style.display = "block"; video.style.opacity = "0";
      resizeCanvases();
      pumpWinNativeStream(sess, r.streamUrl);
      pollWinNativeStatus(sess, url, startPos, attachId, media, remaining);
      return true;
    }).catch(function(e){
      loggerWinNative("open 失败 kernel=" + kernel + " err=" + ((e && (e.stack || e.message)) || e));
      if (st.destroyed || attachId !== st.attachId) return false;
      if (winNat === sess) closeWinNative();
      sess.closed = true;
      var errMsg = (e && e.message) || "内核启动失败";
      if (remaining && remaining.length) {
        var next = remaining[0];
        toast(winNativeName(kernel) + " 启动失败（" + errMsg.slice(0, 32) + "），改用 " + winNativeName(next) + "…");
        return startWinNativeAttempt(media, url, Number(nativeState.position) || startPos || 0, attachId, next, remaining.slice(1));
      }
      toast("原生内核启动失败，已使用 WebView 兼容播放：" + errMsg.slice(0, 48));
      var failPos = Number(nativeState.position) || startPos || 0;
      native = false;
      st._resume = failPos > 0 ? {position: failPos} : null; st.resumeApplied = false;
      attach(st.variants[st.lineIndex] || media, true, "webDefault");
      return false;
    });
  }

  function hideWinKernelOverlay(){
    if(st._winKOverlayUnsub){try{st._winKOverlayUnsub();}catch(_){}st._winKOverlayUnsub=null;}
    if(st._winKOverlayCtrl){try{st._winKOverlayCtrl.destroy();}catch(_){}st._winKOverlayCtrl=null;}
    var old=wrap.querySelector(".win-kernel-dl-overlay");if(old)old.remove();
  }
  st._hideWinKernelOverlay = hideWinKernelOverlay;
  function ensureWinKernelOverlay(media){ hideWinKernelOverlay(); }
  st._showWinKernelOverlay=function(){};

  function tryWinNativeChain(media, url, startPos, attachId) {
    var chosen = WindowsKernel.selection();
    if (chosen === "web") return Promise.resolve(false);
    var downloadedMap = {};
    return call("winPlayer.engines").then(function(res){
      if (window.KernelCenter) KernelCenter.ingestEngines(res);
      var poolIds = [chosen].concat(WindowsKernel.allIds().filter(function(k){ return k !== chosen; }));
      var list = (res && res.kernels) || [];
      list.forEach(function(k){ downloadedMap[k.id] = (k.downloaded !== false && k.available !== false); });
      var order = poolIds.filter(function(k){ return !!downloadedMap[k]; });
      return order;
    }).catch(function(){
      var poolIds = [chosen].concat(WindowsKernel.allIds().filter(function(k){ return k !== chosen; }));
      var poolIds = [chosen].concat(WindowsKernel.allIds().filter(function(k){ return k !== chosen; }));
      return poolIds.filter(function(k){ return !!downloadedMap[k]; });
    }).then(function(order){
      if (st.destroyed || attachId !== st.attachId) return false;
      if (!order.length) {
        hideWinKernelOverlay();
        st._kernelGateMsg = "正在准备播放内核…"; setLoading(true);
        if (window.KernelCenter) {
          KernelCenter.startMissingAll().catch(function(){});
          KernelCenter.openKernelDialog({
            mode: "gate", allowWebFallback: true,
            onUseWeb: function(){
              st._kernelGateMsg = ""; setLoading(false);
              if (!st.destroyed && Player.active) attach(st.variants[st.lineIndex] || media, true, "webDefault");
            },
            onReady: function(kid){
              st._kernelGateMsg = ""; Settings.set("windowsKernel", kid); Settings.data.windowsKernel = kid;
              if (!st.destroyed && Player.active) attach(st.variants[st.lineIndex] || media, true);
            }
          });
        }
        // Truthy sentinel prevents caller from falling through to WebView <video>
        return "kernel_download_pending";
      }
      hideWinKernelOverlay();
      return startWinNativeAttempt(media, url, startPos, attachId, order[0], order.slice(1));
    });
  }
  var mpvTimer = 0, mpvActive = false, mpvOverlayEl = null;
  function mpvHtmlPopupOpen() {
    try {
      var nodes = document.querySelectorAll("#overlay-root > *, .player-settings-v7, .player-settings-v8, .sheet-mask, .ymv3-mask, .pa2-mask, .dialog-mask, .modal-mask, .modal-backdrop, .dialog-backdrop, .remote-mask, .layout-editor-bar, .app-menu, .context-menu, .dropdown-menu, .select-menu, [role='dialog'], [role='menu'], #p-loading.show");
      for (var i = 0; i < nodes.length; i++) {
        var m = nodes[i];
        if (!m || !m.getBoundingClientRect || m.id === "ep-embed" || m.id === "page" || (m.classList && m.classList.contains("player-page")) || (m.contains && m.contains(stage)) || (m.closest && m.closest("#ep-embed"))) continue;
        var cs = window.getComputedStyle(m);
        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity || "1") < 0.05) continue;
        var anc = m.parentElement, hiddenAnc = false;
        for (var k = 0; k < 8 && anc && anc !== document.body; k++) {
          var acs = window.getComputedStyle(anc);
          if (acs.display === "none" || acs.visibility === "hidden" || Number(acs.opacity || "1") < 0.02) { hiddenAnc = true; break; }
          anc = anc.parentElement;
        }
        if (hiddenAnc) continue;
        var mr = m.getBoundingClientRect();
        if (mr.width > 20 && mr.height > 20 && mr.bottom > 4 && mr.top < window.innerHeight - 4 && mr.right > 4 && mr.left < window.innerWidth - 4) return true;
      }
    } catch (_) {}
    return false;
  }
  function syncMpvRectNow() {
    if (!mpvActive || st.destroyed) return;
    try {
      var targetEl = (video && video.getBoundingClientRect) ? video : stage;
      var r = targetEl.getBoundingClientRect();
      var isFs = st.fs || !!document.fullscreenElement;
      var topPad = isFs ? (st.uiVisible === false ? 0 : 42) : 0;
      var bottomPad = 0;
      try {
        var barEl = document.querySelector(".p-bottom") || document.getElementById("bar");
        if (barEl) {
          var bcs = window.getComputedStyle(barEl);
          var br = barEl.getBoundingClientRect();
          if (bcs.display !== "none" && bcs.visibility !== "hidden" && Number(bcs.opacity || "1") > 0.1 && br.height > 10 && br.top < (r.top + r.height)) {
            bottomPad = Math.max(0, (r.top + r.height) - Math.max(r.top, br.top));
          }
        }
      } catch (_) {}
      if (!bottomPad && (isFs ? st.uiVisible !== false : true)) bottomPad = isFs ? 54 : 0;
      var x = Math.max(0, r.left);
      var y = Math.max(0, r.top) + topPad;
      var w = Math.min(r.width, window.innerWidth - x);
      var h = Math.min(Math.max(0, r.height - topPad - bottomPad), window.innerHeight - y);
      var popupOpen = mpvHtmlPopupOpen();
      var visible = !popupOpen && !document.hidden && w >= 40 && h >= 40 && r.bottom > 0 && r.top < window.innerHeight;
      var payload = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), vw: window.innerWidth, vh: window.innerHeight, visible: visible };
      var key = visible ? (payload.x + "," + payload.y + "," + payload.w + "," + payload.h) : (popupOpen ? "ov" : "hidden");
      if (st._mpvLastRectKey !== key) {
        st._mpvLastRectKey = key;
        if (!visible && popupOpen) {
          var cov = (st.drama && (st.drama.cover || st.drama.pic)) || "";
          if (cov && stage) { stage.style.backgroundImage = "linear-gradient(rgba(12,14,20,0.78),rgba(12,14,20,0.88)), url(\"" + String(cov).replace(/"/g, "%22") + "\")"; stage.style.backgroundSize = "cover"; stage.style.backgroundPosition = "center"; }
        } else if (stage) {
          stage.style.backgroundImage = ""; stage.style.backgroundSize = ""; stage.style.backgroundPosition = "";
        }
        call("winMpv.syncRect", payload).catch(function () {});
      }
    } catch (_) {}
  }
  function isWinDesktop() { return App.platform === "windows" || (!App.platform || App.platform === "desktop") && /Windows/i.test(navigator.userAgent || ""); }
  function stopMpvPlayback(notifyClose) {
    clearInterval(mpvTimer); mpvTimer = 0;
    var was = mpvActive; mpvActive = false; st.mpvActive = false; window.__ymMpvDanmakuSmooth = false; try { if (st._mpvRestoreVideo) { st._mpvRestoreVideo(); st._mpvRestoreVideo = null; } } catch(_){} try { var bb0 = document.querySelector(".p-bottom, .player-bottom, .controls-bottom"); if (bb0) { bb0.style.background = ""; bb0.style.backdropFilter = ""; } } catch(_){}
    if (mpvOverlayEl) { try { mpvOverlayEl.remove(); } catch (_) {} mpvOverlayEl = null; }
    if (st._mpvCleanExtra) { try { st._mpvCleanExtra(); } catch (_) {} st._mpvCleanExtra = null; }
    if (was || notifyClose) { try { call("winMpv.close", {}); } catch (_) {} }
  }
  function shouldAutoMpv(media, overrideEngine) {
    // Legacy external/HWND mpv window is never auto-attached: it occludes HTML danmaku and dialogs.
    return isWinDesktop() && overrideEngine === "mpv" && !!(media && !media.offline);
  }
  function playWithMpv(media, startPos) {
    stopMpvPlayback(false);
    clearTimeout(st.loadTimeout);
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch (_) {}
    var playUrl = String(media.url || "").trim();
    if (App.proxyBase) playUrl = playUrl.replace(/^http:\/\/(127\.0\.0\.1|localhost):9978/i, App.proxyBase);
    var resumePos = startPos > 0 ? startPos : (st._resume && st._resume.position ? st._resume.position : 0);
    setLoading(true);
    return call("winMpv.open", {
      url: playUrl,
      headers: media.headers || {},
      userAgent: media.userAgent || "",
      referer: media.referer || "",
      title: (st.drama && (st.drama.title || st.drama.name) || "优幕") + " - " + (st.chapter && st.chapter.name || ("第" + (st.index + 1) + "集")),
      positionSec: resumePos,
      episodeIndex: st.index,
      embedded: true
    }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || "MPV 内核启动失败");
      mpvActive = true; st.mpvActive = true; window.__ymMpvDanmakuSmooth = true; st.transitioning = false; st.mediaReady = true;
      clearTimeout(st.loadTimeout);
      setLoading(false);
      $("p-error").classList.remove("show");
      // Make the original HTML player controls drive embedded MPV seamlessly
      st._mpvT = st._mpvT || 0; st._mpvD = 0; st._mpvPaused = false; st._mpvLastRectKey = "";
      try {
        var protoV = Object.getPrototypeOf(video);
        var mpvProps = {
          currentTime: { get: function(){ return st._mpvT || 0; }, set: function(v){ st._mpvT = Number(v)||0; try{video.dispatchEvent(new Event("seeking"));}catch(_){} call("winMpv.command",{cmd:"seek",value:st._mpvT}).then(function(){try{video.dispatchEvent(new Event("seeked"));video.dispatchEvent(new Event("timeupdate"));}catch(_){}}).catch(function(){}); } },
          duration: { get: function(){ return st._mpvD || 0; } },
          paused: { get: function(){ return st._mpvPaused !== false; } },
          playbackRate: { get: function(){ return st.speed || 1; }, set: function(v){ st.speed = Number(v)||1; call("winMpv.command",{cmd:"speed",value:st.speed}).catch(function(){}); } }
        };
        Object.keys(mpvProps).forEach(function(k){ try { Object.defineProperty(video, k, { configurable:true, get:mpvProps[k].get, set:mpvProps[k].set }); } catch(_){} });
        var origPlay = video.play, origPause = video.pause;
        st._mpvRestoreVideo = function(){ Object.keys(mpvProps).forEach(function(k){ try { delete video[k]; } catch(_){} }); video.play = origPlay; video.pause = origPause; };
        video.play = function(){ st._mpvPaused = false; st._mpvIntentAt = Date.now(); try{updatePlayUI();}catch(_){} call("winMpv.pause",{value:false}).catch(function(){}); try{video.dispatchEvent(new Event("play")); updatePlayUI();}catch(_){} return Promise.resolve(); };
        video.pause = function(){ st._mpvPaused = true; st._mpvIntentAt = Date.now(); try{updatePlayUI();}catch(_){} call("winMpv.pause",{value:true}).catch(function(){}); try{video.dispatchEvent(new Event("pause")); updatePlayUI();}catch(_){} };
      } catch (_) {}
      try { updatePlayUI(); } catch (_) {}
      try { syncMpvRectNow(); } catch (_) {}
      try {
        var bottomBar = document.querySelector(".p-bottom, .player-bottom, .controls-bottom");
        if (!bottomBar) { var bEl = document.getElementById("bar"); if (bEl) { var p = bEl; while (p && p.parentElement && p.parentElement !== stage) p = p.parentElement; if (p && p !== bEl) bottomBar = p; } }
        if (bottomBar) { st._mpvBottomBg = bottomBar.style.background; bottomBar.style.background = "rgba(14,16,19,0.88)"; bottomBar.style.backdropFilter = "blur(8px)"; }
      } catch (_) {}
      if (!window.__ymMpvFsBound) { window.__ymMpvFsBound = true; document.addEventListener("fullscreenchange", function(){ setTimeout(function(){ try { if (typeof syncMpvRectNow === "function") syncMpvRectNow(); } catch(_){} }, 120); }); }
      var mpvOnFsEvent = function () {
        if (st.destroyed || !mpvActive || !st.toggleFS) return;
        st.toggleFS();
        setTimeout(syncMpvRectNow, 60); setTimeout(syncMpvRectNow, 260); setTimeout(syncMpvRectNow, 650);
      };
      window.addEventListener("mpvfs_toggle", mpvOnFsEvent);
      var mpvWinResize = function () { syncMpvRectNow(); };
      window.addEventListener("resize", mpvWinResize);
      window.addEventListener("scroll", mpvWinResize, true);
      var mpvMo = null;
      try {
        var moTimer = 0;
        mpvMo = new MutationObserver(function () { if (st.destroyed || !mpvActive) return; clearTimeout(moTimer); moTimer = setTimeout(syncMpvRectNow, 60); });
        var ovEl = document.getElementById("overlay-root");
        if (ovEl) mpvMo.observe(ovEl, { childList: true, subtree: true });
        mpvMo.observe(document.body, { childList: true, subtree: false });
      } catch (_) {}
      var mpvRectPoll = setInterval(function () { if (st.destroyed || !mpvActive) { clearInterval(mpvRectPoll); return; } syncMpvRectNow(); }, 850);
      st._mpvCleanExtra = function () {
        window.removeEventListener("mpvfs_toggle", mpvOnFsEvent);
        window.removeEventListener("resize", mpvWinResize);
        window.removeEventListener("scroll", mpvWinResize, true);

        clearInterval(mpvRectPoll);
        try { if (mpvMo) mpvMo.disconnect(); } catch (_) {}
      };
      syncMpvRectNow();
      setTimeout(syncMpvRectNow, 150);
      setTimeout(syncMpvRectNow, 600);
      clearInterval(mpvTimer);
      mpvTimer = setInterval(function () {
        if (st.destroyed || !mpvActive) { clearInterval(mpvTimer); mpvTimer = 0; return; }
        call("winMpv.status", {}).then(function (s) {
          if (!s || !mpvActive) return;
          if (s.action === "next" || (s.eof && Settings.get("autoNext", true))) {
            if (st.index + 1 < st.chapters.length) { switchEpisode(st.index + 1); return; }
          }
          if (s.action === "prev") { if (st.index > 0) { switchEpisode(st.index - 1); return; } }
          if (s.action === "close" || (!s.running && s.closed)) {
            stopMpvPlayback(false);
            return;
          }
          var t = Number(s.timePos || 0), d = Number(s.duration || 0);
          st._mpvT = t; st._mpvD = d;
          if (s.paused !== undefined) {
            var pv = !!s.paused;
            if (st._mpvIntentAt && Date.now() - st._mpvIntentAt < 1200) pv = st._mpvPaused !== false ? true : false;
            else st._mpvPaused = pv;
            var cpEl = document.getElementById("c-play");
            var cpSvg = cpEl ? cpEl.querySelector("svg") : null;
            var wantIcon = pv ? "play" : "pause";
            if (!cpSvg || cpSvg.getAttribute("data-icon") !== wantIcon) { try { updatePlayUI(); } catch (_) {} }
          }
          try { if (video.ontimeupdate || true) video.dispatchEvent(new Event("timeupdate")); } catch(_) {}
          if (d > 0) {
            st._lastMpvTime = t;
            var fmt = function (x) { x = Math.floor(x); var m = Math.floor(x/60), sec = x%60; return (m<10?"0":"")+m+":"+(sec<10?"0":"")+sec; };
            if (mpvOverlayEl) { var te = mpvOverlayEl.querySelector(".mpv-k-time"); if (te) te.textContent = fmt(t) + " / " + fmt(d); }
          }
        }).catch(function () {});
      }, 300);
      return true;
    }).catch(function (err) {
      stopMpvPlayback(false);
      toast("MPV 内核启动失败，已切回内置播放器：" + (err && err.message || err), 3200);
      return false;
    });
  }

  // Accessors preserve the real HTMLMediaElement behaviour when using the browser engine.
  ["currentTime","duration","paused","playbackRate","videoWidth","videoHeight","currentSrc","buffered","error"].forEach(function(k){
    var proto=video, desc;
    while(proto&&!desc){proto=Object.getPrototypeOf(proto); if(proto)desc=Object.getOwnPropertyDescriptor(proto,k);}
    if(!desc||!desc.get)return;
    Object.defineProperty(video,k,{configurable:true,get:function(){
      if(!native)return desc.get.call(video);
      if(k==="buffered")return {length:nativeState.buffered>0?1:0,start:function(){return 0;},end:function(){return nativeState.buffered||0;}};
      if(k==="currentTime")return nativeState.position||0;
      if(k==="duration")return st.mediaKind==="live"?Infinity:nativeState.duration||0;
      if(k==="paused")return nativeState.paused!==false;
      if(k==="playbackRate")return nativeState.rate||1;
      if(k==="videoWidth")return nativeState.width||0;
      if(k==="videoHeight")return nativeState.height||0;
      if(k==="currentSrc")return st.url||"";
      if(k==="error")return null;
    },set:desc.set?function(v){if(!native){desc.set.call(video,v);return;}if(k==="currentTime"){nativeState.position=v;sendNative("seek",{value:v});}if(k==="playbackRate"){nativeState.rate=v;sendNative("speed",{value:v});}}:undefined});
  });
  video.play=function(){return native?nativeCommand("play"):htmlPlay();};
  video.pause=function(){if(native)sendNative("pause");else htmlPause();};
  video.load=function(){if(!native)htmlLoad();};
  function nativeEvent(d){
    if(!native||st.destroyed||d.generation!==nativeGeneration)return;
    var old=nativeState; nativeState=Object.assign({},d,{rate:old.rate||st.speed});
    if(d.error){if(!old.error&&!restoreWebAfterFallback(d.error))failLine(d.error);return;}
    if(d.timelineKnown)setMediaKind(d.live?"live":"video");else if(d.duration>0&&st.mediaKind==="unknown")setMediaKind("video");
    var nNow=Date.now(),nPos=Number(d.position)||0;
    if(st._natLastPos==null||Math.abs(nPos-st._natLastPos)>0.08){st._natLastPos=nPos;st._natLastPosAt=nNow;}
    var stallBuf=false;
    if(!d.paused&&d.state!==4&&st.mediaReady&&!st.transitioning&&!st.seeking&&(nNow-(st._natLastPosAt||nNow))>1100){if(!(d.duration>0&&(d.duration-nPos)<2.0))stallBuf=true;}
    var nativeBuf=!d.paused&&(d.state===2||!!d.recovering||stallBuf);
    if(nativeBuf)setLoading(true);
    else if((st.mediaReady||d.state===3||d.playing)&&!st.transitioning&&!st._kernelGateMsg)setLoading(false);
    if(!st.mediaReady&&(d.state===3||d.playing||d.duration>0))video.dispatchEvent(new Event("loadedmetadata"));
    if(d.playing)confirmPlayback();
    if(d.state!==old.state){if(d.state===2)video.dispatchEvent(new Event("waiting"));if(d.state===3)video.dispatchEvent(new Event("canplay"));if(d.state===4)video.dispatchEvent(new Event("ended"));}
    if(d.paused!==old.paused)video.dispatchEvent(new Event(d.paused?"pause":"play"));
    if(d.playing&&!old.playing){st.fallbackNativeActive=false;video.dispatchEvent(new Event("playing"));}
    if(d.width!==old.width||d.height!==old.height){orientFullscreen();resizeCanvases();}
    video.dispatchEvent(new Event("timeupdate"));
    if(Settings.get("seekPreview",false)&&typeof preview!=="undefined"&&!preview.hidden&&!preview.classList.contains("has-frame")&&!dragging&&!g.down&&!previewNativePending&&d.state===3&&Math.abs(d.position-previewTarget)<0.8){
      previewNativePending=true;var requested=previewTarget,gen=nativeGeneration;
      nativeCommand("preview",{generation:gen,position:requested}).then(function(frame){if(!frame||!frame.jpeg||st.destroyed||gen!==nativeGeneration||preview.hidden||Math.abs(requested-previewTarget)>.2)return;var im=new Image();im.onload=function(){if(!preview.hidden&&gen===nativeGeneration&&Math.abs(requested-previewTarget)<.2){var c=preview.firstChild;c.getContext("2d").drawImage(im,0,0,c.width,c.height);preview.classList.add("has-frame");}};im.src="data:image/jpeg;base64,"+frame.jpeg;}).catch(function(){}).finally(function(){previewNativePending=false;});
    }
  }
  Events.on("nativePlayback",nativeEvent);
  function pipState(){call("device.pipState",{enabled:Settings.get("backgroundPip",false),playing:!st.destroyed&&!video.paused&&st.mediaReady}).catch(function(){});}
  function pipEvent(d){if(st.destroyed)return;ppage.classList.toggle("pip-view",!!d.on);document.body.classList.toggle("pip-view",!!d.on);setTimeout(resizeCanvases,100);}
  Events.on("pip",pipEvent);
  var autoPausedForBackground=false;
  st.handleAppPause=function(){
    if(st.destroyed)return;
    if(Settings.get("backgroundPip",false)){autoPausedForBackground=false;return;}
    autoPausedForBackground=!video.paused;
    if(autoPausedForBackground)video.pause();
  };
  st.handleAppResume=function(){
    if(st.destroyed||!autoPausedForBackground)return;
    autoPausedForBackground=false;
    if(Settings.get("backgroundPip",false))return;
    video.play().catch(function(){});
  };
  st.video = video;
  st.applyAspectLive = function (v) { applyAspect(v); Settings.set("aspect", v); };
  st.reloadWindowsKernel = function () { if (st.destroyed) return; var m = st.variants[st.lineIndex] || st.media; if (m) { st.webFallback = false; attach(m, true); } };
  st._winNativeDebug = function () { return winNat ? {active: true, id: winNat.id, kernel: winNat.kernel, framesDrawn: winNat.framesDrawn || 0, gotFirstFrame: !!winNat.gotFirstFrame, streamError: winNat.streamError || "", failureHandled: !!winNat.failureHandled, closed: !!winNat.closed, canvasW: nativeCanvas && nativeCanvas.width, canvasH: nativeCanvas && nativeCanvas.height, gl: !!winNat.gl, ctx2d: !!winNat.ctx2d, nativeFlag: native} : {active: false, nativeFlag: native}; };
  var dmCanvas = $("danmaku-canvas");
  var dm = DanmakuEngine(dmCanvas, video, function(){return native ? nativeState.playing===true : !video.paused&&!video.seeking&&video.readyState>=2;});
  st.hasDanmaku = false;
  st.dm = dm;

  function title() {
    var t = st.drama.title || st.drama.name || "";
    var ep = st.chapter.title || "第 " + (st.index + 1) + " 集";
    $("p-title").innerHTML = '<span class="p-title-text">'+esc(t) + '<span class="ep">' + esc(ep) + "</span></span>"+icon("chevRight","title-expand");
    $("pi-title").innerHTML = '<span>'+esc(t)+'</span>'+icon("chevRight","title-expand");
    $("pi-sub").textContent = ep + " · " + (st.drama.channelName || st.source);
    var cover=$('pi-cover'),coverKey=JSON.stringify([st.source,st.drama.id,st.drama.localCover,st.drama.cover,st.drama.coverUrl,st.drama.poster]);if(cover.__key!==coverKey){cover.__key=coverKey;cover.replaceChildren(offlineCover(st.drama,st.source));}
    if(desktop&&navigator.mediaSession&&window.MediaMetadata)try{navigator.mediaSession.metadata=new MediaMetadata({title:t,artist:ep,album:"优幕"});}catch(_){}
  }
  title();

  /* ---------- aspect / sharpen / gl ---------- */
  function effectiveAspect(){
    // Android portrait playback always fills the stage (including the status-bar area) for an immersive top edge.
    // The user's own choice stays in st.aspect and is restored as soon as fullscreen is entered.
    return (!desktop && !st.fs) ? "cover" : st.aspect;
  }
  function applyAspect(v) {
    if(v!=null)st.aspect = v;
    var a=effectiveAspect();
    wrap.className = "video-wrap" + (a === "contain" ? "" : " ar-" + a) + (wrap.classList.contains("gl-active") ? " gl-active" + (wrap.classList.contains("soft-active")?" soft-active":"") : "");
    resizeCanvases();
  }
  function applySharpen() { applyGL(); }
  var effectTimer=0;
  function nativeEffects(){
    if(!native)return;
    clearTimeout(effectTimer);
    effectTimer=setTimeout(function(){if(!native||st.destroyed)return;var defaults={audioPreset:"off",audioStrength:50,audioBass:0,audioVoice:0,audioTreble:0,audioThreshold:0,audioGain:0,pictureBrightness:100,pictureContrast:100,pictureSaturation:100,colorTemp:0,sharpen:0,superRes:0,superPrecision:"balanced",superCap:"auto",anime4k:false};var values={};Object.keys(defaults).forEach(function(k){values[k]=Settings.get(k,defaults[k]);});if(winNat)applyWinPictureFilter();sendNative("effects",{values:values});},100);
  }
  function applyPicture(){
    if(native){if(winNat)applyWinPictureFilter();nativeEffects();return;}
    var temp=Number(Settings.get("colorTemp",0))||0;
    var brightness=Number(Settings.get("pictureBrightness",100)),contrast=Number(Settings.get("pictureContrast",100)),saturation=Number(Settings.get("pictureSaturation",100));
    // A non-none filter, even at 100%, can force video through an offscreen compositing pass.
    var filter=brightness===100&&contrast===100&&saturation===100&&!temp?"none":"brightness("+brightness+"%) contrast("+contrast+"%) saturate("+saturation+"%)";
    if(temp)filter+=" sepia("+(Math.abs(temp)/200)+") hue-rotate("+(temp<0?165:0)+"deg)";
    [video,$("gl-canvas"),$("soft-canvas")].forEach(function(e){e.style.filter=filter;});
  }
  function applyAudio(){
    if(native){nativeEffects();return;}
    var mode=Settings.get("audioPreset","off"),strength=Number(Settings.get("audioStrength",50))/100;
    if(mode==="off"&&!audioGraph)return;
    try{
      if(!audioGraph){var AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("当前内核不支持 Web Audio");var ac=new AC();var src=ac.createMediaElementSource(video),bass=ac.createBiquadFilter(),voice=ac.createBiquadFilter(),treble=ac.createBiquadFilter(),comp=ac.createDynamicsCompressor(),out=ac.createGain(),limiter=ac.createDynamicsCompressor();bass.type="lowshelf";bass.frequency.value=120;voice.type="peaking";voice.frequency.value=2200;voice.Q.value=.9;treble.type="highshelf";treble.frequency.value=5000;src.connect(bass);bass.connect(voice);voice.connect(treble);treble.connect(comp);comp.connect(out);out.connect(limiter);limiter.connect(ac.destination);audioGraph={ac:ac,bass:bass,voice:voice,treble:treble,comp:comp,out:out,limiter:limiter};}
      var g=audioGraph, presets={off:[0,0,0,0,1],voice:[-2,7,2,-20,2],bass:[9,0,0,-16,2],cinema:[5,2,4,-18,2.5],night:[-4,4,-1,-32,6]},v=presets[mode]||presets.off;
      var f=mode==="off"?0:strength;
      g.bass.gain.value=(v[0]*1.35+Number(Settings.get("audioBass",0)))*f;
      g.voice.gain.value=(v[1]*1.35+Number(Settings.get("audioVoice",0)))*f;
      g.treble.gain.value=(v[2]*1.35+Number(Settings.get("audioTreble",0)))*f;
      g.comp.threshold.value=mode==="off"?0:Math.max(-60,v[3]+Number(Settings.get("audioThreshold",0)));g.comp.knee.value=mode==="off"?0:12;g.limiter.threshold.value=mode==="off"?0:-1;g.limiter.knee.value=0;g.limiter.ratio.value=mode==="off"?1:20;g.limiter.attack.value=.003;g.limiter.release.value=.12;
      g.comp.ratio.value=1+(v[4]-1)*f;g.comp.attack.value=.01;g.comp.release.value=.25;
      g.out.gain.value=mode==="off"?1:Math.pow(10,(Number(Settings.get("audioGain",0))+(mode==="night"?3:1.5))*f/20);
      g.ac.resume().then(function(){if(g.ac.state!=="running"&&!st.audioNotice){st.audioNotice=true;toast("点击播放画面以启用音效");}}).catch(function(){});
    }catch(e){toast("音效增强不可用："+e.message);}
  }
  function resumeAudio(){if(audioGraph&&audioGraph.ac.state==="suspended")audioGraph.ac.resume().catch(function(){});}
  document.addEventListener("pointerdown",resumeAudio,true);
  function applyGL() {
    var sr=Number(Settings.get("superRes",0))||0;
    var anime = sr>0||Settings.get("anime4k", false), sharp = Number(Settings.get("sharpen", 0)) || 0;
    if(native){if(st.gl)st.gl.stop();wrap.classList.remove("gl-active","soft-active");nativeEffects();return;}
    if(!desktop&&st.webEffectsBypass){if(st.gl)st.gl.stop();wrap.classList.remove("gl-active","soft-active");video.style.filter="none";return;}
    applyPicture();
    if (anime || sharp > 0) {
      st.gl = Anime4K;
      if (!st.gl.init($("gl-canvas"), video, $("soft-canvas"),(desktop?Settings.get("enhanceBackend","auto"):Settings.get("enhanceBackend","auto")==="cpu"?"cpu":"gpu"))) {
        wrap.classList.remove("gl-active","soft-active");
        toast("当前 WebView 无法处理视频帧，已保留原始画面"); return;
      }
      st.gl.setOptions(Settings.get("anime4kMode", "A"), sr||Settings.get("anime4kLevel", 2), anime, sharp);
      st.gl.onFrame = function () { if (!st.destroyed) { wrap.dataset.enhanceBackend=st.gl.backend==="cpu"?"cpu-"+(st.gl.cpuKernel||"js"):st.gl.backend; wrap.classList.add("gl-active"); wrap.classList.toggle("soft-active",st.gl.backend==="cpu"); } };
      st.gl.onFallback=function(){wrap.classList.remove("gl-active","soft-active");if(!desktop||st.media&&st.media.offline&&!st.media.watchRemote){st.gl.stop();st.webEffectsBypass=true;video.style.filter="none";toast("GPU 增强不可用，已恢复原始画面");return;}resizeCanvases();st.gl.start();toast("GPU 增强不可用，改用低分辨率 CPU 增强");};
      if(desktop&&st.media&&st.media.offline&&!st.media.watchRemote&&st.gl.backend==="cpu"&&Settings.get("enhanceBackend","auto")!=="cpu"){st.gl.stop();wrap.classList.remove("gl-active","soft-active");return;}
      if(st.gl.backend==="cpu"&&!st.cpuNotified){st.cpuNotified=true;toast(Settings.get("enhanceBackend","auto")==="cpu"?"已启用 CPU 像素增强":"GPU 增强不可用，改用 CPU 增强");}
      st.gl.onError = function () { wrap.classList.remove("gl-active","soft-active"); toast("画质增强不可用，已恢复原始画面"); };
      st.gl.onOverload=function(){if(!desktop){st.webEffectsBypass=true;video.style.filter="none";}wrap.classList.remove("gl-active","soft-active");delete wrap.dataset.enhanceBackend;toast("检测到持续掉帧，本次播放已恢复原始画面，可在画质中重新开启增强");};
      resizeCanvases(); st.gl.start();
    } else {
      if (st.gl) st.gl.stop();
      wrap.classList.remove("gl-active","soft-active");delete wrap.dataset.enhanceBackend;
    }
  }
  function resizeCanvases() {
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    var asp=effectiveAspect();
    var nativeRatio = (winNat && nativeState.width > 0 && nativeState.height > 0) ? (nativeState.width / nativeState.height) : 0;
    var vw = w, vh = h, ratio = asp === "169" ? 16/9 : asp === "43" ? 4/3 : (nativeRatio || (video.videoWidth && video.videoHeight ? video.videoWidth/video.videoHeight : 16/9));
    if(asp === "safeFit") {
      // Preserve the source aspect ratio and all subtitle pixels. Fill unused space with ambient background, not stretching.
      vh=Math.min(h,w/ratio);vw=vh*ratio;
    } else if (asp !== "fill") {
      var cover = asp === "cover";
      if ((w/h > ratio) !== cover) vw = h*ratio; else vh = w/ratio;
    }
    video.style.width = Math.round(vw)+"px"; video.style.height = Math.round(vh)+"px";
    video.style.objectFit = asp === "safeFit" ? "contain" : "fill";
    var transform=st.zoom===1&&st.zoomX===0&&st.zoomY===0?"none":"translate("+st.zoomX+"px,"+st.zoomY+"px) scale("+st.zoom+")";video.style.transform=transform;
    [$("gl-canvas"),$("soft-canvas")].forEach(function(cv){cv.style.width=video.style.width;cv.style.height=video.style.height;cv.style.left=Math.round((w-vw)/2)+"px";cv.style.top=Math.round((h-vh)/2)+"px";cv.style.right="auto";cv.style.bottom="auto";cv.style.transform=transform;});
    if(nativeCanvas){nativeCanvas.style.width=video.style.width;nativeCanvas.style.height=video.style.height;nativeCanvas.style.left=Math.round((w-vw)/2)+"px";nativeCanvas.style.top=Math.round((h-vh)/2)+"px";nativeCanvas.style.right="auto";nativeCanvas.style.bottom="auto";nativeCanvas.style.transform=transform;}
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var left=Math.max(0,(w-vw*st.zoom)/2+st.zoomX),top=Math.max(0,(h-vh*st.zoom)/2+st.zoomY),right=Math.min(w,(w+vw*st.zoom)/2+st.zoomX),bottom=Math.min(h,(h+vh*st.zoom)/2+st.zoomY);
    Object.assign(dmCanvas.style,{left:left+"px",top:top+"px",width:Math.max(0,right-left)+"px",height:Math.max(0,bottom-top)+"px",right:"auto",bottom:"auto"});
    dm.resize(Math.max(0,right-left),Math.max(0,bottom-top),dpr);
    if (st.gl) st.gl.resize(vw, vh, Math.min(dpr, 2));
    if(native&&!nativeLayoutTimer){nativeLayoutTimer=setTimeout(function(){nativeLayoutTimer=0;if(native&&!st.destroyed)sendNative("layout",nativeRect());},16);}
  }
  window.addEventListener("resize", resizeCanvases);
  var sizeObserver=typeof ResizeObserver!=="undefined"?new ResizeObserver(function(){if(!st.destroyed)resizeCanvases();}):null;
  if(sizeObserver)sizeObserver.observe(stage);
  function syncWindowLayout(){if(st.destroyed)return;var main=document.getElementById("main");if(main){main.style.width="";main.style.height="";}root.style.width="";root.style.height="";ppage.classList.toggle("fs",st.fs);document.body.classList.toggle("fullscreen-player",st.fs);requestAnimationFrame(function(){if(!st.destroyed)resizeCanvases();});}
  Events.on("windowLayout",syncWindowLayout);

  /* ---------- brightness / volume ---------- */
  var volThrottle = 0, brightThrottle = 0, levelTimer=0, volumeSend=0, brightnessSend=0;
  var dim=el('<div class="player-dim" aria-hidden="true"></div>');wrap.appendChild(dim);
  function hideLevel(){clearTimeout(levelTimer);$("pill-vol").classList.remove("show","level-anchored");$("pill-bright").classList.remove("show","level-anchored");}
  function showLevel(kind,value,anchor){
    hideLevel();var pill=$(kind==="volume"?"pill-vol":"pill-bright"),pct=Math.round(value*100);
    pill.innerHTML='<div class="level-head">'+icon(kind==="volume"?"volume":"brightness")+'<span>'+(kind==="volume"?"音量":"亮度")+'</span><strong>'+pct+'<small>%</small></strong></div><div class="level-track"><i style="width:'+pct+'%"></i></div>';
    pill.dataset.gestureKind=kind;
    pill.classList.add("level-hud","show");
    if(anchor){var ar=anchor.getBoundingClientRect(),sr=stage.getBoundingClientRect(),w=pill.offsetWidth,x=ar.left+ar.width/2-sr.left;var center=Math.max(w/2+8,Math.min(sr.width-w/2-8,x));pill.style.setProperty("--level-x",center+"px");pill.style.setProperty("--level-y",Math.max(pill.offsetHeight+8,ar.top-sr.top-12)+"px");pill.style.setProperty("--level-arrow",Math.max(10,Math.min(w-10,x-center+w/2))+"px");pill.classList.add("level-anchored");}
    levelTimer=setTimeout(function(){if(g&&g.down&&(g.mode==="vol"||g.mode==="bright"))return;hideLevel();},950);
  }
  function scheduleLevelHide(delay){clearTimeout(levelTimer);levelTimer=setTimeout(hideLevel,delay||650);}
  function flushVolume(){clearTimeout(volumeSend);volumeSend=0;volThrottle=Date.now();call("device.volume",{value:st.volume}).catch(function(){});}
  function flushBrightness(){clearTimeout(brightnessSend);brightnessSend=0;if(st.destroyed||st.brightnessSuspended||document.hidden)return;brightThrottle=Date.now();call("device.brightness",{value:st.brightness}).catch(function(){});}

  function setVolume(v, showPill, anchor) {
    if(window.WatchTogether)WatchTogether.localAction();
    v = Math.max(0, Math.min(1, v));
    st.volume = v;
    if (desktop) {if(native)sendNative("volume",{value:v});else video.volume = v;}
    else {
      if(Date.now()-volThrottle>80)flushVolume();else{clearTimeout(volumeSend);volumeSend=setTimeout(flushVolume,85);}
    }
    if(showPill)showLevel("volume",v,anchor);
  }
  function setBrightness(v, showPill) {
    if(!desktop&&(!showPill||st.brightnessSuspended||document.hidden))return;
    v = Math.max(0.02, Math.min(1, v));
    st.brightness = v;
    if(desktop)dim.style.opacity=String((1-v)*.85);
    else{if(Date.now()-brightThrottle>80)flushBrightness();else{clearTimeout(brightnessSend);brightnessSend=setTimeout(flushBrightness,85);}}
    if(showPill)showLevel("brightness",v);
  }
  st.suspendBrightness=function(){st.brightnessSuspended=true;clearTimeout(brightnessSend);brightnessSend=0;};
  st.resumeBrightness=function(){if(desktop||st.destroyed)return;st.brightnessSuspended=false;call("device.brightness",{value:-1}).then(function(r){if(!st.destroyed&&r&&Number.isFinite(r.value))st.brightness=r.value;}).catch(function(){});};
  function hidePills(){ $("pill-seek").classList.remove("show");$("pill-zoom").classList.remove("show");hideLevel(); }
  function gestureHud(id,glyph,label,value,detail,pct){var node=$(id);node.classList.add("gesture-hud","show");node.innerHTML='<div class="gesture-head">'+icon(glyph)+'<span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>'+(detail?'<div class="gesture-detail">'+esc(detail)+'</div>':'')+(Number.isFinite(pct)?'<div class="gesture-track"><i style="width:'+Math.max(0,Math.min(100,pct))+'%"></i></div>':'');}
  if (desktop) { st.volume = 1; video.volume = 1; st.brightness = 1; }
  else {
    call("device.volume", { value: -1 }).then(function (r) { if (r && r.value >= 0) st.volume = r.value; }).catch(function () {});
    call("device.brightness", { value: -1 }).then(function (r) { if (r && r.value >= 0) st.brightness = r.value; }).catch(function () {});
    call("device.keepScreenOn", { on: Settings.get("keepScreenOn", true) }).catch(function () {});
  }

  /* ---------- UI show/hide ---------- */
  var uiTimer = null;
  function hideUI() {stage.classList.remove("ui-on");clearTimeout(uiTimer);}
  function showUI() {
    if(st.destroyed)return;
    stage.classList.add("ui-on");if(!desktop&&!dragging)renderProgress();clearTimeout(uiTimer);
    if (!video.paused || (desktop&&st.fs)) uiTimer=setTimeout(function idle(){
      if(Overlays.length||dragging||g.down||st.boosted){uiTimer=setTimeout(idle,500);return;}hideUI();
    }, desktop?5000:3500);
  }
  function toggleUI() {if(stage.classList.contains("ui-on"))hideUI();else showUI();}
  function desktopActivity(){if(desktop&&st.fs)showUI();}
  document.addEventListener("pointermove",desktopActivity,{passive:true});
  document.addEventListener("pointerdown",desktopActivity,{passive:true});
  document.addEventListener("wheel",desktopActivity,{passive:true});
  document.addEventListener("keydown",desktopActivity,true);
  showUI();

  function updatePlayUI() {
    var paused = video.paused;
    $("c-play").innerHTML = icon(paused ? "play" : "pause");
    stage.classList.toggle("paused", paused && !video.seeking);
    showUI();if(desktop&&navigator.mediaSession)try{navigator.mediaSession.playbackState=paused?"paused":"playing";}catch(_){}
  }
  if(desktop){var vol=$("c-volume");vol.onclick=function(){var b=el('<div class="volume-menu"><div class="ps-label">音量 <span class="val">'+Math.round(st.volume*100)+'%</span></div><input type="range" min="0" max="100" value="'+Math.round(st.volume*100)+'"></div>');var i=b.querySelector("input");i.oninput=function(){setVolume(Number(i.value)/100,false);b.querySelector(".val").textContent=i.value+"%";};sheet({title:"音量",body:b,anchor:vol});};vol.addEventListener("wheel",function(e){e.preventDefault();e.stopPropagation();showUI();setVolume(st.volume+(e.deltaY<0?.05:-.05),true,vol);},{passive:false});}
  function togglePlay() {
    if(window.WatchTogether)WatchTogether.localAction();
    if (video.paused) video.play().catch(function () {});
    else video.pause();
  }

  /* ---------- progress bar ---------- */
  var bar = $("bar"), dragging = false;
  var preview=el('<div class="seek-preview" hidden><canvas width="224" height="126"></canvas><span></span></div>');bar.appendChild(preview);
  var pvThumb=document.createElement("video"), previewTarget=0, previewTimer=0, previewHide=0, previewHls=null, previewSource="", previewNativePending=false;
  pvThumb.muted=true;pvThumb.preload="metadata";pvThumb.crossOrigin="anonymous";pvThumb.playsInline=true;
  function drawPreview(v){try{if(v.readyState<2||!v.videoWidth)return;var c=preview.firstChild;c.getContext("2d").drawImage(v,0,0,c.width,c.height);preview.classList.add("has-frame");}catch(_){preview.classList.remove("has-frame");}}
  pvThumb.addEventListener("seeked",function(){if(!preview.hidden&&Math.abs(pvThumb.currentTime-previewTarget)<0.5)drawPreview(pvThumb);});
  pvThumb.addEventListener("loadedmetadata",function(){if(!preview.hidden)try{pvThumb.currentTime=Math.min(previewTarget,Math.max(0,pvThumb.duration-.1));}catch(_){}});
  video.addEventListener("seeked",function(){if(!preview.hidden&&!native&&Math.abs(video.currentTime-previewTarget)<.8)drawPreview(video);});
  pvThumb.muted=true;pvThumb.playsInline=true;pvThumb.preload="metadata";
  function showPreview(t){if(!Settings.get("seekPreview",false)){if(!preview.hidden||previewSource||previewHls)resetPreview();return;}if(!isFinite(video.duration)||video.duration<=0)return;previewTarget=Math.max(0,Math.min(t,video.duration-.05));preview.hidden=false;preview.classList.remove("has-frame");preview.lastChild.textContent=fmtTime(previewTarget);var width=bar.clientWidth,half=preview.offsetWidth/2||68;preview.style.left=Math.max(half,Math.min(Math.max(half,width-half),width*previewTarget/video.duration))+"px";clearTimeout(previewHide);previewHide=setTimeout(function expire(){if(dragging||g.down){previewHide=setTimeout(expire,500);return;}preview.hidden=true;},1800);
    if(!st.url||params.cached||st.media&&st.media.offline||!desktop)return; // Android and local playback avoid a competing decoder; actual seeked frames remain available.
    clearTimeout(previewTimer);previewTimer=setTimeout(function(){if(st.destroyed||preview.hidden)return;
      if(previewSource!==st.url){if(previewHls){previewHls.destroy();previewHls=null;}previewSource=st.url;
        if(st.preparedHls&&window.Hls&&Hls.isSupported()){
          previewHls=new Hls({autoStartLoad:false,startLevel:0,maxBufferLength:4,maxMaxBufferLength:8,backBufferLength:0,enableWorker:true});
          previewHls.on(Hls.Events.MANIFEST_PARSED,function(){if(previewHls)previewHls.startLoad(previewTarget);});
          previewHls.on(Hls.Events.ERROR,function(_,d){if(d.fatal&&previewHls){previewHls.destroy();previewHls=null;}});
          previewHls.attachMedia(pvThumb);previewHls.loadSource(st.url);
        }else{pvThumb.src=st.url;pvThumb.load();}
      }else if(pvThumb.readyState>=1)try{pvThumb.currentTime=previewTarget;}catch(_){}
      else if(previewHls)previewHls.startLoad(previewTarget);
    },180);
  }
  function resetPreview(){clearTimeout(previewTimer);clearTimeout(previewHide);if(previewHls){previewHls.destroy();previewHls=null;}previewSource="";previewNativePending=false;preview.hidden=true;preview.classList.remove("has-frame");if(pvThumb.hasAttribute("src")||pvThumb.currentSrc){pvThumb.removeAttribute("src");pvThumb.load();}}

  function barPos(e) {
    var r = bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  }
  function setMediaKind(kind){
    if(params.liveMedia)kind="live";if(kind!=="live"&&kind!=="video")kind="unknown";var previous=st.mediaKind;st.mediaKind=kind;
    var b=$("media-kind");b.textContent=kind==="live"?"直播":kind==="video"?"视频":"检测中";b.dataset.kind=kind;
    stage.classList.toggle("live-media",kind==="live");bar.setAttribute("aria-disabled",String(kind==="live"));
    var live=kind==="live";$("c-speed").hidden=live;$("c-dm").hidden=live;if(previous===kind)return;
    if(live){st._resume=null;st.resumeApplied=true;st.outroHandled=true;st.dmRevision=(st.dmRevision||0)+1;st.dmRequest=null;st.boosted=false;$("pill-speed").classList.remove("show");if(video.playbackRate!==1)video.playbackRate=1;dm.setEnabled(false);dm.setItems([]);st.hasDanmaku=false;}
    else{dm.setEnabled(Settings.get("danmakuOn",true));updateDmBtn();if(kind==="video"&&st.mediaReady){video.playbackRate=st.speed;loadDanmaku();}}
  }
  function inferMediaKind(){if(st.transitioning||st.mediaKind==="live"||native)return;if(video.duration===Infinity)setMediaKind("live");else if(Number.isFinite(video.duration)&&video.duration>0&&st.mediaKind!=="video")setMediaKind("video");}
  function confirmPlayback(){if(st.destroyed||st.transitioning)return;clearTimeout(st.loadTimeout);st.mediaReady=true;$("p-error").classList.remove("show");inferMediaKind();}
  function destroyMpegts() {
    var m = st.mpegts; st.mpegts = null;
    if (m) {
      try { m.unload(); } catch (_) {}
      try { m.detachMediaElement(); } catch (_) {}
      try { m.destroy(); } catch (_) {}
    }
  }
  function closeExternal(){ destroyMpegts(); var e=st.externalEngine;st.externalEngine=null;if(e){try{st.externalCleanup=Promise.resolve(e.destroy()).catch(function(){});}catch(_){st.externalCleanup=Promise.resolve();}}return st.externalCleanup||Promise.resolve();}
  function dashMedia(m){return /dash|\bmpd\b/i.test(m.type||m.mimeType||"")||/\.mpd(?:[?#]|$)/i.test(m.url||"");}
  var bundledDashPromise=null;
  function loadBundledDash(){
    if(window.dashjs&&window.dashjs.MediaPlayer)return Promise.resolve(window.dashjs);
    if(bundledDashPromise)return bundledDashPromise;
    bundledDashPromise=new Promise(function(resolve,reject){
      var s=document.createElement("script");s.src="vendor/dash.all.min.js";
      s.onload=function(){if(window.dashjs)resolve(window.dashjs);else{bundledDashPromise=null;reject(Error("内置 DASH 内核未初始化")); }};
      s.onerror=function(){bundledDashPromise=null;reject(Error("内置 DASH 内核加载失败"));};
      document.head.appendChild(s);
    });
    return bundledDashPromise;
  }
  function sniffExtensionlessMedia(media,playUrl){
    if(!media||dashMedia(media)||media.type==="mp4"||media.hls===true||/\.(m3u8|mpd|mp4|m4v|mkv|flv|ts|webm)(?:[?#]|$)/i.test(media.url||""))return Promise.resolve(false);
    var u=media.url||"",p=playUrl||"";
    var isProxy=/\/proxy\?|\/proxy\//i.test(u)||/^https?:\/\/(127\.0\.0\.1|localhost):\d+/i.test(u)||/\/p\?/i.test(p);
    if(!isProxy)return Promise.resolve(false);
    return new Promise(function(resolve){
      var settled=false,reader=null;
      function done(v){if(!settled){settled=true;clearTimeout(timer);try{if(reader)reader.cancel();}catch(_){}resolve(v);}}
      var timer=setTimeout(function(){done(false);},1800);
      var target=proxyEngineUrl(u,media);
      fetch(target,{headers:{Range:"bytes=0-2047"}}).then(function(r){
        if(!r.ok||!r.body||!r.body.getReader)return done(false);
        reader=r.body.getReader();var chunks=[],total=0;
        function finishText(txt){
          txt=(txt||"").replace(/^\uFEFF/,"");
          if(/<MPD(?:\s|>)/i.test(txt)){media.type="dash";media.mimeType="application/dash+xml";done(true);}
          else if(txt.indexOf("#EXTM3U")>=0){media.type="hls";done("hls");}
          else done(false);
        }
        function pump(){return reader.read().then(function(res){
          if(settled)return;
          if(res.done){finishText(new TextDecoder().decode(concatBytes(chunks,total)));return;}
          chunks.push(res.value);total+=res.value.length;
          if(total>=2048){finishText(new TextDecoder().decode(concatBytes(chunks,total)));return;}
          return pump();
        });}
        return pump();
      }).catch(function(){done(false);});
    });
  }
  function concatBytes(chunks,total){var out=new Uint8Array(total),o=0;chunks.forEach(function(c){out.set(c,o);o+=c.length;});return out;}
  function proxyEngineUrl(raw,media){var u=new URL(raw,media.url);if(u.origin===App.proxyBase)return u.href;if(!/^https?:$/.test(u.protocol))return raw;
    var cred=media.credentials||{},ref=cred.referer||media.referer||st.chapter.referer||"",headers=Object.assign({},media.headers||{});if(cred.userAgent||media.userAgent)headers["User-Agent"]=cred.userAgent||media.userAgent;if(cred.cookie||media.cookie)headers.Cookie=cred.cookie||media.cookie;if(cred.origin)headers.Origin=cred.origin;
    try{if(u.hostname!==new URL(media.url).hostname)Object.keys(headers).forEach(function(k){if(/^(authorization|cookie|proxy-authorization)$/i.test(k))delete headers[k];});}catch(_){}
    return App.proxyBase+"/p?t="+encodeURIComponent(App.info.proxyToken||"")+"&u="+b64url(u.href)+(ref?"&r="+b64url(ref):"")+(Object.keys(headers).length?"&h="+b64url(JSON.stringify(headers)):"");}
  var progressRanges="",lastPositionState=0;
  function renderProgress() {
    var d = video.duration || 0, c = video.currentTime || 0;
    var pct = Number.isFinite(d) && d > 0 ? Math.max(0,Math.min(100,(c / d) * 100)) : 0;
    if(!fixedProgress.hidden)fixedProgress.firstChild.style.width=pct+"%";
    if(!desktop&&!stage.classList.contains("ui-on")&&!dragging)return;
    $("played").style.width = pct + "%";
    $("handle").style.left = pct + "%";
    var curText=st.mediaKind==="live"?"LIVE":fmtTime(c),durText=st.mediaKind==="live"?"直播":fmtTime(d);if($("t-cur").textContent!==curText)$("t-cur").textContent=curText;if($("t-dur").textContent!==durText)$("t-dur").textContent=durText;
    if(desktop&&navigator.mediaSession&&d>0&&isFinite(d)&&performance.now()-lastPositionState>1000)try{lastPositionState=performance.now();navigator.mediaSession.setPositionState({duration:d,position:Math.min(d,Math.max(0,c)),playbackRate:video.playbackRate||1});}catch(_){}
    try {
      var ranges=[];if(Number.isFinite(d)&&d>0&&st.mediaKind!=="live")for(var j=0;j<video.buffered.length;j++)ranges.push([Math.max(0,video.buffered.start(j)/d*100),Math.max(0,(video.buffered.end(j)-video.buffered.start(j))/d*100)]);var key=JSON.stringify(ranges);if(key!==progressRanges){progressRanges=key;var buf=$("buf"),frag=document.createDocumentFragment();buf.style.width="100%";ranges.forEach(function(r){var seg=document.createElement("i");seg.style.left=r[0]+"%";seg.style.width=r[1]+"%";frag.appendChild(seg);});buf.replaceChildren(frag);}
    } catch (e) {}
  }
  bar.addEventListener("pointerdown", function (e) {
    e.stopPropagation();
    if(st.mediaKind==="live"||!Number.isFinite(video.duration)||video.duration<=0)return;
    dragging = true;
    bar.classList.add("dragging");
    if(bar.setPointerCapture)try{bar.setPointerCapture(e.pointerId);}catch(_){}
    var p = barPos(e);
    $("played").style.width = p * 100 + "%";
    $("handle").style.left = p * 100 + "%";
    $("t-cur").textContent = fmtTime(p * (video.duration || 0));showPreview(p*(video.duration||0));
  });
  bar.addEventListener("pointermove", function (e) {
    if (!dragging) return;
    var p = barPos(e);
    $("played").style.width = p * 100 + "%";
    $("handle").style.left = p * 100 + "%";
    $("t-cur").textContent = fmtTime(p * (video.duration || 0));showPreview(p*(video.duration||0));
  });
  bar.addEventListener("pointerup", function (e) {
    if (!dragging) return;
    dragging = false;
    bar.classList.remove("dragging");
    var p = barPos(e);
    if (st.mediaKind!=="live"&&Number.isFinite(video.duration)&&video.duration>0) {if(window.WatchTogether)WatchTogether.localAction();showPreview(p*video.duration);video.currentTime = p * video.duration;}
    dm.seek(video.currentTime);
    showUI();
  });

  bar.addEventListener("pointercancel",function(){dragging=false;bar.classList.remove("dragging");preview.hidden=true;renderProgress();showUI();});
  bar.addEventListener("lostpointercapture",function(){if(dragging){dragging=false;bar.classList.remove("dragging");showUI();}});

  /* ---------- gestures ---------- */
  var g = { down: false, mode: null, x0: 0, y0: 0, t0: 0, moved: false, startSeek: 0, startBright: 0, startVol: 0, lp: null, lastTap: 0, lastZone: "", tapTimer: null, target: 0 };
  function boostOn() {
    if (st.mediaKind==="live"||!Settings.get("longPressSpeedOn", true)) return;
    st.boosted = true;
    st.boostPrev = video.playbackRate;
    var s = Settings.get("longPressSpeed", 2);
    video.playbackRate = s;
    gestureHud("pill-speed","speed","正在倍速中","×"+s,"",NaN);
    stage.classList.remove("ui-on");
  }
  function boostOff() {
    if (!st.boosted) return;
    st.boosted = false;
    video.playbackRate = st.speed;
    $("pill-speed").classList.remove("show");
    updateSpeedBtn();
  }
  function zone(x) {
    var w = stage.clientWidth;
    return x < w * 0.35 ? "left" : x > w * 0.65 ? "right" : "center";
  }
  function doubleSeek(dir) {
    if(st.mediaKind==="live"||!Number.isFinite(video.duration)||video.duration<=0)return;
    if(window.WatchTogether)WatchTogether.localAction();
    var t = Math.max(0, Math.min((video.duration || 0) - 0.5, video.currentTime + dir * 10));
    showPreview(t);video.currentTime = t;
    dm.seek(t);
    gestureHud("pill-seek",dir>0?"chevRight":"chevLeft",dir>0?"快进":"快退","10 秒",fmtTime(t)+" / "+fmtTime(video.duration),t/video.duration*100);
    setTimeout(function () { $("pill-seek").classList.remove("show"); }, 500);
  }
  function gestureDown(e) {
    if (g.down || st.boosted || (desktop && e.button !== 0)) return;
    if (st.locked) { showUI(); return; }
    g.down = true; g.pointerId = e.pointerId; g.mode = null; g.moved = false;
    g.x0 = e.clientX; g.y0 = e.clientY; g.t0 = Date.now(); g.dmHit=dm.hitTest(e.clientX,e.clientY);
    g.startSeek = video.currentTime || 0;
    g.startBright = st.brightness; g.startVol = st.volume;
    if(gesture.setPointerCapture)try{gesture.setPointerCapture(e.pointerId);}catch(_){}
    clearTimeout(g.lp);
    g.lp = setTimeout(function () { if (g.down && !g.moved) { boostOn(); if (st.boosted) g.mode = "boost"; } }, 500);
  }
  function gestureMove(e) {
    if (desktop && !g.down) { showUI(); return; }
    if (!g.down || e.pointerId !== g.pointerId || st.boosted || g.mode === "boost") return;
    var dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.mode && Math.sqrt(dx * dx + dy * dy) > 14) {
      g.moved = true;
      clearTimeout(g.lp);
      boostOff();
      var w = stage.clientWidth, h = stage.clientHeight;
      if (Math.abs(dx) > Math.abs(dy)) g.mode = st.mediaKind!=="live"&&Number.isFinite(video.duration)&&video.duration>0&&Settings.get("gestureSeek", true) ? "seek" : "none";
      else g.mode = (g.x0 - stage.getBoundingClientRect().left) < w / 2
        ? (Settings.get("gestureBrightness", true) ? "bright" : "none")
        : (Settings.get("gestureVolume", true) ? "vol" : "none");
    }
    if (!g.mode || g.mode === "none") return;
    var rect = stage.getBoundingClientRect();
    if (g.mode === "seek") {
      if(Settings.get("seekPreview",false))showUI();
      var delta = (dx / rect.width) * 90;
      g.target = Math.max(0, Math.min((video.duration || 0) - 0.3, g.startSeek + delta));showPreview(g.target);
      var sign = g.target >= g.startSeek ? "快进" : "快退";
      gestureHud("pill-seek",sign==="快进"?"chevRight":"chevLeft",sign,Math.abs(Math.round(g.target-g.startSeek))+" 秒",fmtTime(g.target)+" / "+fmtTime(video.duration||0),g.target/video.duration*100);
      var pct = video.duration ? (g.target / video.duration) * 100 : 0;
      $("played").style.width = pct + "%";
      $("handle").style.left = pct + "%";
    } else if (g.mode === "bright") {
      setBrightness(g.startBright - dy / rect.height, true);
    } else if (g.mode === "vol") {
      setVolume(g.startVol - dy / rect.height, true);
    }
  }
  function gestureEnd(e) {
    if (!g.down || e.pointerId !== g.pointerId) return;
    g.down = false;
    clearTimeout(g.lp);
    var wasBoost = st.boosted;
    boostOff();
    if (g.mode === "seek"&&st.mediaKind!=="live") {
      if(window.WatchTogether)WatchTogether.localAction();
      video.currentTime = g.target;
      dm.seek(g.target);
      setTimeout(function(){$("pill-seek").classList.remove("show");},400);
      renderProgress();
    } else if (g.mode === "bright" || g.mode === "vol") {
      if(!desktop){if(g.mode==="bright")flushBrightness();else flushVolume();}scheduleLevelHide(650);
    } else if (!g.moved && !wasBoost && Date.now() - g.t0 < 350) {
      if(dm.hasSelection()){dm.dismissSelection();g.mode=null;return;}
      if(dm.openSelection(g.dmHit||dm.hitTest(e.clientX,e.clientY),e.clientX,e.clientY)){clearTimeout(g.tapTimer);g.lastTap=0;g.mode=null;return;}
      if (desktop) { togglePlay(); showUI(); g.mode = null; return; }
      var now = Date.now();
      var z = zone(e.clientX-stage.getBoundingClientRect().left);
      if (now - g.lastTap < 280 && z === g.lastZone) {
        clearTimeout(g.tapTimer);
        g.lastTap = 0;
        if (Settings.get("doubleTapSeek", true) && z !== "center") doubleSeek(z === "left" ? -1 : 1);
        else togglePlay();
      } else {
        g.lastTap = now; g.lastZone = z;
        clearTimeout(g.tapTimer);
        g.tapTimer = setTimeout(toggleUI, 280);
      }
    }
    g.mode = null;
  }
  function cancelGesture(e) { if (e.pointerId !== g.pointerId) return; g.down = false; clearTimeout(g.lp); boostOff(); hidePills(); g.mode = null; }
  function usePointer(e){return desktop || e.pointerType!=="touch";}
  function dmPointer(e){if(!desktop||e.pointerType!=="mouse"||g.down)return;var target=e.target;if(dm.hasSelection()){dm.selectionMove(e.clientX,e.clientY,target);return;}if(st.locked||Overlays.length||!gesture.contains(target)){dm.hover(null);return;}dm.hover(dm.hitTest(e.clientX,e.clientY));}
  function dmPointerLeave(){dm.hover(null);if(desktop)dm.dismissSelection();}
  if(desktop){document.addEventListener("pointermove",dmPointer,true);document.documentElement.addEventListener("pointerleave",dmPointerLeave);window.addEventListener("blur",dmPointerLeave);}
  gesture.addEventListener("pointerdown",function(e){if(usePointer(e))gestureDown(e);});
  gesture.addEventListener("pointermove",function(e){if(usePointer(e))gestureMove(e);});
  gesture.addEventListener("pointerup",function(e){if(usePointer(e))gestureEnd(e);});
  gesture.addEventListener("pointercancel",function(e){if(usePointer(e))cancelGesture(e);});
  gesture.addEventListener("lostpointercapture",function(e){if(usePointer(e))cancelGesture(e);});
  // Android touch input uses the same gesture state machine even if PointerEvent capture is cancelled by WebView.
  var touchId=null,pinch=null,pinchConsumed=false;
  st.cancelTouchGesture=function(){if(touchId!==null)cancelGesture({pointerId:touchId});touchId=null;pinch=null;pinchConsumed=false;$("pill-zoom").classList.remove("show");clearTimeout(g.tapTimer);};
  function pinchDistance(e){var a=e.touches[0],b=e.touches[1];return {d:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2};}
  function beginPinch(e){if(st.locked||e.touches.length<2)return;clearTimeout(g.tapTimer);if(touchId!==null)cancelGesture({pointerId:touchId});touchId=null;pinchConsumed=true;var m=pinchDistance(e);pinch={d:m.d,x:m.x,y:m.y,z:st.zoom,tx:st.zoomX,ty:st.zoomY};}
  function movePinch(e){if(!pinch)beginPinch(e);if(!pinch)return;var m=pinchDistance(e),b=stage.getBoundingClientRect();st.zoom=Math.max(.25,Math.min(12,pinch.z*m.d/pinch.d));var factor=st.zoom/pinch.z,cx=b.left+b.width/2,cy=b.top+b.height/2;st.zoomX=Math.max(-b.width*st.zoom,Math.min(b.width*st.zoom,m.x-cx-(pinch.x-cx-pinch.tx)*factor));st.zoomY=Math.max(-b.height*st.zoom,Math.min(b.height*st.zoom,m.y-cy-(pinch.y-cy-pinch.ty)*factor));resizeCanvases();refreshExtras();gestureHud("pill-zoom","fullscreen","画面缩放",Math.round(st.zoom*100)+"%","",NaN);showUI();}
  function touchPoint(t){return {pointerId:t.identifier,clientX:t.clientX,clientY:t.clientY,button:0};}
  gesture.addEventListener("touchstart",function(e){if(desktop)return;e.preventDefault();if(e.touches.length>=2){beginPinch(e);return;}if(pinchConsumed||touchId!==null)return;var t=e.changedTouches[0];if(!t)return;touchId=t.identifier;gestureDown(touchPoint(t));},{passive:false});
  gesture.addEventListener("touchmove",function(e){if(desktop)return;e.preventDefault();if(e.touches.length>=2){movePinch(e);return;}if(pinchConsumed||touchId===null)return;Array.from(e.changedTouches).forEach(function(t){if(t.identifier===touchId)gestureMove(touchPoint(t));});},{passive:false});
  function touchFinish(e,cancel){if(desktop)return;if(pinchConsumed){e.preventDefault();if(e.touches.length<2)pinch=null;if(!e.touches.length||cancel){pinchConsumed=false;$("pill-zoom").classList.remove("show");showUI();}return;}if(touchId===null)return;e.preventDefault();Array.from(e.changedTouches).forEach(function(t){if(t.identifier!==touchId)return;touchId=null;(cancel?cancelGesture:gestureEnd)(touchPoint(t));});}
  gesture.addEventListener("touchend",function(e){touchFinish(e,false);},{passive:false});gesture.addEventListener("touchcancel",function(e){touchFinish(e,true);},{passive:false});
  stage.addEventListener("wheel", function (e) {
    if (!desktop) return;
    e.preventDefault();
    setVolume(st.volume + (e.deltaY < 0 ? 0.05 : -0.05), true);

  }, { passive: false });

  /* ---------- lock ---------- */
  $("lock").onclick = function (e) {
    e.stopPropagation();
    st.locked = !st.locked;
    stage.classList.toggle("locked", st.locked);
    this.classList.toggle("locked", st.locked);
    this.innerHTML = icon(st.locked ? "lock" : "unlock");
    if (st.locked) { hideUI(); toast("已锁定手势与控件"); } else showUI();
  };

  /* ---------- speed ---------- */
  function updateSpeedBtn() {
    $("c-speed").textContent = st.speed === 1 ? "倍速" : st.speed + "x";
  }
  function setSpeed(v) {
    if(st.mediaKind==="live")return;
    if(window.WatchTogether)WatchTogether.localAction();
    st.speed = v;
    if (!st.boosted) video.playbackRate = v;
    Settings.set("defaultSpeed", v);
    updateSpeedBtn();
  }
  $("c-speed").onclick = function () {
    if(st.mediaKind==="live")return;
    var body = el('<div class="speed-list"></div>');
    [0.5, 0.75, 1, 1.25, 1.5, 2, 3].forEach(function (v) {
      var c = el('<button class="speed-choice'+(v===st.speed?' active':'')+'"><span class="speed-number">'+v+'x</span><span class="speed-desc">'+(v===1?'正常速度':v<1?'慢速播放':'加速播放')+'</span>'+(v===st.speed?icon("check"):icon("chevRight"))+'</button>');
      c.onclick = function(){setSpeed(v);sh.close();};body.appendChild(c);
    });
    var sh = sheet({title:"播放倍速",body:body,forceRight:st.fs||desktop});
    showUI();
  };
  updateSpeedBtn();

  /* ---------- aspect ---------- */
  $("c-ep").onclick = function () { openEpSheet(); };
  if(st.collections.length){$("c-ep").setAttribute("aria-label","全部合集播放列表");$("c-ep").title="全部合集播放列表";}
  function aspectSheet() {
    var opts = [["contain", "适应"], ["cover", "填充裁剪"], ["fill", "拉伸"], ["169", "16:9"], ["43", "4:3"]];
    var body = el('<div class="chips"></div>');
    opts.forEach(function (o) {
      var c = el('<button class="chip' + (o[0] === st.aspect ? " active" : "") + '">' + o[1] + "</button>");
      c.onclick = function () { applyAspect(o[0]); Settings.set("aspect", o[0]); sh.close(); };
      body.appendChild(c);
    });
    var sh = sheet({ title: "画面比例", body: body });
  }

  /* ---------- timer ---------- */
  var timerInt = null;
  function setTimer(minutes, label) {
    clearInterval(timerInt);
    st.stopAfterEpisode = false;
    st.timerMinutes=minutes;
    if (minutes === -1) {
      st.stopAfterEpisode = true;
      st.timerEnd = 0;
      $("timer-badge").textContent = "本集";
      toast("将在本集播完后关闭");
      return;
    }
    if (!minutes) {
      st.timerEnd = 0;
      $("timer-badge").textContent = "";
      return;
    }
    st.timerEnd = Date.now() + minutes * 60000;
    st.timerTotal = minutes * 60000;
    st.timerLabel = label || minutes + " 分钟";
    toast("定时关闭：" + st.timerLabel);
    timerInt = setInterval(function () {
      var left = st.timerEnd - Date.now();
      if (left <= 0) {
        clearInterval(timerInt);
        $("timer-badge").textContent = "";
        video.pause();
        toast("定时关闭已生效");
        saveNow();
        setTimeout(function () { Player.handleBack(); }, 800);
        return;
      }
      $("timer-badge").textContent = fmtTime(left / 1000);
    }, 1000);
  }
  function timerSheet() {
    var opts = [[0,"不开启","持续播放"],[15,"15 分钟","短暂休息"],[30,"30 分钟","半小时后停止"],[60,"60 分钟","一小时后停止"],[90,"90 分钟","一个半小时后停止"],[-1,"播完本集","本集结束后停止"]];
    var active=st.stopAfterEpisode?-1:st.timerEnd>Date.now()?(st.timerMinutes||0):0;
    var body = el('<div class="timer-menu-v4"><div class="timer-summary">'+icon("timer")+'<div><strong>定时停止播放</strong><small>选择自动结束播放的时间</small></div></div><div class="timer-options-v4" role="group" aria-label="定时关闭时间"></div></div>');
    var list=body.querySelector(".timer-options-v4");
    opts.forEach(function (o) {
      var selected=active===o[0];
      var c = el('<button class="timer-option-v4'+(selected?' active':'')+'" aria-pressed="'+selected+'"><span class="timer-option-copy"><strong>'+esc(o[1])+'</strong><small>'+esc(o[2])+'</small></span><span class="timer-option-arrow" aria-hidden="true">'+icon(selected?"check":"chevRight")+'</span></button>');
      c.onclick = function () { setTimer(o[0], o[1]); sh.close(); };
      list.appendChild(c);
    });
    var sh = sheet({ title: "定时关闭", body: body, forceRight:st.fs||desktop });sh.root.classList.add("episode-side-v3","timer-sheet-v4");
  }
  $("p-timer").onclick = timerSheet;
  var defTimer = Settings.get("sleepTimerDefault", 0);
  if (defTimer > 0) setTimer(defTimer);

  /* ---------- skip intro/outro ---------- */
  function skipKey(kind){return skipSettingKey(st.source,st.drama,kind);}
  function skipCfg(kind){return skipSettingValue(st.source,st.drama,kind);}
  var skipBtn = $("skip");
  skipBtn.onclick = function () {
    if (skipBtn._mode === "intro") { video.currentTime = skipCfg("intro"); toast("已跳过片头"); }
    else { nextEpisode(true); }
    skipBtn.classList.remove("show");
  };
  function updateSkipBtn() {
    if(st.mediaKind==="live"){skipBtn.classList.remove("show");return;}
    var intro = skipCfg("intro"), outro = skipCfg("outro");
    var c = video.currentTime, d = video.duration || 0;
    if (intro > 0 && c < intro && !st.resumeApplied) {
      skipBtn.textContent = "跳过片头";
      skipBtn._mode = "intro";
      skipBtn.classList.add("show");
    } else if (outro > 0 && d > 0 && c > d - outro && st.index < st.chapters.length - 1) {
      skipBtn.textContent = "跳过片尾";
      skipBtn._mode = "outro";
      skipBtn.classList.add("show");
    } else skipBtn.classList.remove("show");
  }

  /* ---------- save / resume ---------- */
  function progressKey() { return episodeProgressKey(st.chapter.offlineOriginalSource||st.source,st.chapter.offlineOriginalDrama||st.drama,st.chapter,st.chapter.offlineCacheId); }
  function saveNow() {
    if (st.destroyed || st.mediaKind==="live" || !st.mediaReady || !st.chapter || !isFinite(video.duration) || video.duration <= 0) return;
    var pos = video.currentTime || 0, dur = video.duration || 0;
    if (!isFinite(dur)) dur = 0;
    var partial=!!(params.cached&&st.media&&st.media.partial),finished=!partial&&(!!st.completed||pos>=dur-.5);
    call("progress.set", {
      key: progressKey(),
      value: { position: pos, duration: dur, lineIndex: st.lineIndex, episodeIndex: st.index, updatedAt: Date.now(), completed:finished, partial:partial }
    }).catch(function () {});
    var originalSource=st.chapter.offlineOriginalSource||st.source,originalDrama=st.chapter.offlineOriginalDrama||st.drama;
    Player.lastHistory = {
        dramaId: watchDramaKey(originalSource,originalDrama), source: originalSource, sourceId: originalDrama.sourceId || String(originalDrama.id||"").replace(new RegExp("^"+originalSource+":"),""),
        title: originalDrama.title || originalDrama.name, cover: originalDrama.cover || originalDrama.coverUrl || "", coverReferer: originalDrama.coverReferer || originalDrama.referer || "",
        sourceName: originalDrama.channelName || originalSource,
        chapterId: st.chapter.id, chapterTitle: st.chapter.title,
        episodeIndex: st.index, position: pos, duration: dur, cached:!!(params.cached||st.media&&st.media.offlineCacheId), offlineCacheId:st.chapter.offlineCacheId||st.media&&st.media.offlineCacheId||null, completed:finished, partial:partial
    };
    call("history.upsert", {item:Player.lastHistory}).catch(function(){});
  }

  /* ---------- episode panel ---------- */
  function isSeasonMode() { return st.seasonGroups && st.seasonGroups.length > 1; }
  function renderEpPanel(box) {
    box.innerHTML = "";
    var seasonMode=isSeasonMode();
    var library=!seasonMode&&st.collections.length>0;
    var browse=library&&Number.isInteger(box.__collectionBrowse)?box.__collectionBrowse:st.collectionIndex;
    var group=library?(st.collections[browse]||st.collections[st.collectionIndex]):null;
    var browseS=seasonMode?(Number.isInteger(box.__seasonBrowse)?box.__seasonBrowse:st.seasonIndex):0;
    if(seasonMode&&(browseS<0||browseS>=st.seasonGroups.length))browseS=st.seasonIndex;
    var sGroup=seasonMode?st.seasonGroups[browseS]:null;
    var chapters=seasonMode?((sGroup.chapters&&sGroup.chapters.length)?sGroup.chapters:(browseS===st.seasonIndex?st.chapters:[])):(group?group.chapters:st.chapters);
    var isCurrent=seasonMode?(browseS===st.seasonIndex):(!library||browse===st.collectionIndex);
    var head = el('<div class="section-head"><span class="t">'+esc(seasonMode?((sGroup&&sGroup.name)||('第'+(browseS+1)+'季'))+' · 选集':(library?'播放列表':'集数'))+'</span><span class="s">'+(seasonMode?('第'+(browseS+1)+'季 · '+chapters.length+' 集'):(library?st.collections.length+' 个合集 · '+st.collections.reduce(function(n,g){return n+g.chapters.length;},0)+' 集':chapters.length+' 集'))+'</span></div>');
    box.appendChild(head);
    if(seasonMode){
      var sStrip=el('<div class="hg-ep-season-strip"></div>');
      st.seasonGroups.forEach(function(sg,gi){
        var meta=null;
        if(st.drama&&Array.isArray(st.drama.seasons)){for(var mi=0;mi<st.drama.seasons.length;mi++)if(String(st.drama.seasons[mi].id)===String(sg.sourceId)){meta=st.drama.seasons[mi];break;}}
        var cnt=(sg.chapters&&sg.chapters.length)?sg.chapters.length:((meta&&meta.count)||0);
        var isPlayS=gi===st.seasonIndex;
        var chip=el('<button type="button" class="hg-ep-s-chip'+(gi===browseS?' on':'')+(isPlayS?' playing':'')+(sg.isReserve?' is-reserve':'')+'"><span class="n">'+esc(sg.name||('第'+(gi+1)+'季'))+'</span><em class="c">'+(sg.isReserve?'预约':(cnt>0?cnt+'集':'即将上线'))+'</em></button>');
        chip.onclick=function(){
          if(sg.isReserve){toast((sg.name||'该季')+'尚未上线，可在详情页预约提醒');return;}
          box.__seasonBrowse=gi;
          renderEpPanel(box);
          if(box.querySelector('.hg-ep-s-chip.on'))box.querySelector('.hg-ep-s-chip.on').scrollIntoView({block:'nearest',inline:'center'});
        };
        sStrip.appendChild(chip);
      });
      box.appendChild(sStrip);
      if(sGroup&&(!chapters.length))box.appendChild(el('<div class="hg-season-tip">点击对应季可加载选集列表，点集数立即切换播放</div>'));
    }
    if(box.id==="ep-embed"){head.classList.add("episode-expand");head.appendChild(el('<button class="icon-btn small" aria-label="展开全部剧集">'+icon("chevRight")+'</button>'));head.onclick=function(){window.PlayerMenuAnchor=head;openEpSheet();};}
    if(library){
      var selector=el('<div class="offline-collection-picker"><span>合集 · '+chapters.length+' 集</span><button type="button" class="offline-collection-toggle" aria-label="选择已下载合集" aria-expanded="false"></button><div class="offline-collection-list" hidden></div></div>');
      var toggle=selector.querySelector('button'),list=selector.lastChild;
      function collectionRow(g,i,button){var name=g.drama.title||g.drama.name||"影视";button.appendChild(offlineCover(g.drama,g.source));button.appendChild(el('<span class="offline-collection-text"><strong>'+esc(name)+'</strong><small>'+esc(g.drama.channelName||g.source)+' · '+g.chapters.length+' 集'+(i===st.collectionIndex?' · 正在播放':'')+'</small></span>'));button.title=name;}
      collectionRow(group,browse,toggle);toggle.appendChild(el(icon('chevDown')));
      toggle.onclick=function(){var open=list.hidden;list.hidden=!open;toggle.setAttribute('aria-expanded',String(open));if(open&&!list.childNodes.length){st.collections.forEach(function(g,i){var b=el('<button type="button" class="offline-collection-option" data-collection="'+i+'" aria-pressed="'+(browse===i)+'"></button>');collectionRow(g,i,b);if(browse===i)b.classList.add('active');b.onclick=function(){box.__collectionBrowse=i;renderEpPanel(box);var next=box.querySelector('.offline-collection-toggle');if(next)next.focus({preventScroll:true});};list.appendChild(b);});var active=list.querySelector('.active');if(active)list.scrollTop=active.offsetTop-list.firstChild.offsetTop;}};
      toggle.onkeydown=function(e){if(e.key==='Escape'&&!list.hidden){e.stopPropagation();list.hidden=true;toggle.setAttribute('aria-expanded','false');}};box.appendChild(selector);
    }
    if (isCurrent && st.variants.length > 1) {
      box.appendChild(el('<div class="episode-label">播放线路 <span>'+st.variants.length+' 条</span></div>'));
      var lc = el('<div class="line-chips route-list"></div>');
      st.variants.forEach(function (v, i) {
        var name = v.name || ("线路 " + (i + 1)) + (v.quality ? " · " + v.quality + (typeof v.quality === "number" ? "P" : "") : "");
        var c = el('<button title="'+esc(name)+'" class="route-choice' + (i === st.lineIndex ? " active" : "") + '"><span class="route-number">'+String(i+1).padStart(2,"0")+'</span><span class="route-name">' + esc(name) + '</span>'+(i===st.lineIndex?icon("check"):icon("chevRight"))+'</button>');
        c.onclick = function () { switchLine(i); renderEpPanel(box); };
        lc.appendChild(c);
      });
      box.appendChild(lc);
    }
    box.appendChild(el('<div class="episode-label">剧集 <span>'+ (isCurrent?'正在播放 · '+esc(st.chapter.title||('第 '+(st.index+1)+' 集')):'选择剧集开始播放') +'</span></div>'));
    var GROUP = 30;
    var reversed=!!st.episodeReversed;
    function indexes(){var ids=chapters.map(function(_,i){return i;});return reversed?ids.reverse():ids;}
    var rangeStart = Math.floor(Math.max(0,indexes().indexOf(isCurrent?st.index:0)) / GROUP) * GROUP;
    var sort=episodeOrderButton(function(on){st.episodeReversed=on;renderEpPanel(box);},reversed);head.appendChild(sort);
    var grid = el('<div class="ep-grid"></div>');
    var rt = null;
    if (chapters.length > GROUP) {
      rt = el('<div class="range-tabs"></div>');
      box.appendChild(rt);
    }
    box.appendChild(grid);
    function drawRanges() {
      if (!rt) return;
      rt.innerHTML = "";
      for (var s = 0; s < chapters.length; s += GROUP) {
        (function (start) {
          var ids=indexes(),end = Math.min(start + GROUP, chapters.length);
          var b = el('<button class="rt' + (start === rangeStart ? " active" : "") + '">' + (ids[start]+1) + "-" + (ids[end-1]+1) + "</button>");
          b.onclick = function () { rangeStart = start; drawRanges(); drawGrid(); };
          rt.appendChild(b);
        })(s);
      }
    }
    function drawGrid() {
      grid.innerHTML = "";
      var end = Math.min(rangeStart + GROUP, chapters.length);
      for (var i = rangeStart; i < end; i++) {
        (function (idx) {
          var c = chapters[idx];
          var b = el('<button class="ep-btn' + (isCurrent && idx === st.index ? " active" : "") + '">' +
            esc(library?(c.title||("第 "+(c.currentEpisode||idx+1)+" 集")):(c.currentEpisode || idx + 1)) + (isCurrent && idx === st.index ? '<span class="playing-dot"></span>' : "") + "</button>");
          b.title=c.title||"第 "+(c.currentEpisode||idx+1)+" 集";episodeCacheBadge(b,c.offlineOriginalSource||(group?group.source:(sGroup&&sGroup.source)||st.source),c.offlineOriginalDrama||(group?group.drama:(sGroup&&sGroup.drama)||st.drama),c);
          if(library)b.classList.add("offline-episode-btn");
          b.onclick = function () { if(seasonMode)switchSeason(browseS,idx);else if(library)switchCollectionEpisode(browse,idx);else if(idx!==st.index)switchEpisode(idx); };
          grid.appendChild(b);
        })(indexes()[i]);
      }
    }
    drawRanges();
    drawGrid();
  }
  renderEpPanel($("ep-embed"));pollEpisodeCache();
  function openEpSheet() {
    var body = el('<div class="episode-sheet-v8"></div>');
    var sh = sheet({ title: st.collections.length?"播放列表 · 全部合集":(isSeasonMode()?"分季选集":"集数与线路"), body: body, forceRight: st.fs || desktop,onClose:function(){if(st.episodeSheetBody===body)st.episodeSheetBody=null;} });
    st.episodeSheetBody=body;
    sh.root.classList.add("episode-side-v3");renderEpPanel(body);
    showUI();
  }

  /* ---------- load episode ---------- */
  var bufferActive=false,bufferRate=null,bufferRateAt=0,bufferTimer=0,lastMeterPoll=0,meterPolling=false;
  function speedLabel(n){if(n===null)return "网速检测中";var scale=n>=1073741824?[1073741824,"GB"]:n>=1048576?[1048576,"MB"]:[1024,"KB"];return (n/scale[0]).toFixed(1)+" "+scale[1]+"/s";}
  function updateBuffer(){if(!bufferActive||st.destroyed)return;if(st.meter&&!meterPolling&&Date.now()-lastMeterPoll>900){var id=st.meter;lastMeterPoll=Date.now();meterPolling=true;call("proxy.speed",{meter:id}).then(function(n){if(!st.destroyed&&st.meter===id&&typeof n==="number"){bufferRate=n;bufferRateAt=Date.now();}}).catch(function(){}).finally(function(){meterPolling=false;});}var ahead=0,t=Number(video.currentTime)||0,d=Number(video.duration),target=Math.min(3,Number.isFinite(d)&&d>t?d-t:3);try{for(var i=0;i<video.buffered.length;i++)if(video.buffered.start(i)<=t+.05&&video.buffered.end(i)>=t)ahead=Math.max(ahead,video.buffered.end(i)-t);}catch(_){}var percent=Math.min(99,Math.floor(Math.max(0,ahead)/Math.max(.05,target)*100));var capEl=$("buffer-caption"),spdEl=$("buffer-speed");if(capEl){if(st._kernelGateMsg)capEl.textContent=st._kernelGateMsg;else if(winNat){if(winNat.seekGuardUntil&&Date.now()<winNat.seekGuardUntil)capEl.textContent="正在跳转进度…";else if(!winNat.gotFirstFrame)capEl.textContent="正在加载视频画面…";else capEl.textContent="视频缓冲中…";}else capEl.textContent=st.transitioning?"正在加载视频…":"视频缓冲中 · "+percent+"%";}if(spdEl){if(st._kernelGateMsg)spdEl.textContent="正在下载并解压原生解码内核";else if(winNat)spdEl.textContent=st.meter?(speedLabel(Date.now()-bufferRateAt<3500?bufferRate:null)):(winNativeName(winNat.kernel)+" 原生解码中");else spdEl.textContent=st.transitioning?"正在连接视频线路…":(params.cached||st.media&&st.media.offline&&!st.media.watchRemote)?"本地缓存":speedLabel(Date.now()-bufferRateAt<3500?bufferRate:null);}}
  function setLoading(on){var next=!!on,elBox=$("p-loading");if(!elBox)return;if(bufferActive===next&&elBox.classList.contains("show")===next){return;}bufferActive=next;elBox.classList.toggle("show",next);clearInterval(bufferTimer);if(next){updateBuffer();bufferTimer=setInterval(updateBuffer,300);}else{elBox.classList.remove("show");$("buffer-caption").textContent="缓冲完成 · 100%";$("buffer-speed").textContent="";}}

  function failLine(msg) {
    clearTimeout(st.loadTimeout);
    st.tried = st.tried || {}; st.tried[st.lineIndex] = true;
    var next = st.variants.findIndex(function (v,i) { return !st.tried[i]; });
    if (next >= 0 && Settings.get("autoLine", true)) {
      st.lineIndex = next; toast("线路失败，自动切换线路 " + (next+1)); attachVariant(next, true); renderEpPanel($("ep-embed"));
    } else { ++st.attachId; st.transitioning=true;closeNative();closeExternal();if (st.hls) { st.hls.destroy(); st.hls = null; } video.pause(); video.removeAttribute("src"); video.load(); showError(msg); }
  }
  function copyLink() {
    if (!st.originalUrl) { toast("尚未解析出播放链接"); return; }
    call("device.copy", {text:st.originalUrl}).then(function () { toast("已复制当前线路播放链接"); }).catch(function (e) { toast(e.message); });
  }
  function showError(msg) {
    clearTimeout(st.loadTimeout);
    $("err-msg").textContent = msg || "播放失败";
    $("p-error").classList.add("show");
    $("err-line").style.display = st.variants.length > 1 ? "" : "none";
    setLoading(false);$("buffer-caption").textContent="缓冲失败";
    var pmsg = String(msg || "");
    var panSpecRe = /夸克|quark|uc网盘|UC网盘|百度网盘|baidu|阿里(云盘|网盘)|alipan|aliyundrive|123(网盘|云盘)|115(网盘|云盘)?|光鸭|guangya|天翼云盘|蓝奏/i;
    var explicitKey = st._lastResolvePanKey || (st.waitingLogin && st._resolvedPanKeyFromEvent) || "";
    var panErr = !!explicitKey || panSpecRe.test(pmsg);
    var isTvSrcPlay = false;
    try { isTvSrcPlay = !!(window.TvBox && TvBox.isTvBoxSource(st.source)); } catch (_) {}
    if (panErr) {
      if (/夸克|quark/i.test(pmsg) || !st.panLoginKey) {
        if (/夸克|quark/i.test(pmsg)) st.panLoginKey = "quark";
        else if (/百度|baidu/i.test(pmsg)) st.panLoginKey = "baidu";
        else if (/UC网盘|uc盘/i.test(pmsg)) st.panLoginKey = "uc";
        else if (/光鸭|guangya/i.test(pmsg)) st.panLoginKey = "guangya";
        else if (/阿里|aliyun|alipan/i.test(pmsg)) st.panLoginKey = "ali";
        else if (/115/.test(pmsg)) st.panLoginKey = "115";
        else if (/123/.test(pmsg)) st.panLoginKey = "123";
        if (!st.panLoginKey && explicitKey) st.panLoginKey = explicitKey;
      }
      $("err-pan").style.display = st.panLoginKey ? "" : "none";
      // Only auto-pop QR for TVBOX source or explicit panKey from resolver — never chain-pop beside generic source verification/login dialogs.
      if (st.panLoginKey && (explicitKey || isTvSrcPlay) && st._panAutoKey !== st.requestId) {
        st._panAutoKey = st.requestId;
        setTimeout(function () { if (!st.destroyed && $("p-error").classList.contains("show")) st.openPanLogin(); }, 500);
      }
    } else {
      $("err-pan").style.display = "none";
    }
  }
  st.openPanLogin = function () {
    if (typeof window.openPanQrLoginModal === "function") return window.openPanQrLoginModal(st.panLoginKey || "quark", {});
  };
  $("err-pan").onclick = function () { st.openPanLogin(); };
  $("err-retry").onclick = function () { $("p-error").classList.remove("show"); loadEpisode(); };
  $("err-copy").onclick = copyLink;
  $("err-back").onclick = function () { Player.handleBack(); };
  $("err-line").onclick = function () {
    $("p-error").classList.remove("show");
    switchLine((st.lineIndex + 1) % st.variants.length);
  };

  // Measure decode/presentation losses rather than guessing from display refresh rate.
  var dropSample=null,dropStreak=0;
  function checkWebPlayback(){
    if(desktop||native||st.destroyed||st.transitioning||!st.mediaReady||video.paused||video.seeking||video.readyState<3||document.hidden){dropSample=null;dropStreak=0;return;}
    var q;try{q=video.getVideoPlaybackQuality?video.getVideoPlaybackQuality():{totalVideoFrames:video.webkitDecodedFrameCount,droppedVideoFrames:video.webkitDroppedFrameCount};}catch(_){return;}
    var total=Number(q.totalVideoFrames),dropped=Number(q.droppedVideoFrames),pos=video.currentTime;
    if(!Number.isFinite(total)||!Number.isFinite(dropped))return;
    var old=dropSample;dropSample={total:total,dropped:dropped,pos:pos};if(!old)return;
    var frames=total-old.total,loss=dropped-old.dropped;
    // Ignore seeks, stalls, and counter resets. Low-FPS sources are not treated as dropped frames.
    if(frames<12||loss<0||pos-old.pos<.25||pos-old.pos>Math.max(8,5*(video.playbackRate||1))){dropStreak=0;return;}
    dropStreak=loss/frames>=.18?dropStreak+1:0;
    if(dropStreak<3)return;dropStreak=0;
    if(!st.webEffectsBypass&&(wrap.classList.contains("gl-active")||video.style.filter&&video.style.filter!=="none")){
      st.webEffectsBypass=true;applyGL();toast("检测到持续掉帧，已暂时关闭画质增强");return;
    }
    if(st.webFallback||!Settings.get("webviewSmoothFallback",true)||!st.variants[st.lineIndex])return;
    st.webFallback=true;saveNow();toast("WebView 持续掉帧，正在切换原生 ExoPlayer 并恢复进度");
    attach(st.variants[st.lineIndex],true,"exo");
  }
  var webPlaybackMonitor=desktop?0:setInterval(checkWebPlayback,2000);
  function mergeMediaHeaders(media, extraReferer) {
    var c = media.credentials || {};
    var raw = Object.assign({}, media.headers || {});
    var out = {};
    function put(k, v) {
      if (!k || v == null || v === "") return;
      var lk = String(k).toLowerCase(), existing = null;
      Object.keys(out).forEach(function (ok) { if (ok.toLowerCase() === lk) existing = ok; });
      if (existing) delete out[existing];
      out[k] = String(v);
    }
    Object.keys(raw).forEach(function (k) { put(k, raw[k]); });
    if (c.userAgent || media.userAgent) put("User-Agent", c.userAgent || media.userAgent);
    if (c.cookie || media.cookie) put("Cookie", c.cookie || media.cookie);
    var ref = c.referer || media.referer || extraReferer || "";
    if (ref) put("Referer", ref);
    if (c.origin) put("Origin", c.origin);
    return out;
  }
  function unwrapPluginProxyUrl(url) {
    try {
      if (!/^(https?:\/\/(127\.0\.0\.1|localhost):\d+)?\/proxy(\?|\/|$)/i.test(url)) return null;
      var u = new URL(url, location.origin);
      if (u.pathname.toLowerCase() !== "/proxy") return null;
      var inner = u.searchParams.get("url") || "";
      if (!inner) return null;
      try { inner = decodeURIComponent(inner); } catch (_) {}
      if (!/^https?:\/\//i.test(inner)) return null;
      var h = new URL(inner).hostname.toLowerCase();
      if (h === "127.0.0.1" || h === "localhost" || h === "0.0.0.0") return null;
      return inner;
    } catch (_) { return null; }
  }
  function restoreThunderUrl(url) {
    if (!/^thunder:\/\//i.test(url)) return url;
    try {
      var raw = atob(url.slice(10)).replace(/^AA/i, "").replace(/(ZZ|ZB)$/i, "");
      if (/^https?:\/\//i.test(raw)) return raw;
    } catch (_) {}
    return url;
  }
  function mediaUrl(media) {
    var url = restoreThunderUrl(media.url || "");
    if (App.proxyBase) url = url.replace(/^http:\/\/(127\.0\.0\.1|localhost):9978/i, App.proxyBase);
    media.url = url;
    if (media.offline) return Promise.resolve({ url: url, hls: !!media.hls, partial: !!media.partial });
    if (url.indexOf("magnet:") === 0 || url.indexOf("ed2k:") === 0) return Promise.reject(new Error("磁力/电驴链接需下载后观看，已自动尝试切换其他线路"));
    if (url.indexOf("//") === 0) url = "https:" + url;
    var referer = (media.credentials && media.credentials.referer) || media.referer || st.chapter.referer || "";
    var headers = mergeMediaHeaders(media, referer);
    var c = media.credentials || {};
    if (c.expiresMs && Number(c.expiresMs) <= Date.now()) return Promise.reject(new Error("播放认证已过期，请重新解析"));
    if (media.cencKey || media.hlsKey) return Promise.reject(new Error("此线路需要当前内核尚未支持的专用媒体处理，请切换其他线路"));
    var isPluginProxy = !!(App.proxyBase && url.indexOf(App.proxyBase + "/proxy") === 0) || /^https?:\/\/(127\.0\.0\.1|localhost):\d+\/proxy[?\/]/i.test(url);
    if (isPluginProxy) {
      var innerUrl = unwrapPluginProxyUrl(url);
      if (innerUrl) {
        media._unwrappedFromProxy = url;
        url = innerUrl;
      } else {
        return Promise.resolve({ url: url, hls: isHls(media), mime: media.mimeType || "video/mp4", meter: null, pluginProxy: true });
      }
    }
    return call("proxy.prepare", { url: url, referer: referer, headers: headers, playlist: media.playlist || "", hls: isHls(media), measure: true });
  }
  function sniffStreamKind(playUrl) {
    if (!playUrl || !/^https?:\/\//i.test(playUrl)) return Promise.resolve("");
    if (/\.(mp4|m4v|webm)(\?|#|$)/i.test(playUrl) && playUrl.indexOf("/p") === -1) return Promise.resolve("");
    return new Promise(function (resolve) {
      var done = false, timer = null, ctrl = null;
      function finish(v) { if (done) return; done = true; clearTimeout(timer); try { if (ctrl) ctrl.abort(); } catch (_) {} resolve(v || ""); }
      try {
        if (typeof AbortController !== "undefined") ctrl = new AbortController();
        timer = setTimeout(function () { finish(""); }, 2200);
        fetch(playUrl, { headers: { Range: "bytes=0-511" }, signal: ctrl ? ctrl.signal : undefined }).then(function (res) {
          if (!res || !res.body || !res.body.getReader) { if (res) res.body && res.body.cancel && res.body.cancel(); finish(""); return; }
          var reader = res.body.getReader();
          return reader.read().then(function (r) {
            try { reader.cancel(); } catch (_) {}
            if (!r || !r.value || !r.value.length) { finish(""); return; }
            var b = r.value;
            var head = "";
            for (var i = 0; i < Math.min(b.length, 256); i++) head += String.fromCharCode(b[i]);
            var txt = head.replace(/^﻿/, "").replace(/^\s+/, "");
            if (txt.indexOf("#EXTM3U") === 0) { finish("hls"); return; }
            if (/^<(MPD|\?xml)/i.test(txt) && txt.indexOf("MPD") > -1) { finish("dash"); return; }
            if (b[0] === 0x46 && b[1] === 0x4C && b[2] === 0x56) { finish("flv"); return; }
            if (b[0] === 0x47 && b.length >= 189 && b[188] === 0x47) { finish("mpegts"); return; }
            finish("");
          }).catch(function () { finish(""); });
        }).catch(function () { finish(""); });
      } catch (_) { finish(""); }
    });
  }
  function isHls(media) { return !!(media.playlist || media.hls === true || /hls|mpegurl/i.test(media.type || media.mimeType || "") || /\.(m3u8|hls)([?#]|$)/i.test(media.url || "")); }
  function variantsOf(media) {
    var base = Object.assign({}, media); delete base.variants;
    var variants = Array.isArray(media.variants) && media.variants.length ? media.variants : [base];
    return variants.map(function (item) {
      var v = typeof item === "string" ? {url:item} : item;
      if (!v || !v.url) return null;
      var same = v.url === base.url;
      var inherited = {referer:base.referer, userAgent:base.userAgent};
      try { if (new URL(v.url).origin === new URL(base.url).origin) { inherited.headers = base.headers; inherited.cookie = base.cookie; inherited.credentials = base.credentials; } } catch (_) {}
      if (same) inherited = base;
      var result = Object.assign({}, inherited, v);
      result.headers = Object.assign({}, inherited.headers || {}, v.headers || {});
      if (inherited.credentials || v.credentials) result.credentials = Object.assign({}, inherited.credentials || {}, v.credentials || {});
      return result;
    }).filter(Boolean).filter(function (v, i, all) { return all.findIndex(function (x) { return x.url === v.url; }) === i; }).sort(function (a,b) { return (Number(b.quality)||0)-(Number(a.quality)||0); });
  }

  function restoreWebAfterFallback(message){
    if(!st.fallbackNativeActive||st.destroyed||!st.variants[st.lineIndex])return false;
    st.fallbackNativeActive=false;
    var position=Math.max(Number(video.currentTime)||0,st.fallbackPosition||0);
    st._resume={position:position};st.resumeApplied=false;
    toast("原生内核切换失败，已返回 WebView："+message);
    attach(st.variants[st.lineIndex],true,"web");return true;
  }
  function attach(media, keepTime, overrideEngine) {
    dropSample=null;dropStreak=0;
    st._mpvRetriedMediaUrl = null;
    if (shouldAutoMpv(media, overrideEngine)) {
      var resume0 = keepTime ? video.currentTime : 0;
      playWithMpv(media, resume0).then(function (okMpv) {
        if (!okMpv && !st.destroyed) attach(media, keepTime, "web");
      });
      return;
    }
    var resumeAt = keepTime ? video.currentTime : 0;
    if (keepTime && st._resume && (!resumeAt||overrideEngine==="web")) resumeAt = Math.max(resumeAt,st._resume.position || 0);
    st.fallbackNativeActive=overrideEngine==="exo";
    if(st.fallbackNativeActive){st.webFallback=true;st.fallbackPosition=resumeAt;}
    var attachId = ++st.attachId;st.meter=null;bufferRate=null;bufferRateAt=0;
    st.mediaReady = false; st.transitioning=true;resetPreview();if(st.gl)st.gl.stop();wrap.classList.remove("gl-active","soft-active");
    st.lastMediaProgress=Date.now();st.lastMediaPosition=null;setMediaKind(media.offline&&!media.watchRemote?"video":media.live===true||media.isLive===true?"live":"unknown");
    st.originalUrl = media.url.indexOf("//") === 0 ? "https:" + media.url : media.url;
    clearTimeout(st.loadTimeout);
    st.loadTimeout = setTimeout(function startupCheck() {
      if(st.destroyed||attachId!==st.attachId||st.mediaReady)return;
      if((native&&(winNat?winNat.gotFirstFrame:(nativeState.playing||nativeState.state===3)))||(!native&&!winNat&&video.readyState>=2&&video.currentTime>0)){confirmPlayback();if(!winNat)setLoading(false);return;}
      if(!restoreWebAfterFallback("播放连接超时"))failLine("播放连接超时");
    },st.mediaKind==="live"?60000:40000);
    $("p-error").classList.remove("show");
    if (keepTime && resumeAt > 0 && st.mediaKind!=="live") { st._resume = {position:resumeAt}; st.resumeApplied = false; }
    hideWinKernelOverlay(); closeNative(); video.pause();
    closeExternal();if (st.hls) { st.hls.destroy(); st.hls = null; }
    video.removeAttribute("src");
    video.load();
    setLoading(true);
    closeExternal().then(function(){if(st.destroyed||attachId!==st.attachId)throw Error("播放请求已取消");return mediaUrl(media);}).then(async function (prepared) {
      var url = prepared.url;
      if (st.destroyed || attachId !== st.attachId) return;
      var _mpegKind = /\.flv([?#]|$)/i.test(url) || /^(flv|x-flv)$/i.test(media.type || "") ? "flv" : "";
      if (!prepared.hls && !isHls(media) && !dashMedia(media)) {
        var _sk = await sniffStreamKind(url);
        if (st.destroyed || attachId !== st.attachId) return;
        if (_sk === "hls") { prepared.hls = true; media.hls = true; }
        else if (_sk === "dash") { media.type = "dash"; media.mimeType = "application/dash+xml"; }
        else if (_sk === "flv" || _sk === "mpegts") _mpegKind = _sk;
      }
      if(media.type==="hls"&&!dashMedia(media))prepared.hls=true;
      st.url = url;st.meter=prepared.meter||null;st.preparedHls=!!prepared.hls; st.transitioning=false;
      if(isWinDesktop()&&desktop&&overrideEngine!=="web"&&overrideEngine!=="webDefault"&&overrideEngine!=="mpv"&&WindowsKernel.selection()!=="web"){
        var winStartPos = 0;
        if (keepTime && resumeAt > 0) winStartPos = resumeAt;
        else if (st._resume && !st._resume.completed && st._resume.position > 0) winStartPos = st._resume.position;
        if (winStartPos > 0) { st._resume = null; st.resumeApplied = true; }
        var winStarted = await tryWinNativeChain(media, url, winStartPos, attachId);
        if (st.destroyed || attachId !== st.attachId) return;
        if (winStarted) return;
      }
      var isDashPre=dashMedia(media);
      var engine=overrideEngine||preferredPlayerEngine();var local=!!(media.offline&&!media.watchRemote&&!prepared.partial);
      if(!desktop&&isDashPre&&overrideEngine!=="web"&&overrideEngine!=="webDefault")engine="exo";
      document.body.classList.toggle("android-web-video",!desktop&&engine==="web");
      if(!desktop&&(engine==="exo"||engine==="ijk")){
        native=true;nativeState={paused:false,rate:st.mediaKind==="live"?1:st.speed};nativeGeneration=Date.now()*1000+attachId;
        document.body.classList.add("native-video");document.documentElement.classList.add("native-video");resizeCanvases();
        nativeCommand("open",Object.assign(nativeRect(),{url:url,hls:prepared.hls,dash:isDashPre,decoder:preferredDecoderMode(),generation:nativeGeneration,engine:engine,renderView:preferredRenderView(),ijkCache:engine==="ijk"&&!local&&!prepared.hls&&preferredIjkCache()})).catch(function(e){if(!st.destroyed&&attachId===st.attachId){if(!restoreWebAfterFallback(e.message)){closeNative();failLine(e.message);}}});
        return;
      }
      var selected=desktop&&overrideEngine!=="webDefault"?WindowsKernel.selection():"default", isDash=dashMedia(media), HlsCtor=WindowsKernel.builtin();
      function stillCurrent(){return !st.destroyed&&attachId===st.attachId;}
      function defaultFallback(message){if(!stillCurrent())return;if(selected!=="default"&&!isDash){toast("所选内核未能播放，已临时返回默认 WebView："+message);attach(media,true,"webDefault");}else failLine(message);}
      if((selected==="hls"&&prepared.hls)||(selected==="dash"&&isDash)||(selected==="shaka"&&(isDash||prepared.hls))){
        try{
          var lib=await WindowsKernel.load(selected);if(!stillCurrent())return;
          if(selected==="hls"){if(!lib.isSupported())throw Error("WebView 不支持此 HLS 内核");HlsCtor=lib;}
          else if(selected==="shaka"){
            lib.polyfill.installAll();if(!lib.Player.isBrowserSupported())throw Error("WebView 不支持 Shaka");
            var shakaPlayer=new lib.Player();st.externalEngine={destroy:function(){return shakaPlayer.destroy();}};
            await shakaPlayer.attach(video);if(!stillCurrent())return;
            var net=shakaPlayer.getNetworkingEngine();if(net)net.registerRequestFilter(function(_,r){r.uris=r.uris.map(function(u){return proxyEngineUrl(u,media);});});
            shakaPlayer.addEventListener("error",function(e){if(stillCurrent()&&e.detail&&e.detail.severity===2)defaultFallback("Shaka 错误 "+e.detail.code);});
            await shakaPlayer.load(isDash?media.url:url,undefined,isDash?"application/dash+xml":"application/x-mpegurl");if(!stillCurrent())return;setMediaKind(shakaPlayer.isLive()?"live":"video");video.play().catch(function(){});return;
          }else{
            var dash=lib.MediaPlayer().create();st.externalEngine={destroy:function(){dash.reset();}};
            if(typeof dash.addRequestInterceptor==="function")dash.addRequestInterceptor(function(r){r.url=proxyEngineUrl(r.url,media);return Promise.resolve(r);});
            else dash.extend("RequestModifier",function(){return {modifyRequestURL:function(u){return proxyEngineUrl(u,media);},modifyRequestHeader:function(x){return x;}};},true);
            var ev=lib.MediaPlayer.events;dash.on(ev.STREAM_INITIALIZED,function(){if(stillCurrent()){setMediaKind(dash.isDynamic()?"live":"video");video.play().catch(function(){});}});dash.on(ev.ERROR,function(e){if(stillCurrent()&&e.error)defaultFallback("DASH 播放失败");});dash.initialize(video,media.url,true);return;
          }
        }catch(e){if(stillCurrent())defaultFallback(e.message||"外部内核启动失败");return;}
      }
      if(isDash){
        try{
          var bDash=await loadBundledDash();if(!stillCurrent())return;
          if(!bDash||!bDash.MediaPlayer)throw Error("DASH 内核未就绪");
          var bPlayer=bDash.MediaPlayer().create();st.externalEngine={destroy:function(){bPlayer.reset();}};
          if(typeof bPlayer.addRequestInterceptor==="function")bPlayer.addRequestInterceptor(function(r){r.url=proxyEngineUrl(r.url,media);return Promise.resolve(r);});
          var bEv=bDash.MediaPlayer.events;
          bPlayer.on(bEv.STREAM_INITIALIZED,function(){if(stillCurrent()){setMediaKind(bPlayer.isDynamic()?"live":"video");video.play().catch(function(){});}});
          bPlayer.on(bEv.ERROR,function(e){if(stillCurrent()&&e.error)defaultFallback("DASH 播放失败");});
          bPlayer.initialize(video,media.url,true);return;
        }catch(be){if(stillCurrent())failLine("DASH 播放失败："+((be&&be.message)||be));return;}
      }
      if (prepared.hls && HlsCtor && HlsCtor.isSupported()) {
        var hls = new HlsCtor({
          startLevel: -1,
          startPosition: prepared.partial?0:-1,
          capLevelToPlayerSize: true,
          capLevelOnFPSDrop: !desktop,
          fpsDroppedMonitoringPeriod: 4000,
          fpsDroppedMonitoringThreshold: 0.18,
          maxBufferLength: !desktop?30:local?75:45,
          maxMaxBufferLength: !desktop?60:local?150:90,
          maxBufferSize: (!desktop?32:local?96:64) * 1024 * 1024,
          backBufferLength: desktop?(local?100:30):12,
          startFragPrefetch:local,
          enableWorker: true,
          xhrSetup: function (xhr) { xhr.withCredentials = false; }
        });
        st.hls = hls;
        var recoveries=0,recoveryTimer=0;
        hls.on(HlsCtor.Events.LEVEL_LOADED,function(_,data){if(stillCurrent()&&data.details)setMediaKind(data.details.live?"live":"video");});
        hls.on(HlsCtor.Events.FRAG_LOADED,function(_,data){if(!stillCurrent())return;recoveries=0;if(st.meter||local||params.cached||st.media&&st.media.offline)return;var s=data.frag&&data.frag.stats;if(s&&s.loading&&s.loading.end>s.loading.start){bufferRate=s.loaded*1000/(s.loading.end-s.loading.start);bufferRateAt=Date.now();updateBuffer();}});
        hls.on(HlsCtor.Events.ERROR,function(_,data){
          if(!stillCurrent()||!data.fatal)return;
          if(data.type===HlsCtor.ErrorTypes.NETWORK_ERROR){
            var live=st.mediaKind==="live",recent=Date.now()-st.lastMediaProgress<45000;
            if(recoveries++<(live?6:2)||(live&&recent)){
              clearTimeout(recoveryTimer);recoveryTimer=setTimeout(function(){if(stillCurrent()&&st.hls===hls)hls.startLoad();},Math.min(5000,500*recoveries));return;
            }
          }else if(data.type===HlsCtor.ErrorTypes.MEDIA_ERROR&&recoveries++<2){hls.recoverMediaError();return;}
          defaultFallback("HLS 播放失败："+(data.details||data.type));
        });
        hls.on(HlsCtor.Events.MANIFEST_PARSED,function(){if(!stillCurrent())return;var play=video.play();if(play&&play.catch)play.catch(function(){});});
        hls.loadSource(url);
        hls.attachMedia(video);
      } else if (_mpegKind && window.mpegts && mpegts.isSupported()) {
        try {
          var mp = window.mpegts.createPlayer({
            type: _mpegKind === "flv" ? "flv" : "mpegts",
            isLive: !!(media.live || media.isLive || st.mediaKind === "live"),
            url: url
          }, {
            enableWorker: true,
            lazyLoadMaxDuration: 30,
            seekType: "range",
            autoCleanupSourceBuffer: true,
            fixAudioTimestampGap: true,
            liveBufferLatencyChasing: true
          });
          st.mpegts = mp;
          var mpRetry = 0;
          mp.on(window.mpegts.Events.ERROR, function (et, ed, ei) {
            if (!stillCurrent() || st.mpegts !== mp) return;
            if (mpRetry++ < 2) {
              setTimeout(function () { if (stillCurrent() && st.mpegts === mp) { try { mp.unload(); mp.load(); } catch (_) {} } }, 900 * mpRetry);
            } else {
              defaultFallback("FLV/TS 流播放失败：" + String((ei && (ei.msg || ei.message)) || ed || et));
            }
          });
          mp.attachMediaElement(video);
          mp.load();
          if (!st._resume || !st._resume.position) { try { video.currentTime = 0; } catch (_) {} }
          var mpPlay = video.play(); if (mpPlay && mpPlay.catch) mpPlay.catch(function () {});
        } catch (mpe) {
          failLine("流内核启动失败：" + (mpe && mpe.message || mpe));
          return;
        }
      } else {
        if (prepared.hls && !video.canPlayType("application/vnd.apple.mpegurl")) { failLine("当前系统不支持 HLS/MSE，请更新 WebView 运行时"); return; }
        video.src = url;
        var play = video.play(); if (play && play.catch) play.catch(function () {});
      }
    }).catch(function (err) { if (!st.destroyed && attachId === st.attachId) failLine(err.message); });
  }

  function attachVariant(i, keepTime, overrideEngine) {
    var v = st.variants[i];
    if (!v) return;
    if (!v.resolvePending) { attach(v, keepTime, overrideEngine); return; }
    var rid = st.requestId;
    setLoading(true);
    toast("正在解析该线路…", 1200);
    call("source.resolve", { source: st.source, dramaId: st.drama.id, dramaTitle: st.drama.title || st.drama.name || "", index: st.index + 1, chapter: st.chapter, lineIndex: (v.srcLineIndex != null ? v.srcLineIndex : i), clientRequestId: rid, clientSessionId: st.sessionId })
      .then(function (r) {
        if (st.destroyed || rid !== st.requestId) return;
        var nv = (r && r.variant) || r;
        if (!nv || !nv.url) throw new Error("未解析到播放地址");
        nv.resolvePending = false;
        if (nv.srcLineIndex == null) nv.srcLineIndex = (v.srcLineIndex != null ? v.srcLineIndex : i);
        st.variants[i] = nv;
        if (st.media && Array.isArray(st.media.variants)) st.media.variants[i] = nv;
        attach(nv, keepTime, overrideEngine);
        renderEpPanel($("ep-embed")); if (st.episodeSheetBody) renderEpPanel(st.episodeSheetBody);
        toast("已解析线路 " + (i + 1));
      })
      .catch(function (e) {
        if (st.destroyed || rid !== st.requestId) return;
        setLoading(false);
        if (e && e.loginRequired) {
          st.waitingLogin = true; if (e.panKey) st.panLoginKey = e.panKey;
          showError(e.message || "网盘未登录，请先扫码登录");
        } else {
          failLine("线路解析失败：" + (e && e.message ? e.message : "请切换其他线路"));
        }
      });
  }

  function loadEpisode() {
    st._lastResolvePanKey = ""; st._resolvedPanKeyFromEvent = "";
    stopMpvPlayback(true);
    var requestId = ++st.requestId;
    st.webFallback=false;st.fallbackNativeActive=false;st.webEffectsBypass=false;dropSample=null;dropStreak=0;
    clearTimeout(st.resolveTimeout);
    st.resolveTimeout=setTimeout(function(){if(!st.destroyed&&requestId===st.requestId){++st.requestId;showError("视频解析超时，请重试或切换剧集");}},60000);
    ++st.attachId;
    st.mediaReady = false; st.transitioning=true;setMediaKind("unknown");resetPreview();if(st.gl)st.gl.stop();wrap.classList.remove("gl-active","soft-active"); st.waitingLogin = false; st._resume = null;
    if (st.gl) st.gl.stop(); wrap.classList.remove("gl-active","soft-active");
    closeNative(); video.pause();
    closeExternal();if (st.hls) { st.hls.destroy(); st.hls = null; }
    video.removeAttribute("src"); video.load();
    clearTimeout(st.loadTimeout); st.originalUrl = ""; st.media=null; st.tried = {}; st.variants = []; st.lineIndex = 0; st.waitingLogin = false;
    st.chapter = st.chapters[st.index];
    st.dmRevision=(st.dmRevision||0)+1;st.dmSource="";st.dmOriginal=null;
    if(window.LogVar)LogVar.startForPlayback();
    st.resumeApplied = false;
    st.completed=false;
    st.outroHandled = false;
    title();
    $("ep-embed").__collectionBrowse=st.collectionIndex;$("ep-embed").__seasonBrowse=st.seasonIndex;renderEpPanel($("ep-embed"));
    if(st.episodeSheetBody){st.episodeSheetBody.__collectionBrowse=st.collectionIndex;st.episodeSheetBody.__seasonBrowse=st.seasonIndex;renderEpPanel(st.episodeSheetBody);}
    setLoading(true);
    $("p-error").classList.remove("show");
    dm.setItems([]); st.hasDanmaku = false; updateDmBtn(); if(st.dmListRefresh)st.dmListRefresh();
    var progressPromise = call("progress.get", {key:progressKey()}).catch(function(){return null;});
    var resolvePromise=params.liveMedia?Promise.resolve(Object.assign({},params.liveMedia,{live:true})):resolveEpisodeMedia(st.source,st.drama,st.chapter,st.index,requestId,st.sessionId,params.cached,params.watchMedia,function(){return !st.destroyed&&requestId===st.requestId;},st.preferPan||"");
    resolvePromise.then(function (media) {
      if (st.destroyed || requestId !== st.requestId) return;
      clearTimeout(st.resolveTimeout);
      if (!media) throw new Error("未解析到播放地址");
      st.media = media;
      st.variants = variantsOf(media);
      if (!st.variants.length) throw new Error("未解析到有效播放线路");
      var savedLine = 0;
      return progressPromise.then(function (prog) {
        if (st.destroyed || requestId !== st.requestId) return;
        if (prog && Number.isInteger(prog.lineIndex) && prog.lineIndex >= 0 && prog.lineIndex < st.variants.length) savedLine = prog.lineIndex;
        st.lineIndex = savedLine;
        st._resume = prog && prog.position > 0 ? prog : null;
        attachVariant(st.lineIndex, false);
        renderEpPanel($("ep-embed"));if(st.episodeSheetBody)renderEpPanel(st.episodeSheetBody);
      });
    }).catch(function (e) {
      if (!st.destroyed && requestId === st.requestId) { clearTimeout(st.resolveTimeout);st.waitingLogin = !!e.loginRequired; st._lastResolvePanKey = e.panKey || ""; st._resolvedPanKeyFromEvent = e.panKey || ""; if (e.panKey) st.panLoginKey = e.panKey; showError(e.message); }
    });
  }

  st.retryAfterLogin = function (panKey) { if (!st.destroyed) { if (panKey) { st.preferPan = panKey; st.panLoginKey = panKey; } st.waitingLogin = false; loadEpisode(); } };
  function logvarContext(){
    var d=st.drama||{},chapter=st.chapter||{},n=Number(chapter.currentEpisode);
    return {key:JSON.stringify([st.source||"",d.id||d.title||d.name||""]),title:d.title||d.name||"",episode:Number.isInteger(n)&&n>0?n:st.index+1,single:st.chapters.length===1,label:function(){return st.dmSource||"暂无弹幕";}};
  }
  function openLogvar(){if(st.mediaKind==="live")return;var requestId=st.requestId;LogVar.settingsPanel(logvarContext(),function(){if(!st.destroyed&&st.requestId===requestId){try{Settings.set("danmakuOn",true);dm.setEnabled(true);}catch(_){}loadDanmaku(true);}});}
  function loadDanmaku(force) {
    var requestId = st.requestId;
    if(params.liveMedia||st.mediaKind==="live")return;
    if (!force && st.dmRequest === requestId) return; st.dmRequest = requestId;
    var rev=st.dmRevision=(st.dmRevision||0)+1,ctx=logvarContext();
    function valid(){return !st.destroyed&&st.mediaKind!=="live"&&requestId===st.requestId&&rev===st.dmRevision;}
    function apply(items,label){if(!valid())return;var list=Array.isArray(items)?items:[];dm.setItems(list);st.hasDanmaku=list.length>0;st.dmSource=label;updateDmBtn();if(st.dmListRefresh)st.dmListRefresh();}
    var original=st.dmOriginal!==null&&Array.isArray(st.dmOriginal)?Promise.resolve(st.dmOriginal):call("danmaku.fetch", {
      source: st.source, dramaId: st.drama.id, chapter: st.chapter,
      title: ctx.title, episode: ctx.episode, durationMs: (Number.isFinite(video.duration)?video.duration:0) * 1000
    }).catch(function(){return [];});
    original.then(function(items){if(!valid())return;st.dmOriginal=Array.isArray(items)?items:[];apply(st.dmOriginal,st.dmOriginal.length?"视频源原弹幕":"暂无弹幕");
      if(!window.LogVar)return;
      return Promise.all([call("logvar.settings"),call("logvar.match",{key:ctx.key})]).then(function(v){if(!valid())return;if(!v[0].enabled){if(st.dmOriginal&&st.dmOriginal.length)return;v[0]=Object.assign({},v[0],{enabled:true});}var record=v[1];if(record&&record.mode==="original")return;if(st.dmOriginal.length&&!(record&&record.mode==="matched"))return;
        return call("logvar.status").then(function(s){if(!valid()||(!v[0].remote&&!s.installed))return;return LogVar.matched(ctx,v[0],record);}).then(function(result){if(valid()&&result&&result.items.length)apply(result.items,result.label);else if(valid()&&!st.dmOriginal.length)st.dmSource="未找到可用匹配，请手动选择";});
      });
    }).catch(function(e){if(valid()&&!st.dmOriginal?.length)st.dmSource="匹配失败："+e.message;});
  }

  function switchCollectionEpisode(groupIndex,idx){
    var group=st.collections[groupIndex];if(!group||idx<0||idx>=group.chapters.length)return;
    if(groupIndex===st.collectionIndex){switchEpisode(idx);return;}
    if(window.WatchTogether)WatchTogether.localAction();saveNow();
    st.collectionIndex=groupIndex;st.source=group.source;st.drama=group.drama;st.chapters=group.chapters;st.index=idx;
    st.history=null;st.episodeReversed=false;refreshFav();loadEpisode();showUI();
  }
  function switchEpisode(idx) {
    if(idx<0||idx>=st.chapters.length||idx===st.index)return;
    if(window.WatchTogether)WatchTogether.localAction();
    saveNow();
    st.index = idx;
    loadEpisode();
    showUI();
  }
  function switchLine(i) {
    saveNow();
    st.tried = {}; st.lineIndex = i;
    attachVariant(i, true);
    if (!st.variants[i] || !st.variants[i].resolvePending) toast("已切换线路 " + (i + 1));
    renderEpPanel($("ep-embed")); if (st.episodeSheetBody) renderEpPanel(st.episodeSheetBody);
  }
  function mergeSeasonDetail(res) {
    if (!res || !Array.isArray(res.seasonGroups)) return;
    for (var i = 0; i < res.seasonGroups.length; i++) {
      var g = res.seasonGroups[i]; if (!g || !g.sourceId) continue;
      var hit = null;
      for (var j = 0; j < st.seasonGroups.length; j++) if (String(st.seasonGroups[j].sourceId) === String(g.sourceId)) { hit = st.seasonGroups[j]; break; }
      if (!hit) st.seasonGroups.push(g); else if (g.chapters && g.chapters.length) { hit.chapters = g.chapters; hit.drama = Object.assign({}, hit.drama, g.drama); }
    }
    st.seasonGroups.sort(function (a, b) { return (Number(a.seasonIndex) || 0) - (Number(b.seasonIndex) || 0); });
    for (var k = 0; k < st.seasonGroups.length; k++) if (String(st.seasonGroups[k].sourceId) === String(st.drama.sourceId)) { st.seasonIndex = k; break; }
  }
  function doSwitchToGroup(g, gIdx, idx) {
    var epBoxes = [$("ep-embed"), st.episodeSheetBody];
    for (var ei = 0; ei < epBoxes.length; ei++) if (epBoxes[ei]) epBoxes[ei].__seasonBrowse = gIdx;
    if (gIdx === st.seasonIndex && String((st.drama || {}).sourceId || "") === String((g.drama || {}).sourceId || "")) {
      if (idx !== st.index) switchEpisode(idx); else renderEpPanel($("ep-embed"));
      if (st.episodeSheetBody) renderEpPanel(st.episodeSheetBody);
      return;
    }
    if (window.WatchTogether) WatchTogether.localAction(); saveNow();
    st.seasonIndex = gIdx; st.source = g.source || st.source; st.drama = g.drama || st.drama;
    st.chapters = g.chapters || []; st.index = idx; st.collectionIndex = 0;
    st.history = null; st.episodeReversed = false;
    refreshFav(); loadEpisode(); showUI();
  }
  function switchSeason(gIdx, epIdx) {
    var g = st.seasonGroups[gIdx]; if (!g) return;
    if (g.isReserve) { toast((g.name || '该季') + '尚未上线，可在详情页预约提醒'); return; }
    if (g.chapters && g.chapters.length) { doSwitchToGroup(g, gIdx, Math.max(0, Math.min(epIdx || 0, g.chapters.length - 1))); return; }
    setLoading(true);
    call("source.detail", { source: g.source || st.source, sourceId: g.sourceId || g.drama.sourceId, title: (g.drama && g.drama.title) || "" }).then(function (res) {
      if (st.destroyed) return;
      mergeSeasonDetail(res);
      var ch = (res && res.chapters) || (g.chapters || []);
      if (!ch.length) { setLoading(false); toast("该季暂无可播放剧集"); return; }
      g.chapters = ch; g.drama = Object.assign({}, g.drama, (res && res.drama) || {}, { seasons: (g.drama && g.drama.seasons) || st.drama.seasons });
      var realIdx = 0;
      for (var k = 0; k < st.seasonGroups.length; k++) if (String(st.seasonGroups[k].sourceId) === String(g.sourceId)) { realIdx = k; break; }
      doSwitchToGroup(st.seasonGroups[realIdx], realIdx, Math.max(0, Math.min(epIdx || 0, ch.length - 1)));
    }).catch(function (e) { if (!st.destroyed) { setLoading(false); toast(e.message || "加载分季失败"); } });
  }
  function nextPlayableSeasonIdx() {
    if (!st.seasonGroups || st.seasonGroups.length < 2) return -1;
    var curId = String((st.drama || {}).sourceId || ""), curPos = -1;
    for (var i = 0; i < st.seasonGroups.length; i++) if (String(st.seasonGroups[i].sourceId) === curId) { curPos = i; break; }
    if (curPos < 0) curPos = st.seasonIndex || 0;
    for (var n = curPos + 1; n < st.seasonGroups.length; n++) {
      var g = st.seasonGroups[n];
      if (g.isReserve) continue;
      if ((g.chapters && g.chapters.length) || (g.sourceId && !g.isReserve)) return n;
    }
    return -1;
  }
  function nextEpisode(force) {
    if (st.index < st.chapters.length - 1) switchEpisode(st.index + 1);
    else {
      var ns = nextPlayableSeasonIdx();
      if (ns >= 0) { switchSeason(ns, 0); return; }
      if (st.seasonGroups && st.seasonGroups.length > 1) toast("全部已上线的季均已播放完毕");
      else toast("已经是最后一集");
    }
  }

  /* ---------- video events ---------- */
  video.addEventListener("loadedmetadata", function () {
    if (st.destroyed || st.transitioning || !video.currentSrc || (!native && !st.hls && !video.getAttribute("src"))) return;
    confirmPlayback();
    if(!winNat&&(native?nativeState.state===3:video.readyState>=3))setLoading(false);
    renderProgress();
    video.playbackRate = st.mediaKind==="live"?1:st.boosted ? video.playbackRate : st.speed;
    applyAudio();
    var intro = st.mediaKind==="live"?0:skipCfg("intro");
    if (!st.resumeApplied&&st.mediaKind!=="live") {
      st.resumeApplied = true;
      if (st._resume && !st._resume.completed && st._resume.position < (video.duration || 1) - 1) {
        var pos = st._resume.position;
        if (intro > 0 && pos < intro) pos = intro;
        video.currentTime = pos;
        dm.seek(pos);
        toast("已恢复至 " + fmtTime(pos));
      } else if (intro > 0) {
        video.currentTime = intro;
        dm.seek(intro);
        toast("已跳过片头");
      }
      st._resume = null;
    }
    orientFullscreen();
    resizeCanvases();
    applyGL();
    loadDanmaku();
  });
  video.addEventListener("progress",function(){if(!dragging)renderProgress();});
  video.addEventListener("timeupdate", function () {
    if(st.destroyed||st.transitioning)return;
    var nowPosition=Number(video.currentTime)||0;if(st.lastMediaPosition===null||Math.abs(nowPosition-st.lastMediaPosition)>.05){st.lastMediaPosition=nowPosition;st.lastMediaProgress=Date.now();if(!st.mediaReady&&(native?nativeState.playing:!video.paused&&video.readyState>=2))confirmPlayback();}
    if(!st.mediaReady)return;inferMediaKind();
    if (!dragging) renderProgress();
    updateSkipBtn();
    var outro = st.mediaKind==="live"?0:skipCfg("outro");
    var d = video.duration || 0;
    if (outro > 0 && d > 0 && !st.outroHandled && video.currentTime > d - outro && st.index < st.chapters.length - 1) {
      st.outroHandled = true;
      if (Settings.get("autoNext", true)) { toast("已跳过片尾"); nextEpisode(); return; }
    }
    var now = Date.now();
    if (!video.paused && now - st.saveTick > 5000) { st.saveTick = now; saveNow(); }
  });
  video.addEventListener("play", function(){updatePlayUI();pipState();if(audioGraph)audioGraph.ac.resume().catch(function(){});});
  video.addEventListener("pause", function () { updatePlayUI(); saveNow(); pipState(); });
  video.addEventListener("playing", function () { if(!st.transitioning){confirmPlayback();st.lastMediaProgress=Date.now();setLoading(false);updatePlayUI();pipState();} });
  video.addEventListener("waiting", function () { if(!st.transitioning&&!winNat)setLoading(true); });
  video.addEventListener("canplay", function () { if(!st.transitioning){confirmPlayback();setLoading(false);} });
  video.addEventListener("durationchange",inferMediaKind);
  video.addEventListener("ended", function () {
    if(st.transitioning||!st.mediaReady||st.destroyed||st.mediaKind==="live")return;
    st.completed=!(params.cached&&st.media&&st.media.partial);saveNow();
    if (st.stopAfterEpisode) { toast("定时关闭：本集已播完"); Player.handleBack(); return; }
    if (Settings.get("autoNext", true)) nextEpisode();
    else updatePlayUI();
  });
  video.addEventListener("error", function () {
    if (native || st.transitioning || st.hls || st.mpegts || st.externalEngine || !video.getAttribute("src") || st.destroyed) return;
    var curMedia = st.media || st.variants[st.lineIndex];
    /* Stay in browser <video>; do not auto-open an external MPV overlay window. */
    var msg = "播放失败";
    if (video.error) {
      msg = { 1: "加载被中止", 2: "网络错误", 3: "解码失败", 4: "地址无效或格式不支持" }[video.error.code] || msg;
    }
    failLine(msg + (video.error && video.error.message ? "：" + video.error.message : ""));
  });

  /* ---------- controls ---------- */
  $("p-back").onclick = function () { Player.handleBack(); };
  function goDetail(){
    if(params.liveMedia){Player.handleBack();return;}
    var prev=Router.stack[Router.stack.length-2];
    var source=st.chapter.offlineOriginalSource||st.source,drama=st.chapter.offlineOriginalDrama||st.drama;
    var id=drama.sourceId||String(drama.id||"").replace(new RegExp("^"+source+":"),"");
    if(st.fs)st.toggleFS();Player.destroy();
    if(prev&&prev.page==="detail"&&prev.params.source===source&&String(prev.params.sourceId)===String(id)){Router.back();return;}
    var removed=Router.stack.pop();if(removed&&removed.root)removed.root.__alive=false;
    Router.push("detail",{source:source,sourceId:id,drama:drama});
  }
  function sourceId(){return st.drama.sourceId||String(st.drama.id||"").replace(new RegExp("^"+st.source+":"),"");}
  var fav=false,favBusy=false,favRevision=0;
  function drawFav(){var b=$("p-fav");b.innerHTML=icon(fav?"heart":"heartO");b.classList.toggle("favorited",fav);b.setAttribute("aria-label",fav?"取消收藏":"收藏");b.title=fav?"取消收藏":"收藏";var copy=titleActions.querySelector('[data-control="p-fav"]');if(copy){copy.innerHTML=icon(fav?"heart":"heartO")+'<span>'+(fav?"已收藏":"收藏")+'</span>';copy.classList.toggle("favorited",fav);}}
  function refreshFav(){var rev=++favRevision;fav=false;favBusy=false;drawFav();call("fav.contains",{dramaId:st.drama.id}).then(function(v){if(!st.destroyed&&rev===favRevision){fav=v===true;drawFav();}}).catch(function(){});}
  if(!params.liveMedia)refreshFav();else {$("p-fav").hidden=true;$("p-watch").hidden=true;titleActions.querySelectorAll('[data-control="p-fav"],[data-control="p-watch"],[data-control="p-cache"]').forEach(function(b){b.hidden=true;});}
  function toggleFav(){if(favBusy)return;favBusy=true;var rev=++favRevision;var d=st.drama,next=!fav;var job=next?call("fav.add",{item:{dramaId:d.id,source:st.source,sourceId:sourceId(),title:d.title||d.name,cover:d.cover||d.coverUrl||"",coverReferer:d.coverReferer||d.referer||"",sourceName:d.channelName||st.source,totalEpisode:d.totalEpisode||st.chapters.length}}):call("fav.remove",{ids:[d.id]});job.then(function(){if(rev!==favRevision||st.destroyed)return;fav=next;drawFav();toast(fav?"已收藏":"已取消收藏");}).catch(function(e){toast(e.message);}).finally(function(){if(rev===favRevision)favBusy=false;});}
  $("p-fav").onclick=toggleFav;
  $("p-cache").hidden=!!params.cached||!!params.watchMedia||!!params.liveMedia;$("p-cast").hidden=!!params.watchMedia;$("p-cache").onclick=function(){cacheEpisodeSheet(st.source,st.drama,st.chapters,st.index,st.variants[st.lineIndex]&&{name:st.variants[st.lineIndex].name||"",quality:st.variants[st.lineIndex].quality||0});};
  function infoSheet(){
    if(params.liveMedia){toast(st.drama.title+" · "+(st.drama.channelName||"直播"));return;}
    var b=el('<div class="player-detail-sheet"></div>');var sh=sheet({title:"影视详情",body:b,forceRight:false});
    function draw(d,chapters){b.replaceChildren();var hero=el('<div class="row"><div class="row-cover portrait">'+coverImg(d.cover||d.coverUrl||d.poster,d.coverReferer||d.referer,d.title||d.name)+'</div><div class="row-body"><div class="row-title">'+esc(d.title||d.name||"影视")+'</div><div class="row-sub">'+esc(d.channelName||st.source)+' · '+chapters.length+' 集</div></div></div>');sourceCover(hero.querySelector(".row-cover"),d,st.source);bindTitleCopy(hero.querySelector(".row-title"),d.title||d.name);b.appendChild(hero);var fields=[["分类",d.categoryName||d.category],["上映",d.onlineDate||d.year],["地区",d.region||d.area],["导演",d.director],["演员",d.actors||d.cast],["状态",d.releaseStatus||d.status||d.finishStatus],["标签",d.tags],["热度",d.heat],["评分",d.score],["播放量",d.views],["简介",d.desc||d.intro||d.description]];fields.forEach(function(f){if(f[1]!==undefined&&f[1]!==null&&f[1]!==""){var val=Array.isArray(f[1])?f[1].join("、"):String(f[1]);b.appendChild(el('<div class="ps-section"><div class="ps-label">'+f[0]+'</div><div class="detail-value">'+esc(val)+'</div></div>'));}});var ep=el('<div class="ps-section"><div class="ps-label">剧集</div><div class="tag-cloud"></div></div>');chapters.forEach(function(c,i){var chip=el('<button class="chip">'+esc(c.title||"第 "+(i+1)+" 集")+'</button>');episodeCacheBadge(chip,c.offlineOriginalSource||st.source,c.offlineOriginalDrama||d,c);chip.onclick=function(){var index=st.chapters.findIndex(function(x){return x.id===c.id;});if(index>=0){sh.close();switchEpisode(index);}else{sh.close();goDetail();}};ep.lastChild.appendChild(chip);});b.appendChild(ep);var btn=el('<button class="btn btn-primary btn-block">进入完整详情页</button>');btn.onclick=function(){sh.close();goDetail();};b.appendChild(btn);}
    draw(st.drama,st.chapters);if(params.cached||!st.drama.desc&&!st.drama.intro)call("source.detail",{source:st.source,sourceId:sourceId()}).then(function(r){if(!st.destroyed&&sh.root.isConnected&&r&&r.drama)draw(Object.assign({},st.drama,r.drama),r.chapters||st.chapters);}).catch(function(){});
  }
  $("p-title").onclick=infoSheet;$("p-title").style.cursor="pointer";$("pi-title").onclick=infoSheet;$("pi-title").onkeydown=function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();window.PlayerMenuAnchor=this;infoSheet();}};$("pi-title").style.cursor="pointer";
  $("c-play").onclick = togglePlay;
  $("center-play").onclick = togglePlay;
  $("c-next").onclick = function () { nextEpisode(true); };
  $("c-dm").onclick = function () {
    if(st.mediaKind==="live")return;
    if(!st.hasDanmaku&&window.LogVar){openLogvar();return;}
    var on = !Settings.get("danmakuOn", true);
    Settings.set("danmakuOn", on);
    updateDmBtn();
    dm.setEnabled(on);
    if (on && dm.count() === 0) loadDanmaku();
    toast(on ? "弹幕已开启" : "弹幕已关闭");
  };
  function updateDmBtn() {
    var on = Settings.get("danmakuOn", true);
    $("c-dm").hidden = st.mediaKind==="live";
    
    $("c-dm").classList.toggle("off", !on);
    $("c-dm").textContent = !st.hasDanmaku ? "匹配弹幕" : on ? "弹幕" : "弹幕关";
  }
  updateDmBtn();
  dm.setEnabled(Settings.get("danmakuOn", true));
  dm.start();

  /* ---------- fullscreen ---------- */
  st.toggleFS = function () {
    if(window.WatchTogether)WatchTogether.localAction();
    st.fs = !st.fs;
    ppage.classList.toggle("fs", st.fs);document.body.classList.toggle("fullscreen-player",st.fs);
    stage.classList.toggle("fs-mode", st.fs);
    applyAspect(st.aspect);
    $("c-fs").innerHTML = icon(st.fs ? "fsExit" : "fullscreen");
    if (!desktop) {
      call("device.fullscreen", { on: st.fs }).catch(function () {});
      if(st.fs)orientFullscreen();else{st.orientation=null;ppage.classList.remove("fs-vertical");call("device.orientation",{mode:"portrait"}).catch(function(){});}
    } else {
      call("device.fullscreen", { on: st.fs }).catch(function () {});
      if(st.fs)orientFullscreen();else ppage.classList.remove("fs-vertical");
    }
    refreshExtras();[0,80,250,600].forEach(function(ms){setTimeout(syncWindowLayout,ms);});
    showUI();
  };
  $("c-fs").onclick = function () { st.toggleFS(); };

  /* ---------- more sheet ---------- */
  $("p-more").onclick = function () {
    var body = el("<div></div>");
    function section(label) {
      var s = el('<div class="ps-section"><div class="ps-label">' + label + "</div></div>");
      body.appendChild(s);
      return s;
    }
    function chips(sec, opts, cur, pick) {
      var c = el('<div class="chips"></div>');
      opts.forEach(function (o) {
        var b = el('<button class="chip' + (String(o[0]) === String(cur) ? " active" : "") + '">' + esc(o[1]) + "</button>");
        b.onclick = function () {
          c.querySelectorAll(".chip").forEach(function (x) { x.classList.remove("active"); });
          b.classList.add("active");
          pick(o[0]);
        };
        c.appendChild(b);
      });
      sec.appendChild(c);
    }
    var cacheBtn=el('<button class="btn btn-block">'+icon("grid")+'<span>缓存本集</span></button>');cacheBtn.onclick=function(){call("downloads.add",{source:st.source,drama:st.drama,chapters:[Object.assign({},st.chapter,{currentEpisode:st.chapter.currentEpisode||st.index+1,cachePreferredLine:st.variants[st.lineIndex]&&{name:st.variants[st.lineIndex].name||"",quality:st.variants[st.lineIndex].quality||0}})]}).then(function(r){toast(r.added?"已加入缓存任务":"本集已存在缓存任务");}).catch(function(e){toast(e.message);});};if(!params.cached&&!params.liveMedia)body.appendChild(cacheBtn);
    var detail=el('<button class="btn btn-block">'+icon("list")+'<span>查看影视详情</span></button>'); detail.onclick=function(){closeTopOverlay();goDetail();};if(!params.liveMedia)body.appendChild(detail);
    var copy = el('<button class="btn btn-block">' + icon("link") + "复制当前播放链接</button>");
    copy.onclick = copyLink; body.appendChild(copy);
    var s1 = section("倍速");
    chips(s1, [[0.5, "0.5x"], [0.75, "0.75x"], [1, "1x"], [1.25, "1.25x"], [1.5, "1.5x"], [2, "2x"], [3, "3x"]], st.speed, function (v) { setSpeed(v); });
    var s2 = section("画面比例");
    chips(s2, [["contain", "适应"], ["cover", "填充"], ["fill", "拉伸"], ["169", "16:9"], ["43", "4:3"]], st.aspect, function (v) { applyAspect(v); Settings.set("aspect", v); });
    var s3 = section("定时关闭");
    chips(s3, [[0, "不开启"], [15, "15分钟"], [30, "30分钟"], [60, "60分钟"], [90, "90分钟"], [-1, "播完本集"]], 0, function (v) { setTimer(v); });
    var displaySection=section("全屏与显示");appendPlayerDisplaySettings(displaySection);displaySection.addEventListener("click",function(){refreshExtras();orientFullscreen();});
    var gestureSection=section("手势提示");gestureSection.appendChild(sliderBlock("手势提示不透明度","gestureHudOpacity",72,15,100,1,function(v){return v+"%";}));
    var s4 = section("跳过片头片尾（本部影视）");
    ["intro","outro"].forEach(function(k){var v=skipCfg(k),r=el('<div class="set-slider"><div class="lbl"><span>'+(k==="intro"?"片头":"片尾")+'</span><span class="v">'+v+' 秒</span></div><input type="range" min="0" max="'+Math.max(180,v)+'" step="1" value="'+v+'"></div>');var i=r.querySelector("input");i.oninput=function(){r.querySelector(".v").textContent=i.value+" 秒";};i.onchange=function(){Settings.set(skipKey(k),Number(i.value));updateSkipBtn();};s4.appendChild(r);});
    s4.appendChild(el('<div class="ps-note">仅对当前影视生效，未设置或 0 秒均不跳过。</div>'));
    var s5 = section("内核、渲染与解码");s5.classList.add("decoder-options-v11");
    function applyDecoderPref(fn){fn();saveNow();closeTopOverlay();var m=st.variants[st.lineIndex]||st.media;if(st.media&&m)attach(m,true);else loadEpisode();}
    if(!desktop){
      chips(s5,[["web","WebView"],["exo","原生 ExoPlayer"],["ijk","ijkplayer"]],preferredPlayerEngine(),function(v){applyDecoderPref(function(){Settings.set("playerEngine",v);});});
      s5.appendChild(el('<div class="ps-label" style="margin-top:8px">视频渲染视图</div>'));
      chips(s5,[["texture","TextureView"],["surface","SurfaceView"]],preferredRenderView(),function(v){applyDecoderPref(function(){Settings.set("renderView",v);});});
      s5.appendChild(el('<div class="ps-label" style="margin-top:8px">解码方式</div>'));
      chips(s5,[["auto","自动"],["hardware","硬件解码"],["software","软件解码"]],preferredDecoderMode(),function(v){applyDecoderPref(function(){Settings.set("decoderMode",v);if(preferredPlayerEngine()==="web")Settings.set("playerEngine","exo");});});
      var ijkOn=preferredIjkCache();
      var cacheRow=el('<div class="ps-row"><span class="lbl">ijk 缓存</span></div>');
      var cacheSw=el('<div class="switch'+(ijkOn?" on":"")+'" role="switch" aria-label="ijk 缓存" aria-checked="'+ijkOn+'"></div>');
      cacheSw.onclick=function(){applyDecoderPref(function(){Settings.set("ijkCache",!preferredIjkCache());});};
      cacheRow.appendChild(cacheSw);s5.appendChild(cacheRow);
      s5.appendChild(el('<div class="ps-note">ijkplayer 为轻量裁剪内核（仅 ARM 双 ABI）：自动/硬解使用 MediaCodec，软解使用 FFmpeg；ijk 缓存仅对点播 HTTP 流生效，HLS/直播不缓存，单文件上限 512 MB。TextureView 支持画质滤镜与进度帧预览，SurfaceView 更省电但不支持画质滤镜与进度帧预览。'+(st.webFallback&&native?" 本集因 WebView 持续掉帧已临时使用原生内核。":"")+'</div>'));
    } else {
      if(App.platform==="windows")s5.appendChild(windowsKernelPanel(function(){saveNow();var m=st.variants[st.lineIndex]||st.media;if(m){st.webFallback=false;attach(m,true);}}));else s5.appendChild(el('<div class="ps-note">WebView 系统媒体引擎，自动选择设备支持的解码方式。</div>'));
    }
    var s7 = section("画质增强 · Anime4K");
    {
      var swRow = el('<div class="ps-row"><span class="lbl">启用 Anime4K-lite</span></div>');
      var aOn = Settings.get("anime4k", false);
      var sw = el('<div class="switch' + (aOn ? " on" : "") + '"></div>');
      sw.onclick = function () {
        aOn = !aOn;
        sw.classList.toggle("on", aOn);
        Settings.set("anime4k", aOn);
        applyGL();
        modeRow.style.display = aOn ? "" : "none";
      };
      swRow.appendChild(sw);
      s7.appendChild(swRow);
      var modeRow = el('<div style="display:' + (aOn ? "" : "none") + '"></div>');
      modeRow.appendChild(el('<div class="ps-label" style="margin-top:8px">模式</div>'));
      chips(modeRow, [["A", "Mode A"], ["B", "Mode B"], ["C", "Mode C"]], Settings.get("anime4kMode", "A"), function (v) {
        Settings.set("anime4kMode", v);
        applyGL();
      });
      modeRow.appendChild(el('<div class="ps-label" style="margin-top:8px">档位</div>'));
      chips(modeRow, [[1, "低"], [2, "中"], [3, "高"]], Settings.get("anime4kLevel", 2), function (v) {
        Settings.set("anime4kLevel", v);
        applyGL();
      });
      s7.appendChild(modeRow);
    }
    var effects=section("音效与显示参数");effects.appendChild(effectControls(function(){st.webEffectsBypass=false;applyGL();applyAudio();applyPicture();}, winNat?winNat.kernel:(native?(preferredPlayerEngine()==="ijk"?"ijk":"exo"):preferredPlayerEngine())));
    var s8 = section("弹幕"); s8.classList.add("player-dm-settings");
    var lvBtn=el('<button class="btn btn-block lv-player-entry" aria-label="弹幕配置 / 匹配弹幕"><span class="lv-entry-icon" aria-hidden="true">'+icon("search")+'</span><span class="lv-entry-copy"><strong>弹幕配置 / 匹配弹幕</strong><small>LogVar · 搜索、切换弹幕来源</small></span><span class="lv-entry-arrow" aria-hidden="true">›</span></button>');lvBtn.onclick=openLogvar;s8.appendChild(lvBtn);
    var dmPanel=danmakuPlayerPanel(dm,function(key,value){
      if(key==="danmakuOn"){dm.setEnabled(value);updateDmBtn();if(value&&dm.count()===0)loadDanmaku();}
      else dm.updateOpts();
    });s8.appendChild(dmPanel.root);st.dmListRefresh=dmPanel.refresh;
    var actions=el('<div class="player-actions"></div>');[cacheBtn,detail,copy].forEach(function(n){if(n.parentNode)actions.appendChild(n);});var favBtn=el('<button class="btn btn-block">'+icon("heartO")+'<span>'+(fav?"取消收藏":"收藏影视")+'</span></button>');favBtn.onclick=function(){toggleFav();closeTopOverlay();};if(!params.liveMedia)actions.appendChild(favBtn);var castBtn=el('<button class="btn btn-block">'+icon("monitor")+'<span>DLNA 投屏</span></button>');castBtn.onclick=function(){closeTopOverlay();openCast();};actions.appendChild(castBtn);var allCache=el('<button class="btn btn-block">'+icon("grid")+'<span>选择缓存剧集</span></button>');allCache.onclick=function(){closeTopOverlay();cacheEpisodeSheet(st.source,st.drama,st.chapters,st.index,st.variants[st.lineIndex]&&{name:st.variants[st.lineIndex].name||"",quality:st.variants[st.lineIndex].quality||0});};if(!params.cached&&!params.liveMedia)actions.appendChild(allCache);
    var audio=effects.querySelector(".effect-audio");s7.remove();var qualityNodes=(winNat||desktop||(!native&&preferredPlayerEngine()==="web"))?[s7,effects]:[effects];var groups=[{name:"操作",nodes:[actions]},{name:"播放",nodes:st.mediaKind==="live"?[s2,s3,displaySection,gestureSection]:[s1,s2,s3,displaySection,gestureSection,s4]},{name:"解码",nodes:[s5]},{name:"画质",nodes:qualityNodes},{name:"音效",nodes:[audio]}];if(st.mediaKind!=="live")groups.push({name:"弹幕",nodes:[s8]});else{s1.remove();s4.remove();s8.remove();st.dmListRefresh=null;}var tabs=categoryPanels(body,groups,"操作");
    tabs.addEventListener("click",function(ev){var chip=ev.target&&ev.target.closest?ev.target.closest(".chip"):null;if(chip&&chip.textContent.trim()==="解码"){var p5=body.querySelector(".win-native-panel");if(p5&&p5._kcRefresh)p5._kcRefresh();}});
    var sh = sheet({ title: "播放设置", body: body, menuWidth: desktop ? 780 : undefined, menuHeightRatio: desktop ? .88 : undefined, center: !st.fs && desktop, forceRight: !!st.fs, onClose: function(){if(st.dmListRefresh===dmPanel.refresh)st.dmListRefresh=null;showUI();} });sh.root.classList.add("player-settings-v7","player-settings-v8");sh.root.insertBefore(tabs,sh.body);
    showUI();
  };

  /* ---------- keyboard ---------- */
  var held = null, holdTimer = 0;
  function seekBy(n) { if (st.mediaKind==="live"||!isFinite(video.duration)) return;if(window.WatchTogether)WatchTogether.localAction(); var target=Math.max(0,Math.min(video.duration,video.currentTime+n));showPreview(target);video.currentTime = target; dm.seek(video.currentTime); showUI(); }
  function releaseKey(cancel) { if (!held) return; var h=held; held=null; clearTimeout(holdTimer); if (st.boosted) boostOff(); else if (!cancel && h.tap) seekBy(5); }
  function keyup(e) { if (held && (e.type.startsWith("pointer")?"Mouse"+e.button:(e.code||e.key)) === held.code) { e.preventDefault(); releaseKey(false); } }
  function cancelKeys(){releaseKey(true);}
  function visibility(){if(document.hidden) cancelKeys();}
  if (desktop) { document.addEventListener("keyup",keyup,true); window.addEventListener("blur",cancelKeys); document.addEventListener("visibilitychange",visibility); }
  st.onKey = function (e) {
    if (Shortcut.matches("return",Shortcut.code(e))) { if (st.fs) { e.preventDefault(); st.toggleFS(); return true; } return false; }
    var k=Shortcut.code(e); if (!k) return false;
    var actions=Object.keys(Shortcut.defaults).filter(function(id){return id!=="layoutSelectAll"&&Shortcut.matches(id,k);});
    if (!actions.length) return false;
    e.preventDefault(); e.stopPropagation();
    if (actions.indexOf("boost")>=0 && Settings.get("longPressSpeedOn",true)) {
      if (!held && !e.repeat) { held={code:e.type.startsWith("pointer")?"Mouse"+e.button:(e.code||e.key),tap:actions.indexOf("forward")>=0}; holdTimer=setTimeout(function(){if(held)boostOn();},500); } return true;
    }
    var a=actions[0]; if (e.repeat && ["play","fullscreen","previous","next"].indexOf(a)>=0) return true;
    if(a==="play") {togglePlay();showUI();} else if(a==="fullscreen") st.toggleFS();
    else if(a==="back") seekBy(-5); else if(a==="forward") seekBy(5);
    else if(a==="volumeUp"||a==="volumeDown"){setVolume(st.volume+(a==="volumeUp"?.05:-.05),true,desktop?$("c-volume"):null);}
    else if(a==="previous"&&st.index>0) switchEpisode(st.index-1); else if(a==="next") nextEpisode(true);
    return true;
  };

  function mouseShortcut(e){if(!desktop||e.pointerType==="touch"||e.target.closest("button,input,.p-bar,.sheet,.sheet-mask")||!stage.contains(e.target))return;var k=Shortcut.code(e);if(Shortcut.matches("return",k)){e.preventDefault();e.stopImmediatePropagation();if(st.fs)st.toggleFS();else Player.handleBack();return;}if(st.onKey(e)){e.stopImmediatePropagation();}}
  if(desktop){stage.addEventListener("pointerdown",mouseShortcut,true);document.addEventListener("pointerup",keyup,true);root.addEventListener("contextmenu",function(e){if(!st.destroyed&&!Overlays.length&&e.target.closest(".player-page")&&!e.target.closest("input,textarea")){e.preventDefault();var key=Shortcut.code({type:"pointerdown",button:2,ctrlKey:e.ctrlKey,altKey:e.altKey,shiftKey:e.shiftKey,metaKey:e.metaKey});if(Object.keys(Shortcut.defaults).some(function(id){return id!=="layoutSelectAll"&&Shortcut.matches(id,key);}))return;showUI();window.PlayerMenuAnchor=$("p-more");$("p-more").click();} });}
  /* ---------- destroy ---------- */
  var mediaSessionActions={play:function(){video.play().catch(function(){});},pause:function(){video.pause();},seekbackward:function(e){seekBy(-(e.seekOffset||5));},seekforward:function(e){seekBy(e.seekOffset||5);},seekto:function(e){if(st.mediaKind!=="live"&&isFinite(e.seekTime)&&isFinite(video.duration)){showPreview(e.seekTime);video.currentTime=Math.min(video.duration,Math.max(0,e.seekTime));}},previoustrack:function(){switchEpisode(st.index-1);},nexttrack:function(){nextEpisode(true);}};
  if(desktop&&navigator.mediaSession)Object.keys(mediaSessionActions).forEach(function(k){try{navigator.mediaSession.setActionHandler(k,mediaSessionActions[k]);}catch(_){}});
  st.save = saveNow;
  st.destroy = function () {
    if (st.destroyed) return;
    saveNow();
    st.destroyed = true; if(desktop){document.removeEventListener("pointermove",dmPointer,true);document.documentElement.removeEventListener("pointerleave",dmPointerLeave);window.removeEventListener("blur",dmPointerLeave);} document.removeEventListener("pointerup",keyup,true);window.PlayerMenuAnchor=null; ++st.requestId; ++st.attachId;
    if(desktop&&navigator.mediaSession){Object.keys(mediaSessionActions).forEach(function(k){try{navigator.mediaSession.setActionHandler(k,null);}catch(_){}});try{navigator.mediaSession.metadata=null;navigator.mediaSession.playbackState="none";navigator.mediaSession.setPositionState();}catch(_){}}
    clearTimeout(g.lp); clearTimeout(g.tapTimer); releaseKey(true); boostOff();
    document.removeEventListener("keyup",keyup,true); window.removeEventListener("blur",cancelKeys); document.removeEventListener("visibilitychange",visibility);
    Player.active = false;
    clearInterval(timerInt);clearInterval(bufferTimer);clearInterval(clockTick);hideWinKernelOverlay();
    clearInterval(ambientTick);clearInterval(webPlaybackMonitor);document.body.classList.remove("android-web-video");clearTimeout(st.loadTimeout);clearTimeout(st.resolveTimeout);
    clearTimeout(uiTimer);clearTimeout(levelTimer);clearTimeout(volumeSend);clearTimeout(brightnessSend);resetPreview();
    window.removeEventListener("resize", resizeCanvases);if(sizeObserver)sizeObserver.disconnect();
    Events.map.windowLayout=(Events.map.windowLayout||[]).filter(function(f){return f!==syncWindowLayout;});document.removeEventListener("keydown",desktopActivity,true);document.removeEventListener("pointermove",desktopActivity);document.removeEventListener("pointerdown",desktopActivity);document.removeEventListener("wheel",desktopActivity);
    dm.stop();
    if (st.gl) st.gl.stop();
    clearTimeout(nativeLayoutTimer);nativeLayoutTimer=0;clearTimeout(effectTimer);document.removeEventListener("pointerdown",resumeAudio,true);    closeNative();stopMpvPlayback(true);if(audioGraph){audioGraph.ac.close().catch(function(){});audioGraph=null;}pipState();document.body.classList.remove("pip-view","fullscreen-player");
    Events.map.nativePlayback=(Events.map.nativePlayback||[]).filter(function(f){return f!==nativeEvent;});
    Events.map.pip=(Events.map.pip||[]).filter(function(f){return f!==pipEvent;});
    closeExternal();if (st.hls) { st.hls.destroy(); st.hls = null; }
    video.pause();
    video.removeAttribute("src");
    video.load();
    document.getElementById("dim-layer").style.opacity = "0";
    if (!desktop) {
      call("device.keepScreenOn", { on: false }).catch(function () {});
      call("device.brightness", { reset: true }).catch(function () {});
      if (st.fs) {
        call("device.fullscreen", { on: false }).catch(function () {});
        call("device.orientation", { mode: "portrait" }).catch(function () {});
      } else {
        call("device.orientation", { mode: "portrait" }).catch(function () {});
      }
    } else if (st.fs) {
      call("device.fullscreen", { on: false }).catch(function () {});
    }
  };

  st.watchSnapshot=function(){if(params.cached&&!st.media)return null;var id=String(st.drama.sourceId||st.drama.id||"");if(id.startsWith(st.source+":"))id=id.slice(st.source.length+1);return {source:st.source,dramaId:id,chapterId:String(st.chapter&&st.chapter.id||""),index:params.watchMedia?params.watchIndex:st.index,cacheId:st.media&&!st.media.partial&&(st.media.offlineCacheId||params.cached)?String(st.media.offlineCacheId||st.chapter.offlineCacheId||params.cached):undefined,share:params.watchMedia||undefined,position:Number(video.currentTime)||0,ready:!!st.mediaReady&&!st.transitioning,paused:!!video.paused,speed:st.speed,volume:st.volume,brightness:st.brightness,fs:st.fs};};
  st.watchApply=function(v){if(st.destroyed)return false;var idx=v.chapterId?st.chapters.findIndex(function(c){return String(c.id)===v.chapterId;}):-1;if(idx<0)idx=params.watchMedia?0:v.index;if(idx<0||idx>=st.chapters.length)return false;if(idx!==st.index){switchEpisode(idx);return false;}if(!st.mediaReady||st.transitioning)return false;var p=Math.max(0,Math.min(Number(video.duration)||0,Number(v.position)||0));if(st.mediaKind!=="live"&&Math.abs(video.currentTime-p)>1.2){video.currentTime=p;dm.seek(p);}if(st.mediaKind!=="live"&&Math.abs(st.speed-v.speed)>.01&&v.speed>=.25&&v.speed<=4){st.speed=v.speed;video.playbackRate=v.speed;updateSpeedBtn();}if(Math.abs(st.volume-v.volume)>.015)setVolume(v.volume,false);/* Physical screen brightness remains local to this device. */if(v.paused!==video.paused){if(v.paused)video.pause();else video.play().catch(function(){});}return true;};
  applyAspect(st.aspect);
  resizeCanvases();
  loadEpisode();
  if (Settings.get("autoFullscreen", false) && !desktop) setTimeout(function () { if (!st.fs && !st.destroyed) st.toggleFS(); }, 400);
};

/* Current episode's complete normalized comments, independent of renderer lane drops. */
function danmakuPlayerPanel(dm,onChange){
  var root=el('<div class="dm-player-panel"><div class="dm-subtabs" role="tablist" aria-label="弹幕"><button type="button" role="tab">弹幕设置</button><button type="button" role="tab">弹幕列表</button></div><div class="dm-setting-panel" role="tabpanel"></div><div class="dm-list-panel" role="tabpanel" hidden><div class="searchbar">'+icon("search")+'<input type="search" placeholder="搜索弹幕内容或时间" aria-label="搜索弹幕"></div><div class="dm-list-summary ps-note" aria-live="polite"></div><div class="dm-list-head"><span>时间</span><span>弹幕内容</span></div><div class="dm-list-rows"></div><button type="button" class="btn btn-block dm-list-more">加载更多</button></div></div>');
  var tabs=root.querySelectorAll("[role=tab]"),settings=root.querySelector(".dm-setting-panel"),list=root.querySelector(".dm-list-panel"),input=list.querySelector("input"),rows=list.querySelector(".dm-list-rows"),summary=list.querySelector(".dm-list-summary"),more=list.querySelector(".dm-list-more"),matched=[],shown=0,timer=0;
  settings.appendChild(danmakuControls(onChange));
  function append(){var frag=document.createDocumentFragment(),end=Math.min(shown+150,matched.length);for(;shown<end;shown++){var item=matched[shown],r=el('<div class="dm-list-row"><time></time><span class="dm-list-text"></span></div>');r.firstChild.textContent=fmtTime(item.t);r.lastChild.textContent=item.text;r.lastChild.title=item.text;frag.appendChild(r);}rows.appendChild(frag);more.hidden=shown>=matched.length;more.textContent="加载更多（剩余 "+(matched.length-shown)+" 条）";}
  function refresh(){if(list.hidden)return;var q=input.value.trim().toLocaleLowerCase(),all=dm.getItems();matched=q?all.filter(function(item){return item.text.toLocaleLowerCase().includes(q)||fmtTime(item.t).includes(q);}):all;shown=0;rows.replaceChildren();summary.textContent="共 "+all.length+" 条弹幕"+(q?" · 匹配 "+matched.length+" 条":"");if(!matched.length){rows.textContent=q?"没有匹配的弹幕":"当前视频暂无弹幕";}append();}
  function select(i){tabs.forEach(function(b,j){b.classList.toggle("active",i===j);b.setAttribute("aria-selected",String(i===j));});settings.hidden=i!==0;list.hidden=i!==1;if(i===1)refresh();}
  tabs.forEach(function(b,i){b.onclick=function(){select(i);};});input.oninput=function(){clearTimeout(timer);timer=setTimeout(refresh,80);};more.onclick=append;select(0);return {root:root,refresh:refresh};
}

/* Effects animate the inner glyph only; horizontal movement stays linear. */
var DanmakuEffects=[
  {id:"classic",name:"经典丝滑",desc:"匀速横移，可选轻柔淡入淡出",frames:[[0,0,1,0,.85],[.08,0,1,0,1],[.92,0,1,0,1],[1,0,1,0,.85]]},
  {id:"wave",name:"微风波浪",desc:"轻柔上下起伏",frames:[[0,0,1,0,1],[.25,-3,1,0,1],[.5,0,1,0,1],[.75,3,1,0,1],[1,0,1,0,1]]},
  {id:"breathe",name:"呼吸律动",desc:"细微缩放呼吸",frames:[[0,0,1,0,1],[.5,0,1.06,0,1],[1,0,1,0,1]]},
  {id:"float",name:"星空漂浮",desc:"缓慢浮起再落下",frames:[[0,0,1,0,1],[.5,-4,1.02,0,1],[1,0,1,0,1]]},
  {id:"sway",name:"轻摇摆动",desc:"小幅左右倾斜",frames:[[0,0,1,0,1],[.25,0,1,-3,1],[.5,0,1,0,1],[.75,0,1,3,1],[1,0,1,0,1]]},
  {id:"pop",name:"轻弹登场",desc:"入场轻弹后平稳移动",frames:[[0,2,.86,0,.7],[.08,-2,1.06,0,1],[.16,0,1,0,1],[1,0,1,0,1]]},
  {id:"fade",name:"流光渐隐",desc:"柔和淡入淡出",frames:[[0,0,1,0,.35],[.12,0,1,0,1],[.85,0,1,0,1],[1,0,1,0,.35]]},
  {id:"pulse",name:"星光闪耀",desc:"轻微明暗律动",frames:[[0,0,1,0,1],[.25,0,1.02,0,.72],[.5,0,1,0,1],[.75,0,1.02,0,.72],[1,0,1,0,1]]},
  {id:"glide",name:"云端滑翔",desc:"斜向轻滑入场",frames:[[0,5,.95,-3,.6],[.18,0,1,0,1],[.82,0,1,0,1],[1,-3,.97,2,.8]]},
  {id:"dance",name:"灵动节拍",desc:"轻跳与缩放组合",frames:[[0,0,1,0,1],[.2,-3,1.04,-1,1],[.4,0,1,0,1],[.6,2,.98,1,1],[.8,-2,1.03,0,1],[1,0,1,0,1]]}
];
function danmakuEffect(id){return DanmakuEffects.find(function(e){return e.id===id;})||DanmakuEffects[0];}
function danmakuEffectStrength(id){var all=Settings.get("danmakuEffectStrengths",{}),v=Number(all&&all[id]);return Number.isFinite(v)?Math.max(0,Math.min(1,v)):danmakuDefaultStrength(id);}
function danmakuDefaultStrength(id){return id==="classic"?0:1;}
function danmakuEffectFrames(id,strength){return danmakuEffect(id).frames.map(function(f){return {offset:f[0],transform:"translate3d(0,"+(f[1]*strength)+"px,0) rotate("+(f[3]*strength)+"deg) scale("+(1+(f[2]-1)*strength)+")",opacity:1+(f[4]-1)*strength,easing:"ease-in-out"};});}
function danmakuEffectOptions(onPick){var list=el('<div class="dm-effect-options" role="group" aria-label="弹幕滚动效果动画"></div>');DanmakuEffects.forEach(function(e){var b=el('<button type="button" class="app-menu-option dm-effect-option"><span></span><small></small><i></i></button>');b.dataset.effect=e.id;b.firstChild.textContent=e.name;b.children[1].textContent=e.desc;b.lastChild.textContent="✓";b.onclick=function(){onPick(e.id);};list.appendChild(b);});list.refresh=function(){var id=danmakuEffect(Settings.get("danmakuEffect","classic")).id;list.querySelectorAll("button").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.effect===id));});};list.refresh();return list;}
function danmakuEffectPreview(host,id){if(host.__dmPreview){host.__dmPreview.forEach(function(a){a.cancel();});}host.replaceChildren();var outer=el('<span class="dm-preview-track"><span>弹幕动画 · 丝滑滚动</span></span>');host.appendChild(outer);if(!outer.animate)return;host.__dmPreview=[outer.animate([{transform:"translate3d(0,0,0)"},{transform:"translate3d(-100%,0,0)"}],{duration:4600,iterations:Infinity,easing:"linear"}),outer.firstChild.animate(danmakuEffectFrames(id,danmakuEffectStrength(id)),{duration:4600,iterations:Infinity,easing:"linear"})];}

/* ================= DANMAKU ENGINE ================= */
function DanmakuEngine(canvas, video, isAdvancing) {
  var ctx=canvas.getContext("2d"), items=[], layout=[], enabled=true, running=false, raf=0;
  var W=0,H=0,DPR=1,opts={},lastDraw=-1,needsDraw=true,buildTimer=0,generation=0;
  var clockTime=NaN,clockStamp=0,clockRaw=NaN,clockMoving=false,waiting=false,hadPixels=false;
  var sprites=new Map(),spriteBytes=0,spriteGeneration=0,MAX_SPRITE_BYTES=24*1024*1024,MAX_SPRITES=512;
  var layer=null,activeNodes=new Map(),held=new Map(),selected=null,hovered=null,selectionClose=null,selectionArea=null,frameDue=0,lastCap=-1,frameSerial=0,lastMaintenance=-Infinity;
  // Both WebView2 and Android WebView use the compositor when attached to the player.
  if(canvas.isConnected){layer=document.createElement('div');layer.className='danmaku-compositor';canvas.after(layer);canvas.style.visibility='hidden';}
  function freeze(e){var n=activeNodes.get(e);if(!n)return false;var h=held.get(e);if(h&&h.frozen)return true;var anim=n.__dmAnimation,dt=anim?Number(anim.currentTime)/1000:n.__dt;if(!Number.isFinite(dt))return false;held.set(e,{dt:dt,frozen:true,delay:0});if(anim)anim.pause();if(n.__effectAnimation)n.__effectAnimation.pause();n.__moving=false;needsDraw=true;return true;}
  function release(e){if(!e)return;var n=activeNodes.get(e),h=held.get(e);if(h){h.delay=(Number.isFinite(clockTime)?clockTime:lastDraw)-e.it.t-h.dt;h.frozen=false;}if(n){n.classList.remove('dm-selected','dm-hovered');n.__moving=false;}needsDraw=true;}
  function hover(e){if(e===hovered||selected)return;if(hovered)release(hovered);hovered=null;if(e&&freeze(e)){hovered=e;activeNodes.get(e).classList.add('dm-hovered');}}
  function releaseSelection(){if(!selected)return;var e=selected;selected=null;selectionClose=null;selectionArea=null;release(e);}
  function dismissSelection(){var close=selectionClose;if(close)close();releaseSelection();}
  function selectionMove(x,y,target){if(!selected||!selectionArea)return;if(target&&target.closest('.dm-hit-menu.open'))return;var a=selectionArea.anchor.getBoundingClientRect(),b=selectionArea.menu.getBoundingClientRect();var inside=function(r,p){return x>=r.left-p&&x<=r.right+p&&y>=r.top-p&&y<=r.bottom+p;};if(inside(a,5)||inside(b,4))return;var gap={left:Math.max(a.left-12,b.left),right:Math.min(a.right+12,b.right),top:Math.min(a.bottom,b.bottom),bottom:Math.max(a.top,b.top)};if(inside(gap,3))return;dismissSelection();}
  function removeNode(n){if(n.__dmAnimation)n.__dmAnimation.cancel();if(n.__effectAnimation)n.__effectAnimation.cancel();n.remove();}
  function clearNodes(){dismissSelection();hover(null);activeNodes.forEach(removeNode);activeNodes.clear();held.clear();}
  function syncLayer(){if(!layer)return;['left','top','width','height','right','bottom'].forEach(function(k){layer.style[k]=canvas.style[k];});layer.style.clipPath=canvas.style.clipPath;layer.style.opacity=opts.opacity;}
  function syncAnimation(anim,target,rate,moving,ts,n,force){
    if(!anim)return;
    if(!moving){if(n.__moving||force||Math.abs(Number(anim.currentTime)-target)>1){anim.pause();anim.currentTime=target;}return;}
    if(!n.__moving||force){anim.currentTime=target;anim.playbackRate=rate;anim.play();return;}
    // A small phase error is corrected by speed, not by a visible position snap.
    if(ts-n.__syncAt>=300){var error=target-Number(anim.currentTime),adjust=Math.max(-.06,Math.min(.06,error/1200));var next=rate*(1+adjust);if(Math.abs(anim.playbackRate-next)>.004){if(anim.updatePlaybackRate)anim.updatePlaybackRate(next);else anim.playbackRate=next;}}
  }
  function renderNode(e,x,y,fixed,now,cap,ts,dt){
    var n=activeNodes.get(e),fresh=!n;
    if(!n){n=document.createElement('span');var text=document.createElement('span');text.className='dm-glyph';text.textContent=e.it.text;n.appendChild(text);n.style.font=e.font;n.style.lineHeight=e.lineH+'px';text.style.color=opts.color?e.it.cssColor:'#ffffff';if(opts.stroke&&opts.strokeWidth>0)text.style.webkitTextStroke=opts.strokeWidth+'px rgba(0,0,0,.75)';text.style.paintOrder='stroke fill';n.className='danmaku-sprite'+(fixed?' fixed':'');n.style.top=y+'px';layer.appendChild(n);activeNodes.set(e,n);}
    n.__seen=frameSerial;n.__dt=dt;
    var duration=(fixed?4:e.travel)*1000,target=Math.max(0,Math.min(duration,dt*1000)),rate=Number(video.playbackRate)||1,moving=clockMoving&&!(held.get(e)&&held.get(e).frozen);
    var compositor=!cap&&typeof n.animate==='function',anim=n.__dmAnimation,force=fresh||n.__cap!==cap;n.__cap=cap;
    if(compositor&&!fixed){
      if(!anim){anim=n.animate([{transform:'translate3d('+W+'px,0,0)'},{transform:'translate3d('+(-e.w)+'px,0,0)'}],{duration:duration,fill:'both',easing:'linear'});n.__dmAnimation=anim;anim.pause();force=true;}
      syncAnimation(anim,target,rate,moving,ts,n,force);
    }else{if(anim){anim.cancel();n.__dmAnimation=null;}n.style.transform='translate3d('+x+'px,0,0)';}
    var effectKey=opts.effect+':'+opts.strength,ef=n.__effectAnimation,effectChanged=n.__effectKey!==effectKey;
    if(effectChanged){if(ef)ef.cancel();ef=null;n.__effectAnimation=null;n.__effectKey=effectKey;if(opts.strength>0&&n.firstChild.animate){ef=n.firstChild.animate(danmakuEffectFrames(opts.effect,opts.strength),{duration:duration,fill:'both',easing:'linear'});ef.pause();n.__effectAnimation=ef;}}
    if(ef)syncAnimation(ef,target,rate,compositor&&moving,ts,n,force||effectChanged);
    if(force||!n.__moving||ts-n.__syncAt>=300)n.__syncAt=ts;
    n.__moving=compositor&&moving;
  }
  function hitTest(x,y){if(!enabled||!layer)return null;var box=layer.getBoundingClientRect();if(x<box.left||x>box.right||y<box.top||y>box.top+box.height*opts.area)return null;var entries=Array.from(activeNodes.entries());for(var i=entries.length-1;i>=0;i--){var e=entries[i][0],n=entries[i][1],r=n.firstChild.getBoundingClientRect();if(x>=r.left-3&&x<=r.right+3&&y>=r.top-3&&y<=r.bottom+3)return e;}return null;}
  function openSelection(e,x,y){if(!e||!activeNodes.has(e)||selected)return false;if(hovered&&hovered!==e)hover(null);if(!freeze(e))return false;var n=activeNodes.get(e);hovered=null;selected=e;n.classList.remove('dm-hovered');n.classList.add('dm-selected');var rect=n.firstChild.getBoundingClientRect(),anchor=el('<span class="dm-point-anchor" aria-hidden="true"></span>');Object.assign(anchor.style,{left:Math.max(0,rect.left)+'px',top:rect.top+'px',width:Math.max(1,Math.min(innerWidth,rect.right)-Math.max(0,rect.left))+'px',height:Math.max(1,rect.height)+'px'});document.body.appendChild(anchor);
    var body=el('<div class="dm-hit-actions"></div>'),copy=el('<button type="button" class="app-menu-option">'+icon('copy')+'<span>复制弹幕</span></button>'),change=el('<button type="button" class="app-menu-option">'+icon('settings')+'<span>切换动画效果</span></button>');body.append(copy,change);
    var sub=null,sh=sheet({body:body,menuAnchor:anchor,menuWidth:220,menuGap:26,preferBelow:true,onClose:function(){if(sub){sub.close();sub=null;}anchor.remove();releaseSelection();}});sh.root.classList.add('dm-hit-menu');sh.root.previousElementSibling.classList.add('dm-hit-mask');selectionClose=sh.close;selectionArea={anchor:anchor,menu:sh.root};
    copy.onclick=function(){call('device.copy',{text:e.it.text}).then(function(){toast('已复制弹幕');}).catch(function(err){toast(err.message);});};
    change.onclick=function(){if(sub)return;var options=danmakuEffectOptions(function(id){Settings.set('danmakuEffect',id);updateOptions();options.refresh();if(sub)sub.close();});sub=sheet({title:'切换动画效果',body:options,menuAnchor:change,menuWidth:300,menuGap:16,onClose:function(){sub=null;}});sub.root.classList.add('dm-hit-menu','dm-effect-menu');var mask=sub.root.previousElementSibling;mask.classList.add('dm-hit-mask');mask.addEventListener('click',function(){sh.close();});};return true;
  }
  function resetClock(){clockTime=NaN;clockMoving=false;needsDraw=true;activeNodes.forEach(function(n){if(n.__dmAnimation)n.__dmAnimation.pause();if(n.__effectAnimation)n.__effectAnimation.pause();n.__moving=false;});}
  function seekReset(){clearNodes();resetClock();}
  function stalled(){waiting=true;resetClock();}
  function resumed(){if(waiting){waiting=false;resetClock();}else needsDraw=true;}
  var clockEvents={waiting:stalled,playing:resumed,canplay:resumed,seeking:seekReset,seeked:resetClock,pause:resetClock,ratechange:resetClock,emptied:function(){waiting=false;seekReset();}};
  function mediaClock(ts){
    var raw=Number(video.currentTime)||0,rate=Number(video.playbackRate)||1;
    var moving=!waiting&&!video.paused&&!video.seeking&&(isAdvancing?isAdvancing():true);
    var elapsed=(ts-clockStamp)/1000;
    var mpvMode = !!window.__ymMpvDanmakuSmooth, snapTol = (mpvMode ? 2.2 : 0.6) * Math.max(1, Math.abs(rate));
    if(!moving||!clockMoving||!Number.isFinite(clockTime)||elapsed<0||elapsed>(mpvMode?1.2:.3)||Math.abs(raw-clockRaw)>snapTol||(!mpvMode && Math.abs(raw-clockTime)>.6*Math.max(1,Math.abs(rate)))){clockTime=raw;}
    else {
      // Interpolate across repeated media time samples (e.g. native 250ms ticks).
      // Small corrections are spread across frames rather than snapping the text.
      var predicted=clockTime+elapsed*rate;
      var error=raw-predicted,correction=Math.max(-elapsed*.35,Math.min(elapsed*.35,error*.08));
      clockTime=Math.max(clockTime,Math.min(raw+.28*Math.max(1,rate),predicted+correction));
    }
    clockStamp=ts;clockRaw=raw;clockMoving=moving;
    var duration=Number(video.duration);return Number.isFinite(duration)&&duration>0?Math.min(duration,clockTime):clockTime;
  }
  function clearSprites(){sprites.clear();spriteBytes=0;spriteGeneration++;clearNodes();}
  function spriteKey(e){if(e.spriteGeneration!==spriteGeneration){e.spriteGeneration=spriteGeneration;e.spriteKey=JSON.stringify([e.it.text,e.font,opts.color?e.it.cssColor:"#ffffff",opts.stroke,opts.strokeWidth,DPR]);}return e.spriteKey;}
  function sprite(e){
    var fill=opts.color?e.it.cssColor:"#ffffff",key=spriteKey(e);
    var found=sprites.get(key);if(found){sprites.delete(key);sprites.set(key,found);return found;}
    var pad=Math.ceil((opts.stroke?opts.strokeWidth:0)+3),w=Math.ceil((e.w+pad*2)*DPR),h=Math.ceil((e.lineH+pad*2)*DPR),bytes=w*h*4;
    if(w>8192||h>8192||bytes>MAX_SPRITE_BYTES)return null;
    var image=document.createElement("canvas");image.width=w;image.height=h;var c=image.getContext("2d");
    c.setTransform(DPR,0,0,DPR,0,0);c.font=e.font;c.textBaseline="top";c.lineJoin="round";c.lineWidth=opts.strokeWidth;c.strokeStyle="rgba(0,0,0,.75)";c.fillStyle=fill;
    if(opts.stroke&&opts.strokeWidth>0)c.strokeText(e.it.text,pad,pad);c.fillText(e.it.text,pad,pad);
    while(sprites.size>=MAX_SPRITES||spriteBytes+bytes>MAX_SPRITE_BYTES){var first=sprites.keys().next().value;var old=sprites.get(first);spriteBytes-=old.bytes;sprites.delete(first);}
    found={image:image,pad:pad,w:w/DPR,h:h/DPR,bytes:bytes};sprites.set(key,found);spriteBytes+=bytes;return found;
  }
  var measure=document.createElement("canvas").getContext("2d");
  function num(key,def,min,max){var v=Number(Settings.get(key,def));return Number.isFinite(v)?Math.max(min,Math.min(max,v)):def;}
  function readOpts(){var effect=danmakuEffect(Settings.get("danmakuEffect","classic")).id;return {effect:effect,strength:danmakuEffectStrength(effect),margin:num("danmakuTopMargin",12,0,40),opacity:num("danmakuOpacity",100,0,100)/100,font:num("danmakuFont",22,14,36),weight:num("danmakuWeight",600,100,900),area:danmakuAreaValue(),speed:num("danmakuSpeed",1,.5,2),stroke:Settings.get("danmakuStroke",true),strokeWidth:num("danmakuStrokeWidth",1.5,0,3),color:Settings.get("danmakuColor",true),scroll:Settings.get("danmakuScroll",true),top:Settings.get("danmakuTop",true),bottom:Settings.get("danmakuBottom",false)};}
  function applyClip(){canvas.style.clipPath="inset(0 0 "+((1-opts.area)*100)+"% 0)";syncLayer();}
  opts=readOpts();applyClip();
  function font(o){return o.weight+" "+o.font+"px 'Segoe UI','Microsoft YaHei',sans-serif";}
  function visible(it,o){return it.mode===5?o.top:it.mode===4?o.bottom:o.scroll;}
  // Chunk text measurement and lane placement, cancel stale work when settings change.
  function scheduleLayout(delay){
    var token=++generation;clearTimeout(buildTimer);
    if(!W||!H||!items.length){layout=[];needsDraw=true;return;}
    buildTimer=setTimeout(function(){
      var o=Object.assign({},opts),w=W,h=H*o.area,lineH=o.font+14,rows=Math.max(0,Math.floor((h-o.margin)/lineH)),travel=8/o.speed;
      var free=new Array(rows).fill(null),fixedTop=new Array(rows).fill(0),fixedBottom=new Array(rows).fill(0),next=[],i=0,widths=new Map();
      measure.font=font(o);
      function chunk(){
        if(token!==generation)return;
        var deadline=performance.now()+2;
        while(i<items.length){
          var it=items[i++];if(visible(it,o)&&rows){
            var tw=widths.get(it.text);if(tw===undefined){tw=measure.measureText(it.text).width;if(widths.size<6000)widths.set(it.text,tw);}
            var fixed=it.mode===5||it.mode===4,pool=it.mode===5?fixedTop:it.mode===4?fixedBottom:free,r=pool.findIndex(function(prev){if(fixed)return prev<=it.t;if(!prev)return true;var gap=it.t-prev.t,entry=travel*(prev.w+12)/(w+prev.w);var catchup=travel*(tw+12)/(w+tw);return gap>=Math.max(entry,catchup);});
            if(r>=0){pool[r]=fixed?it.t+4:{t:it.t,w:tw};next.push({it:it,w:tw,row:r,lineH:lineH,travel:travel,font:font(o),areaH:h,margin:o.margin});}
          }
          if(i%32===0&&performance.now()>deadline)break;
        }
        if(i<items.length){buildTimer=setTimeout(chunk,0);return;}
        clearNodes();layout=next;needsDraw=true;buildTimer=0;
      }chunk();
    },delay||0);
  }
  function lowerBound(time){var lo=0,hi=layout.length;while(lo<hi){var m=(lo+hi)>>1;if(layout[m].it.t<time)lo=m+1;else hi=m;}return lo;}
  function draw(ts){
    raf=0;if(!running)return;raf=requestAnimationFrame(draw);
    // No artificial 60fps cap. One render per display vsync, independent of video FPS.
    var cap=softwareFrameRate();if(cap!==lastCap){lastCap=cap;frameDue=ts;needsDraw=true;}
    if(layer&&!cap&&!needsDraw&&ts-lastMaintenance<(isDesktop()?15:40))return;
    if(!needsDraw&&(!enabled||!layout.length)&&!selected)return;
    var now=mediaClock(ts); // Keep the clock independent of the chosen render cap.
    if(cap){if(!needsDraw&&ts+0.25<frameDue)return;var step=1000/cap;if(ts-frameDue>step*4)frameDue=ts;frameDue+=Math.max(1,Math.floor((ts-frameDue+.25)/step)+1)*step;}
    lastMaintenance=ts;frameSerial++;
    if(!needsDraw&&(!enabled||!layout.length||now===lastDraw)&&!selected)return;
    lastDraw=now;var dirty=needsDraw;needsDraw=false;
    if(!layer&&(hadPixels||dirty))ctx.clearRect(0,0,W,H);hadPixels=false;
    if(!enabled||!layout.length||!W){clearNodes();return;}
    var lo=lowerBound(now-17.5),end=lowerBound(now+.000001);
    if(!layer){ctx.globalAlpha=opts.opacity;}
    function paint(e,dt){
      var it=e.it,fixed=it.mode===5||it.mode===4,duration=fixed?4:e.travel;
      if(dt<0||!visible(it,opts))return false;
      if(dt>duration){var node=layer&&!cap&&!fixed&&activeNodes.get(e),animation=node&&node.__dmAnimation;if(!animation||dt>duration+1||Number(animation.currentTime)>=duration*1000-.5)return false;dt=duration;}
      var x=fixed?(W-e.w)/2:W-dt/e.travel*(W+e.w),y=it.mode===4?H*opts.area-(e.row+1)*e.lineH:e.margin+e.row*e.lineH;
      if(y<opts.margin-.01||y+e.lineH>H*opts.area+.01||x+e.w<-.01||x>W+.01)return false;
      if(layer){renderNode(e,x,y,fixed,now,cap,ts,dt);return true;}
      var bitmap=sprite(e);
      if(bitmap)ctx.drawImage(bitmap.image,x-bitmap.pad,y-bitmap.pad,bitmap.w,bitmap.h);
      else {ctx.font=e.font;ctx.textBaseline="top";ctx.lineJoin="round";ctx.strokeStyle="rgba(0,0,0,.75)";ctx.lineWidth=opts.strokeWidth;if(opts.stroke&&opts.strokeWidth>0)ctx.strokeText(it.text,x,y);ctx.fillStyle=opts.color?it.cssColor:"#ffffff";ctx.fillText(it.text,x,y);}
      hadPixels=true;return true;
    }
    for(var i=lo;i<end;i++){var e=layout[i];if(!held.has(e))paint(e,now-e.it.t);}
    if(layer){held.forEach(function(h,e){var dt=h.frozen?h.dt:now-e.it.t-h.delay;if(!paint(e,dt)&&!h.frozen&&now-e.it.t>Math.max(16,e.travel))held.delete(e);});activeNodes.forEach(function(n,e){if(n.__seen!==frameSerial){removeNode(n);activeNodes.delete(e);}});return;}
    // Warm upcoming glyphs with a small budget, never pre-render a whole episode.
    var deadline=performance.now()+1.5;
    for(var j=end;j<layout.length&&j<end+24&&layout[j].it.t<now+.6&&performance.now()<deadline;j++)if(visible(layout[j].it,opts)&&!sprites.has(spriteKey(layout[j])))sprite(layout[j]);
  }
  function color(v){if(typeof v==="string"){var s=v.trim();if(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(s))return s;if(/^0x[0-9a-f]{1,6}$/i.test(s))v=parseInt(s.slice(2),16);else if(/^\d+$/.test(s))v=Number(s);else if(/^[0-9a-f]{6}$/i.test(s))return "#"+s;else return "#ffffff";}return typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=0xffffff?"#"+Math.trunc(v).toString(16).padStart(6,"0"):"#ffffff";}
  function updateOptions(){var prev=opts;opts=readOpts();applyClip();needsDraw=true;if(["font","weight","stroke","strokeWidth","color"].some(function(k){return prev[k]!==opts[k];}))clearSprites();if(["font","weight","area","speed","scroll","top","bottom","margin"].some(function(k){return prev[k]!==opts[k];}))scheduleLayout(100);}
  return {
    resize:function(w,h,dpr){dpr=Math.max(1,Math.min(1.5,dpr||1));w=Math.round(w);h=Math.round(h);syncLayer();if(w===W&&h===H&&dpr===DPR)return;W=w;H=h;DPR=dpr;clearSprites();canvas.width=layer?1:Math.round(w*dpr);canvas.height=layer?1:Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);layout=[];needsDraw=true;scheduleLayout(0);},
    setItems:function(list){clearSprites();resetClock();items=(list||[]).filter(function(i){return i&&Number.isFinite(Number(i.t))&&Number(i.t)>=0&&i.text;}).map(function(i){return {t:Number(i.t),text:String(i.text),mode:Number(i.mode)||1,cssColor:color(i.color)};}).sort(function(a,b){return a.t-b.t;});layout=[];needsDraw=true;scheduleLayout(0);},
    count:function(){return items.length;},
    getItems:function(){return items;},
    setEnabled:function(on){enabled=on;if(!on)clearNodes();needsDraw=true;},
    updateOpts:updateOptions,
    hitTest:hitTest,hover:hover,selectionMove:selectionMove,openSelection:openSelection,dismissSelection:dismissSelection,hasSelection:function(){return !!selected;},
    seek:function(){seekReset();},
    start:function(){if(!running){running=true;resetClock();if(video.addEventListener)Object.keys(clockEvents).forEach(function(k){video.addEventListener(k,clockEvents[k]);});raf=requestAnimationFrame(draw);}},
    stop:function(){running=false;++generation;clearTimeout(buildTimer);if(raf)cancelAnimationFrame(raf);raf=0;if(video.removeEventListener)Object.keys(clockEvents).forEach(function(k){video.removeEventListener(k,clockEvents[k]);});clearSprites();if(layer){layer.remove();layer=null;canvas.style.visibility="";}ctx.clearRect(0,0,W,H);hadPixels=false;layout=[];items=[];}
  };
}
Events.on("accountLoggedIn", function (d) { if (Player.active && Player.st && (d.pan || Player.st.source === d.source) && Player.st.retryAfterLogin) Player.st.retryAfterLogin(d && d.pan); });
Events.on("appPaused", function () { if (Player.active && Player.st){if(Player.st.handleAppPause)Player.st.handleAppPause();if(Player.st.suspendBrightness)Player.st.suspendBrightness();if(Player.st.save)Player.st.save();} });
Events.on("appResumed",function(){if(Player.active&&Player.st){if(Player.st.resumeBrightness)Player.st.resumeBrightness();if(Player.st.handleAppResume)Player.st.handleAppResume();}});
document.addEventListener("visibilitychange", function () { if (document.hidden && Player.active && Player.st && Player.st.save) Player.st.save(); });
