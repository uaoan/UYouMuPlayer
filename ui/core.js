/* UMovie core: bridge, router, UI kit */
var App = { platform: "android", info: {}, proxyBase: "", ready: false };
function nativeBridge() {
  if (window.__bridge && typeof window.__bridge.post === "function") return window.__bridge;
  if (typeof window.__nativePost === "function") return {post: function(m,p,i) { window.__nativePost(m,p,i); }};
  return null;
}

/* ---------- events ---------- */
var Events = {
  map: {},
  on: function (name, fn) { (this.map[name] = this.map[name] || []).push(fn); },
  fire: function (name, data) {
    var list = this.map[name] || [];
    for (var i = 0; i < list.length; i++) { try { list[i](data); } catch (e) { console.error(e); } }
  }
};

/* ---------- bridge ---------- */
var Bridge = {
  seq: 0,
  cbs: {},
  call: function (method, params) {
    return new Promise(function (resolve, reject) {
      var id = ++Bridge.seq;
      var timer = setTimeout(function () { delete Bridge.cbs[id]; reject(new Error("请求超时，请重试")); }, /^(app\.info|settings\.all)$/.test(method) ? 12000 : /^(device\.chooseDownloadFolder|kernels\.install)$/.test(method) ? 600000 : /^logvar\./.test(method) ? 150000 : 90000);
      Bridge.cbs[id] = function (res) {
        clearTimeout(timer);
        if (res && res.ok) {
          if (/^(modules\.(installIndex|reinstallIndex|installFiles|installUrl|uninstall|enable|reorder|replaceFiles|update)|device\.importModule)/.test(method)) {
            window.HomeNeedsRefresh = true;
            try { Events.fire("modulesChangedSoft", { method: method }); } catch (_) {}
          }
          resolve(res.data);
        }
        else {
          var err = new Error((res && res.error) || "调用失败");
          if (res && res.loginRequired) {
            err.loginRequired = true;
            var current=window.Player&&Player.st;
            if(method!=="source.search"&&(method!=="source.resolve"||!params||!params.clientRequestId||(current&&!current.destroyed&&current.requestId===params.clientRequestId&&current.sessionId===params.clientSessionId)))Events.fire("loginRequired", { message: err.message, source: (params || {}).source || "" });
          }
          reject(err);
        }
      };
      try {
        var native = nativeBridge();
        if (!native) throw new Error("宿主桥接未就绪");
        native.post(method, JSON.stringify(params || {}), id);
      } catch (e) {
        clearTimeout(timer); delete Bridge.cbs[id];
        reject(new Error("桥接不可用: " + e.message));
      }
    });
  }
};
window.__resolve = function (id, json) {
  var cb = Bridge.cbs[id];
  delete Bridge.cbs[id];
  if (cb) {
    var value;
    try { value = typeof json === "string" ? JSON.parse(json) : json; }
    catch (e) { value = {ok:false,error:"宿主返回无效 JSON: " + e.message}; }
    cb(value);
  }
};
window.__emit = function (event, json) {
  Events.fire(event, JSON.parse(json || "{}"));
};
function call(method, params) { return Bridge.call(method, params); }

/* ---------- settings ---------- */
var Settings = {
  data: {},
  get: function (key, def) {
    var v = this.data[key];
    return v === undefined || v === null ? def : v;
  },
  set: function (key, value) {
    this.data[key] = value;
    if(key==="gestureHudOpacity")applyGestureOpacity();
    call("settings.set", { key: key, value: value }).catch(function () {});
    if(window.WatchTogether)WatchTogether.setting(key,value);
  }
};
function preferredPlayerEngine(){return isDesktop()?"web":Settings.get("playerEngine","exo");}
function preferredDecoderMode(){return Settings.get("decoderMode","auto");}
function preferredRenderView(){return Settings.get("renderView","texture")==="surface"?"surface":"texture";}
function preferredIjkCache(){return Settings.get("ijkCache",false)===true;}
function softwareFrameRate(){var n=Number(Settings.get("softwareFrameRate",0));return [20,30,60,90,120,180,240].includes(n)?n:0;}
var APPEARANCES=[]; /* 内置主题外观已全部移除，仅保留导入/导出与远程下发主题 */
/* Downloaded theme packages installed by the host (themes.list / themes.css). */
function themeCssVar(css,name){var m=String(css||"").match(new RegExp("(?:^|[;{\\s])"+name.replace(/[-]/g,"\\-")+"\\s*:\\s*([^;}{]+)"));var v=m?m[1].trim():"";return /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|[a-z]+)$/i.test(v)&&v.length<=64?v:"";}
var InstalledThemes={
  items:[],loading:null,
  find:function(id){for(var i=0;i<this.items.length;i++)if(this.items[i].id===id)return this.items[i];return null;},
  refresh:function(){
    var self=this;
    if(typeof call!=="function")return Promise.resolve(this.items);
    if(self.loading)return self.loading.then(function(){return self.refresh();});
    self.loading=call("themes.list").catch(function(){return [];}).then(function(list){
      var arr=Array.isArray(list)?list.filter(function(t){return t&&typeof t.id==="string"&&/^[A-Za-z0-9_-]{1,48}$/.test(t.id);}):[];
      return Promise.all(arr.map(function(t){
        return call("themes.css",{id:t.id}).then(function(css){if(typeof css==="string"&&css.trim())applyThemeCss(t.id,css);var item=Object.assign({},t,{palette:{bg:themeCssVar(css,"--bg"),surface:themeCssVar(css,"--surface"),primary:themeCssVar(css,"--primary")}});return item;}).catch(function(){return null;});
      }));
    }).then(function(list){
      var next=(list||[]).filter(Boolean),keep={};
      next.forEach(function(t){keep[t.id]=true;});
      self.items.forEach(function(old){if(!keep[old.id]){var el=document.getElementById("theme-css-"+old.id);if(el)el.remove();}});
      self.items=next;self.loading=null;return self.items;
    },function(){self.loading=null;return self.items;});
    return self.loading;
  }
};
function applyThemeCss(id,css){
  if(!/^[A-Za-z0-9_-]{1,48}$/.test(String(id)))return;
  var el=document.getElementById("theme-css-"+id);
  if(!el){el=document.createElement("style");el.id="theme-css-"+id;el.setAttribute("data-theme",id);document.head.appendChild(el);}
  el.textContent=String(css||"");
  try { if (window.ensurePlayerBgShield) window.ensurePlayerBgShield(); } catch (_) {}
}
function allAppearances(){
  /* 主题库只展示已导入/已下载（含远程下发安装）的主题包，不再列出内置主题。 */
  var out=[],seen={};
  InstalledThemes.items.forEach(function(t){
    if(!t||typeof t.id!=="string"||seen[t.id])return;seen[t.id]=true;
    out.push({id:t.id,name:String(t.name||t.id),desc:String(t.desc||"外部导入主题"),downloaded:true,builtin:false,palette:t.palette||null});
  });
  return out;
}
function appearanceById(id){
  var list=allAppearances();
  for(var i=0;i<list.length;i++)if(list[i].id===id)return list[i];
  return null;
}
function gridLayoutConfig(page){var raw=Settings.get("gridLayout:"+page,{})||{},out={};[["columns",0,16],["width",0,420],["height",0,600],["font",0,28],["lines",0,5]].forEach(function(x){var n=Math.round(Number(raw[x[0]])||0);out[x[0]]=Math.min(x[2],Math.max(x[1],n));});out.mode=raw.mode==="list"?"list":"grid";out.align=["left","center","right"].includes(raw.align)?raw.align:"auto";return out;}
function applyGridLayout(root,page,config){if(!root||!["home","category","search"].includes(page))return;var c=config||gridLayoutConfig(page);root.dataset.gridCustom=(c.mode==="list"||[c.columns,c.width,c.height,c.font,c.lines].some(Boolean))?"yes":"no";root.dataset.gridGeometry=(c.mode!=="list"&&(c.columns||c.width||c.height))?"yes":"no";Object.keys(c).forEach(function(k){root.dataset["grid"+k[0].toUpperCase()+k.slice(1)]=String(c[k]);root.style.setProperty("--grid-"+k,c[k]+(["width","height","font"].includes(k)?"px":""));});if(root.__checkPagination)root.__checkPagination();}
function applyGestureOpacity(){var v=Number(Settings.get("gestureHudOpacity",72));if(!Number.isFinite(v))v=72;document.documentElement.style.setProperty("--gesture-hud-opacity",String(Math.max(15,Math.min(100,v))/100));}
function applyStatusInset(top) {
  if (isDesktop()) return;
  var px = Math.max(0, Number(top) || 0);
  document.documentElement.style.setProperty("--safe-t", px + "px");
  document.body.classList.add("immersive-status");
}
function applyTheme() {
  applyGestureOpacity();
  try { if (!Settings.get("videoPlatformSkinVer", 0)) { Settings.set("theme", "light"); Settings.set("videoPlatformSkinVer", 1); } } catch (_) {}
  var t = Settings.get("theme", "light");
  if (t === "system" && window.matchMedia) {
    t = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  document.body.classList.toggle("light", t === "light");
  var appearance=Settings.get("appearance","lumiglass"),list=allAppearances(),extHit=null;
  for(var ei=0;ei<list.length;ei++)if(appearance!=="__default"&&list[ei].id===appearance){extHit=list[ei];break;}
  var design=extHit?appearance:"lumiglass",keep={};
  document.body.dataset.design=design;
  try { if (window.ensurePlayerBgShield && (document.body.classList.contains("native-video") || document.body.classList.contains("fullscreen-player"))) window.ensurePlayerBgShield(); } catch (_) {}
  if(extHit)keep["appearance-"+design]=true;
  Array.prototype.slice.call(document.body.classList).forEach(function(c){if(c.indexOf("appearance-")===0&&!keep[c])document.body.classList.remove(c);});
  Object.keys(keep).forEach(function(c){document.body.classList.add(c);});
  if (App.ready && window.saveHomeSnapshot)saveHomeSnapshot();
  if (App.ready && !isDesktop()) call("device.systemBars",{light:t==="light",background:getComputedStyle(document.body).getPropertyValue("--bg").trim()}).catch(function(){});
  try { var bgVar = (getComputedStyle(document.body).getPropertyValue("--bg") || "").trim(); if (!bgVar || /transparent/i.test(bgVar)) bgVar = t === "light" ? "#f5f6fa" : "#0e1013"; localStorage.setItem("__ymBootBg", bgVar); } catch (_) {}
}

if(window.matchMedia){var systemThemeQuery=window.matchMedia("(prefers-color-scheme: light)");var onSystemThemeChange=function(){if(Settings.get("theme","system")==="system")applyTheme();};if(systemThemeQuery.addEventListener)systemThemeQuery.addEventListener("change",onSystemThemeChange);else if(systemThemeQuery.addListener)systemThemeQuery.addListener(onSystemThemeChange);}

/* ---------- helpers ---------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function fmtTime(sec) {
  if(!Number.isFinite(Number(sec)))return "--:--";
  sec = Math.max(0, Math.floor(sec || 0));
  var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  function p(n) { return n < 10 ? "0" + n : "" + n; }
  return h > 0 ? h + ":" + p(m) + ":" + p(s) : p(m) + ":" + p(s);
}
function fmtAgo(ts) {
  if (!ts) return "";
  var d = new Date(ts), now = new Date();
  var day = function (x) { return x.getFullYear() + "-" + (x.getMonth() + 1) + "-" + x.getDate(); };
  var diff = Math.floor((now - ts) / 86400000);
  if (day(d) === day(now)) return "今天 " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  if (diff <= 1) return "昨天";
  if (diff < 7) return diff + " 天前";
  return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
}
function b64url(s) {
  return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function normalizeImage(url, ref) {
  if (!url) return "";
  if (typeof url === "object") url = url.url || url.address || "";
  url = String(url).trim();
  var atIdx = url.indexOf("@Referer=");
  if (atIdx < 0) atIdx = url.indexOf("@referer=");
  if (atIdx > 0) url = url.slice(0, atIdx).replace(/[?&]$/, "");
  if (/^data:image\//i.test(url)) return url;
  if (url.indexOf("//") === 0) url = "https:" + url;
  try { var u = /^https?:\/\//i.test(url) ? new URL(url) : new URL(url, ref || undefined); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch (_) { return ""; }
}
function rawImageProxy(url, ref, noRef, compat) {
  if (!url || /^data:image\//i.test(url) || !App.proxyBase || url.indexOf(App.proxyBase + "/") === 0) return url;
  if (!ref && !noRef) { try { ref = /doubanio\.com/.test(url) ? "https://movie.douban.com/" : new URL(url).origin + "/"; } catch (_) {} }
  var out = App.proxyBase + "/p?t=" + encodeURIComponent(App.info.proxyToken || "") + "&img=1&u=" + b64url(url);
  if (ref && !noRef) out += "&r=" + b64url(ref);
  if(compat && App.platform==="android")out += "&posterCompat="+compat;
  return out;
}
// Preserve the original relay URL and its referer. Never discard a working relay.
function imageCandidates(url, ref, noRef) {
  url=normalizeImage(url,ref);if(!url)return [];
  var original=rawImageProxy(url,ref,noRef),choices=[original];
  try {var relay=new URL(url);if(["127.0.0.1","localhost"].includes(relay.hostname)&&relay.port==="7788"&&relay.pathname==="/img"){
    var r=relay.searchParams.get("r")||ref,u=normalizeImage(relay.searchParams.get("u"),r);
    if(u&&/^https?:/.test(u)&&!["localhost","127.0.0.1","[::1]"].includes(new URL(u).hostname)){
      var direct=rawImageProxy(u,r,false),without=rawImageProxy(u,"",true);
      var relayWithout=rawImageProxy(url,"",true);
      if(App.platform==="android" && App.proxyBase){
        // Windows' direct fallback is the normal proxy path, not the strict Android decoder.
        // A legacy loopback relay is local to its own machine; never assume it is running on Android.
        choices=[direct,without,rawImageProxy(u,r,false,2)+"&nativePoster=1"];
      }else choices=App.platform==="windows"?[original,relayWithout,direct,without]:[direct,original,relayWithout,without];
    }
  }else {choices.push(rawImageProxy(url,"",true));if(App.platform==="android"&&App.proxyBase&&!/^data:|^blob:/i.test(url)&&url.indexOf(App.proxyBase+"/")!==0)choices.push(rawImageProxy(url,ref,false,2)+"&nativePoster=1");}}catch(_){}
  return Array.from(new Set(choices.filter(Boolean)));
}
function px(url,ref,noRef){return imageCandidates(url,ref,noRef)[0]||"";}
function imageRetryAttr(url,ref){return esc(JSON.stringify(imageCandidates(url,ref).slice(1)));}
function imageLoaded(img){if(!img.naturalWidth)return;img.style.display="";var placeholder=img.parentElement&&img.parentElement.querySelector(".no-cover");if(placeholder)placeholder.hidden=true;}
function imageFailed(img) {
  var retry=img.getAttribute("data-retry"),queue=[];
  if(retry){try{queue=JSON.parse(retry);if(!Array.isArray(queue))queue=[retry];}catch(_){queue=[retry];}}
  var next=queue.shift();if(next){img.setAttribute("data-retry",JSON.stringify(queue));img.style.display="";img.src=next;}
  else {img.removeAttribute("data-retry");img.style.display="none";var placeholder=img.parentElement&&img.parentElement.querySelector(".no-cover");if(placeholder)placeholder.hidden=false;}
}
function debounce(fn, ms) {
  var t = null;
  return function () {
    var args = arguments, self = this;
    clearTimeout(t);
    t = setTimeout(function () { fn.apply(self, args); }, ms);
  };
}
function el(html) {
  var d = document.createElement("div");
  d.innerHTML = html.trim();
  return d.firstChild;
}
function isDesktop() { return /^(windows|linux|desktop|macos)$/i.test(App.platform); }
function wideScreen() { return window.innerWidth >= 860; }

/* ---------- icons ---------- */
var ICONS = {
  "download": "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  "cloud": "M7 18h10a4.2 4.2 0 0 0 .8-8.3A6.2 6.2 0 0 0 5.8 8.7 4.7 4.7 0 0 0 7 18z",
  "copy": "M8 8h12v13H8zM16 8V3H3v13h5",
  "home": "M3 11 12 3l9 8M5 10v11h5v-7h4v7h5V10",
  "history": "M4 8a9 9 0 1 1-1 8M3 3v6h6m3-3v6l4 2",
  "heart": "M12 20 4 12C-1 5 8 1 12 7c4-6 13-2 8 5z",
  "heartO": "M12 20 4 12C-1 5 8 1 12 7c4-6 13-2 8 5z",
  "settings": "M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  "search": "M15.8 15.8 21 21M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z",
  "back": "M20 12H4m7-7-7 7 7 7",
  "play": "M8 4 20 12 8 20z",
  "pause": "M8 5v14m8-14v14",
  "next": "M5 5 15 12 5 19zM19 5v14",
  "people": "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10v-2c0-7 14-7 14 0v2zM16 4a3.5 3.5 0 0 1 0 7m2 3c3 0 4 2 4 5v2",
  "monitor": "M3 4h18v13H3zM12 17v4m-5 0h10",
  "fullscreen": "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  "fsExit": "M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3",
  "list": "M8 5h13M8 12h13M8 19h13M3 5h1m-1 7h1m-1 7h1",
  "aspect": "M2 5h20v14H2zM5 11V8h4m6 8h4v-3",
  "timer": "M9 2h6m-3 4v6l3 2M19 5l2 2M21 14a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  "danmaku": "M3 4h18v13H9l-6 4zM6 8h8m-4 4h8",
  "more": "M5 12h.1m6.9 0h.1m6.9 0h.1",
  "close": "M5 5l14 14M19 5 5 19",
  "chevDown": "M5 9l7 7 7-7",
  "chevRight": "M9 5l7 7-7 7",
  "plus": "M12 4v16M4 12h16",
  "edit": "M4 15 16 3l5 5L9 20l-6 1zM13 6l5 5",
  "trash": "M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7",
  "check": "M4 12l5 5L20 6",
  "refresh": "M20 9a8 8 0 1 0 0 7M20 3v6h-6",
  "grid": "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  "film": "M3 4h18v16H3zM7 4v16m10-16v16M3 9h4m-4 6h4m10-6h4m-4 6h4",
  "volume": "M3 9h4l5-5v16l-5-5H3zM15 8q5 4 0 8m3-11q8 7 0 14",
  "brightness": "M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
  "lock": "M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4m-4 4v3",
  "unlock": "M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0m-4 8v3",
  "up": "M5 15l7-7 7 7",
  "down": "M5 9l7 7 7-7",
  "alert": "M12 3 22 21H2zM12 9v5m0 3h.1",
  "update": "M20 8a8 8 0 0 0-14-3M20 3v5h-5M4 16a8 8 0 0 0 14 3M4 21v-5h5",
  "folder": "M3 5h7l2 3h9v12H3z",
  "link": "M10 8H7a4 4 0 0 0 0 8h3m4-8h3a4 4 0 0 1 0 8h-3m-6-4h8",
  "sort": "M3 5h18M3 12h13M3 19h8",
  "speed": "M3 18a10 10 0 1 1 18 0zM12 14l5-6",
  "tv": "M3 6h18v13H3zM8 2l4 4 4-4m-6 16 7-5-7-4z",
  "info": "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 11v6m0-10h.1",
  "tune": "M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6m-5 0v6",
  "spark": "M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z",
  "cpu": "M6 6h12v12H6zM9 9h6v6H9zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4",
  "drag": "M9 5h.1m5.9 0h.1M9 12h.1m5.9 0h.1M9 19h.1m5.9 0h.1",
  "skip": "M5 5 15 12 5 19zM19 5v14",
  "external": "M13 4h7v7m0-7-10 10M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5",
  "rotate": "M7 4h8l5 5v8H7zM3 13V7m0 0 3 3M3 7 6 4m14 13-3 3m3-3-3-3"
};
function icon(name, cls) {
  var aliases={add:"plus",chevUp:"up",menu:"list",chevLeft:"back"};var d=ICONS[name]||ICONS[aliases[name]]||ICONS.info;
  return '<svg data-icon="'+esc(name)+'" class="'+esc(cls||'')+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path class="glyph" d="'+d+'"'+(name==="heart"||name==="play"?' fill="currentColor"':'')+'/></svg>';
}

/* ---------- toast ---------- */
function toast(msg, ms) {
  var root = document.getElementById("toast-root");
  if (!root) return;
  if (root.__hideTimer) { clearTimeout(root.__hideTimer); root.__hideTimer = null; }
  while (root.firstChild) root.removeChild(root.firstChild);
  var text = String(msg == null ? "" : msg);
  var t = el('<div class="toast" role="status">' + esc(text) + "</div>");
  root.appendChild(t);
  root.__hideTimer = setTimeout(function () {
    root.__hideTimer = null;
    t.classList.add("out");
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300);
  }, ms || 2200);
}

/* ---------- overlays ---------- */
var Overlays = [];
function closeTopOverlay(navigateBack) {
  if (Overlays.length === 0) return false;
  var top = Overlays[Overlays.length - 1];
  if (!navigateBack || !top.onBack || !top.onBack()) top();
  return true;
}
function confirmDlg(opts) {
  return new Promise(function (resolve) {
    var mask = el('<div class="dialog-mask"><div class="dialog">' +
      '<div class="dialog-title">' + esc(opts.title || "提示") + "</div>" +
      '<div class="dialog-body">' + (opts.html || esc(opts.body || "")) + "</div>" +
      '<div class="dialog-actions">' +
      '<button class="btn btn-ghost" data-a="cancel">' + esc(opts.cancelText || "取消") + "</button>" +
      '<button class="btn ' + (opts.danger ? "btn-danger" : "btn-primary") + '" data-a="ok">' + esc(opts.okText || "确定") + "</button>" +
      "</div></div></div>");
    document.getElementById("overlay-root").appendChild(mask);
    function done(v) {
      mask.remove();
      Overlays = Overlays.filter(function (f) { return f !== close; });
      resolve(v);
    }
    function close() { done(false); }
    Overlays.push(close);
    mask.querySelector('[data-a="cancel"]').onclick = function () { done(false); };
    mask.querySelector('[data-a="ok"]').onclick = function () { done(true); };
    mask.addEventListener("click", function (e) { if (e.target === mask) done(false); });
  });
}
function inputDlg(opts) {
  return new Promise(function (resolve) {
    var mask = el('<div class="dialog-mask"><div class="dialog">' +
      '<div class="dialog-title">' + esc(opts.title || "输入") + "</div>" +
      '<div class="dialog-body"><input class="text-input" value="' + esc(opts.value || "") + '" placeholder="' + esc(opts.placeholder || "") + '"></div>' +
      '<div class="dialog-actions">' +
      '<button class="btn btn-ghost" data-a="cancel">取消</button>' +
      '<button class="btn btn-primary" data-a="ok">确定</button>' +
      "</div></div></div>");
    document.getElementById("overlay-root").appendChild(mask);
    var input = mask.querySelector("input");
    function done(v) {
      mask.remove();
      Overlays = Overlays.filter(function (f) { return f !== close; });
      resolve(v);
    }
    function close() { done(null); }
    Overlays.push(close);
    mask.querySelector('[data-a="cancel"]').onclick = close;
    mask.querySelector('[data-a="ok"]').onclick = function () { done(input.value); };
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") done(input.value); });
    setTimeout(function () { input.focus(); }, 80);
  });
}
function sheet(opts) {
  var root = document.getElementById("overlay-root");
  var mask = el('<div class="sheet-mask"></div>');
  var playerFS = document.body.classList.contains("fullscreen-player");
  var playerOpen = document.body.classList.contains("player-open") || (window.Player && Player.active);
  var desktopModal=playerOpen&&isDesktop();
  function usable(a){if(!a||!a.isConnected)return false;var r=a.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight;}
  var anchor=opts.unanchored?null:opts.menuAnchor||(desktopModal&&(opts.anchor||window.PlayerMenuAnchor));
  if(desktopModal&&!opts.unanchored&&!opts.menuAnchor&&!usable(anchor))anchor=document.querySelector(".player-stage #p-more");
  var side = opts.menuAnchor ? false : playerOpen ? playerFS&&!desktopModal : (opts.forceRight || (opts.right && wideScreen()));
  var cls = "sheet" + (side ? " right" : "") + ((desktopModal||opts.menuAnchor) ? (anchor?" center player-anchor-v12":" center player-float-v11") : (!playerOpen && !side && opts.center && wideScreen() ? " center" : "")) + (opts.wide ? " sheet-wide" : "");
  var box = el('<div class="' + cls + '">' +
    '<div class="sheet-grip" role="button" tabindex="0" aria-label="向下滑动关闭"><div class="sheet-handle"></div></div>' +
    (opts.title ? '<div class="sheet-title"><span>' + esc(opts.title) + '</span><span class="sp"></span><button class="icon-btn small" data-a="close">' + icon("close") + "</button></div>" : "") +
    '<div class="sheet-body"></div></div>');
  var body = box.querySelector(".sheet-body");
  if (typeof opts.body === "string") body.innerHTML = opts.body;
  else if (opts.body) body.appendChild(opts.body);
  var overlayLevel=Array.from(root.querySelectorAll(".sheet,.sheet-mask")).reduce(function(level,node){return Math.max(level,(Number(node.style.zIndex)||200)+1);},opts.remote?10002:200);
  mask.style.zIndex=overlayLevel;box.style.zIndex=overlayLevel+1;
  root.appendChild(mask);
  root.appendChild(box);
  function placeAnchor(){
    if(!anchor||closed)return;
    if(!usable(anchor)){if(opts.menuAnchor){if(closed===false)close();return;}anchor=document.querySelector(".player-stage #p-more");}
    if(!usable(anchor))return;
    var ar=anchor.getBoundingClientRect(),margin=12,gap=opts.menuGap||10,width=Math.min(opts.menuWidth||440,innerWidth-margin*2);
    var left=Math.max(margin,Math.min(innerWidth-width-margin,ar.left+ar.width/2-width/2));
    var above=ar.top-margin-gap,below=innerHeight-ar.bottom-margin-gap;
    var bottom=opts.preferBelow?below<Math.min(110,above):opts.menuAnchor?above>below:above>=Math.min(240,below)||above>=below;
    var available=Math.max(80,bottom?above:below);
    box.classList.toggle("anchor-below",!bottom);
    box.style.setProperty("--menu-opacity",String(opts.menuAnchor?1:Math.max(.35,Math.min(1,Settings.get("playerMenuOpacity",94)/100))));
    box.style.setProperty("--menu-left",left+"px");box.style.setProperty("--menu-width",width+"px");
    box.style.setProperty("--anchor-edge",(bottom?innerHeight-ar.top+gap:ar.bottom+gap)+"px");
    box.style.setProperty("--menu-max-height",Math.min(innerHeight*(opts.menuHeightRatio||.82),available)+"px");
    box.style.setProperty("--arrow-x",Math.max(14,Math.min(width-14,ar.left+ar.width/2-left))+"px");
  }
  if(opts.menuAnchor)box.classList.add("app-anchor-menu");
  if(anchor){placeAnchor();window.addEventListener("resize",placeAnchor);window.addEventListener("scroll",placeAnchor,true);Events.on("windowLayout",placeAnchor);}
  requestAnimationFrame(function () {
    mask.classList.add("open");
    box.classList.add("open");
  });
  var closed = false;
  function close() {
    if(closed)return; closed=true;
    if(anchor){window.removeEventListener("resize",placeAnchor);window.removeEventListener("scroll",placeAnchor,true);Events.map.windowLayout=(Events.map.windowLayout||[]).filter(function(f){return f!==placeAnchor;});}
    mask.classList.remove("open");
    box.classList.remove("open");
    box.style.transition=""; box.style.transform=""; mask.style.transition=""; mask.style.opacity="";
    Overlays = Overlays.filter(function (f) { return f !== close; });
    setTimeout(function () { mask.remove(); box.remove(); }, 280);
    if (opts.onClose) opts.onClose();
  }
  close.onBack=opts.onBack;
  Overlays.push(close);
  mask.addEventListener("click", close);
  var cb = box.querySelector('[data-a="close"]');
  if (cb) cb.onclick = close;
  var grip=box.querySelector(".sheet-grip"), drag=null;
  function finish(e,cancel){if(!drag||e.pointerId!==drag.id)return;var g=drag;drag=null;box.style.transition="";mask.style.transition="";if(!cancel&&(g.dy>Math.min(120,box.offsetHeight*.23)||(g.dy>35&&g.dy/Math.max(1,performance.now()-g.time)>.65))){close();}else{box.style.transform="";mask.style.opacity="";}}
  grip.addEventListener("pointerdown",function(e){if(anchor||side||box.classList.contains("center")||closed||e.button!==0)return;drag={id:e.pointerId,y:e.clientY,time:performance.now(),dy:0};grip.setPointerCapture(e.pointerId);box.style.transition="none";mask.style.transition="none";e.preventDefault();});
  grip.addEventListener("pointermove",function(e){if(!drag||e.pointerId!==drag.id)return;drag.dy=Math.max(0,e.clientY-drag.y);box.style.transform="translateY("+drag.dy+"px)";mask.style.opacity=String(Math.max(0,1-drag.dy/Math.max(1,box.offsetHeight)));});
  grip.addEventListener("pointerup",function(e){finish(e,false);});grip.addEventListener("pointercancel",function(e){finish(e,true);});grip.addEventListener("lostpointercapture",function(e){finish(e,true);});grip.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();close();}});
  return { close: close, body: body, root: box };
}

/* ---------- ripple ---------- */
document.addEventListener("pointerdown", function (e) {
  var host = e.target.closest ? e.target.closest(".btn,.icon-btn,.tab,.ep-btn,.set-item.clickable,.nav-item,.p-text-btn,.chip") : null;
  if (!host || e.pointerType === "touch" || host.closest(".page,.sheet-body")) return;
  var rect = host.getBoundingClientRect();
  var size = Math.max(rect.width, rect.height);
  var r = document.createElement("span");
  r.className = "ripple";
  r.style.width = r.style.height = size + "px";
  r.style.left = (e.clientX - rect.left - size / 2) + "px";
  r.style.top = (e.clientY - rect.top - size / 2) + "px";
  var pos = getComputedStyle(host).position;
  if (pos === "static") host.style.position = "relative";
  host.style.overflow = "hidden";
  host.appendChild(r);
  setTimeout(function () { r.remove(); }, 550);
}, true);

/* ---------- Android task checkpoint (origin-independent: local proxy port can change) ---------- */
var UiCheckpoint={
  pages:["home","category","live","library","history","favorites","settings","sources","liveSources","downloads","search","detail","playback"],timer:0,
  read:function(){try{var b=nativeBridge();if(App.platform!=="android"||!b||typeof b.readUiCheckpoint!=="function")return null;var v=JSON.parse(b.readUiCheckpoint()||"null");return v&&v.version===1&&Array.isArray(v.stack)?v:null;}catch(_){return null;}},
  save:function(){if(!App.ready||App.platform!=="android"||!Router.current)return;try{var b=nativeBridge();if(!b||typeof b.writeUiCheckpoint!=="function")return;var entries=[];for(var i=0;i<Router.stack.length;i++){var e=Router.stack[i];if(this.pages.indexOf(e.page)<0)break;var root=e.root,params=e.params||{};if(root&&root.__checkpoint)params=Object.assign({},params,root.__checkpoint());entries.push({page:e.page,params:params,scroll:Math.max(0,Math.round(root?(root.__restoreScrollTarget||root.scrollTop):e.scroll||0))});}if(!entries.length)return;var raw=JSON.stringify({version:1,stack:entries.slice(-8)});if(raw.length<=32768)b.writeUiCheckpoint(raw);}catch(_){}},
  later:function(){clearTimeout(this.timer);this.timer=setTimeout(function(){UiCheckpoint.save();},250);},
  restore:function(){var v=this.read();if(!v)return false;var stack=v.stack.filter(function(e){return e&&UiCheckpoint.pages.indexOf(e.page)>=0&&Pages[e.page];}).map(function(e){return {page:e.page,params:e.params&&typeof e.params==="object"?e.params:{},scroll:Math.max(0,Math.min(1000000,Number(e.scroll)||0)),checkpointRestore:true};});if(!stack.length)return false;Router.stack=stack;Router.render(stack[stack.length-1],false);return true;}
};
Events.on("appPaused",function(){UiCheckpoint.save();});
document.addEventListener("visibilitychange",function(){if(document.hidden)UiCheckpoint.save();});
/* ---------- router ---------- */
var Pages = {};
var Router = {
  stack: [],
  current: null,
  push: function (page, params) {
    if (this.current && this.current.root) this.current.scroll = this.current.root.scrollTop;
    var entry = { page: page, params: params || {}, scroll: 0 };
    handleBack._last=0;this.stack.push(entry);
    this.render(entry, true);
  },
  reset: function (page, params) {
    this.stack.forEach(function(e) { if(e.root) e.root.__alive = false; });
    this.stack = [{ page: page, params: params || {}, scroll: 0 }];
    this.render(this.stack[0], true);
    renderNav(page);
  },
  back: function () {
    if(this.current && this.current.root && this.current.root.__handleBack && this.current.root.__handleBack()){animateLocalBack(this.current.root);return true;}
    if (this.stack.length > 1) {
      var removed = this.stack.pop(); if (removed.root) removed.root.__alive = false;
      var entry = this.stack[this.stack.length - 1];
      this.render(entry, false, true);
      renderNav(entry.page);
      return true;
    }
    if(!isDesktop() && this.current && this.current.page==="live"){this.reset("category");return true;}
    if(!isDesktop() && this.current && this.current.page!=="home" && NAV.some(function(n){return n.id===Router.current.page;})){switchMainTab("home",true);return true;}
    return false;
  },
  render: function (entry, forward, restore) {
    var previous = this.current;
    var navPages = { home: 1, category:1, library:1, history: 1, favorites: 1, settings: 1, live: 1 };
    var tabSwitch = !isDesktop() && previous && previous!==entry && navPages[previous.page] && navPages[entry.page];
    var exit = !forward && previous && previous!==entry && previous.root && !isDesktop() && !tabSwitch ? captureRouteExit(previous.root) : null;
    clearBackPreview();
    if (previous && previous.root && previous!==entry) { previous.scroll = previous.root.__restoreScrollTarget||previous.root.scrollTop; if(previous.root.__suspend)previous.root.__suspend(); }
    this.current = entry;
    try {
      if (previous !== entry) {
        if (window.closeAllYmv3ForRoute) window.closeAllYmv3ForRoute();
        if (typeof call === "function") call("device.routeChanged", { page: entry.page }).catch(function () {});
      }
    } catch (_) {}    // Each page owns a distinct DOM root. Late network responses cannot erase another page.
    if (entry.page !== "player" && window.Player && Player.active) Player.destroy();
    // A source install/enable/uninstall marks home dirty even when it happens inside a sheet or subpage.
    /* TVBox home keeps existing DOM/cards; Pages.home.__resume performs a soft refresh without destroying loaded lists. */
    var old = document.getElementById("page");
    var cached = !!(restore && entry.root && entry.root.__alive && entry.page !== "player");
    if (!cached && entry.root) entry.root.__alive = false;
    var root = cached ? entry.root : document.createElement("div"); root.id = "page"; root.classList.add("page");
    root.__alive = true; entry.root = root;
    if (old) old.parentNode.replaceChild(root, old);
    else document.getElementById("main").appendChild(root);
    var fn = Pages[entry.page];
    try {
      if (cached) { if (root.__resume && entry.page!=="downloads") root.__resume(); }
      else {
      if (!fn) throw new Error("页面不存在: " + entry.page);
      if (!App.ready && entry.page !== "settings" && entry.page !== "about" && entry.page !== "playback" && entry.page !== "danmakuSettings") {
        showStartup(root, App.startupError || "正在连接本地宿主…", !!App.startupError);
      } else { fn(root, entry.params, entry); }
      }
    } catch (e) {
      root.innerHTML = ""; root.appendChild(errorView("页面加载失败：" + e.message, function () { Router.render(entry, false); }));
      console.error(e);
    }
    root.style.width = ""; root.style.height = "";
    if (cached && entry.page!=="downloads") { root.scrollTop = entry.scroll || 0; requestAnimationFrame(function () { if (Router.current===entry) { root.scrollTop = entry.scroll || 0; if(root.__syncTop)root.__syncTop(); } }); }
    document.body.classList.toggle("player-open", entry.page === "player"); document.getElementById("tabbar").style.display = (!isDesktop() && entry.page !== "player" && {home:1,category:1,library:1,settings:1}[entry.page]) ? "flex" : "none";
    if(!isDesktop() && App.ready && (entry.page==="player"||(previous&&previous.page==="player")))call("device.playerInsets",{on:entry.page==="player"}).then(function(v){if(Router.current===entry)document.documentElement.style.setProperty("--player-status",(Number(v&&v.top)||0)+"px");}).catch(function(){});
    var _tabRoot = { home:1, category:1, library:1, settings:1 }; document.body.classList.toggle("android-subpage", !_tabRoot[entry.page]); if (_tabRoot[entry.page] && !document.body.classList.contains("player-open")) { var _tb = document.getElementById("tabbar"); if (_tb) _tb.style.display = isDesktop() ? "" : "flex"; } else { var _tb2 = document.getElementById("tabbar"); if (_tb2) _tb2.style.display = "none"; }
    if (navPages[entry.page]) renderNav(entry.page);
    if(!isDesktop() && navPages[entry.page]) bindMainPager(root);
    var oldTop=document.getElementById("back-to-top");if(oldTop)oldTop.hidden=true;
    installScrollTop(root,entry.page);
    if(!exit && !tabSwitch && !isDesktop() && previous && previous!==entry && !matchMedia("(prefers-reduced-motion: reduce)").matches && root.animate){
      root.animate(forward?[{transform:"translateX(12%)",opacity:.65},{transform:"none",opacity:1}]:[{transform:"translateX(-4%)",opacity:.8},{transform:"none",opacity:1}],{duration:220,easing:"cubic-bezier(.2,.75,.2,1)"});
    } else if(!cached && entry.page!=="player" && !tabSwitch)root.classList.add("route-enter-v7");
    if(exit)animateRouteExit(exit,root);
    if(cached && entry.page==="downloads"){root.scrollTop=entry.scroll||0;if(root.__resume)root.__resume();}
    applyGridLayout(root,entry.page);
    if(root.__checkPagination)root.__checkPagination();
    reportLayout(root, entry.page);
    if(window.WatchTogether)WatchTogether.route(entry);
    if(!isDesktop()&&App.ready){
      if(entry.checkpointRestore){entry.checkpointRestore=false;var target=entry.scroll||0;if(target){var until=Date.now()+7000,stopped=false;root.__restoreScrollTarget=target;function stop(){stopped=true;root.__restoreScrollTarget=0;UiCheckpoint.save();}root.addEventListener("touchstart",stop,{once:true,passive:true});(function restoreScroll(){if(stopped||Router.current!==entry)return;root.scrollTop=target;if(root.scrollTop<target-2&&Date.now()<until)setTimeout(restoreScroll,100);else {root.__restoreScrollTarget=0;UiCheckpoint.save();}})();}}
      if(!root.__checkpointBound){root.__checkpointBound=true;root.addEventListener("scroll",function(){UiCheckpoint.later();},{passive:true});}UiCheckpoint.save();
    }
  }
};
function handleBack() {
  if (closeTopOverlay(true)) {handleBack._last=0;return;}
  if (Player.active && Player.handleBack()) {handleBack._last=0;return;}
  if (Router.back()) {handleBack._last=0;return;}
  {
    if(isDesktop())return;
    var now = Date.now();
    if (handleBack._last && now - handleBack._last < 2000) {
      call("device.exit", {}).catch(function () {});
    } else {
      handleBack._last = now;
      toast("再按一次退出");
    }
  }
}
Events.on("back", function () {
  var b=backPreview,from=b&&b.kind==="page"?getComputedStyle(b.current).transform:null;
  try{handleBack();}finally{
    var same=b&&backPreview===b&&b.kind==="page"&&b.current.isConnected;
    clearBackPreview();
    if(same&&from&&motionAllowed()&&b.current.animate)b.current.animate([{transform:from},{transform:"none"}],{duration:180,easing:"cubic-bezier(.2,.75,.2,1)"});
  }
});
var backPreview=null;
function addAndroidBack(root){var top=root.querySelector(".topbar");if(!top||top.querySelector(".android-nav-back"))return;var b=el('<button class="icon-btn android-nav-back" aria-label="返回首页">'+icon("back")+'</button>');b.onclick=function(){handleBack();};top.prepend(b);}
function motionAllowed(){return !isDesktop()&&!matchMedia("(prefers-reduced-motion: reduce)").matches;}
function visualSnapshot(root){var copy=root.cloneNode(true);copy.removeAttribute("id");copy.querySelectorAll("[id]").forEach(function(n){n.removeAttribute("id");});copy.querySelectorAll("video,audio,iframe,canvas,.back-to-top").forEach(function(n){n.remove();});copy.classList.remove("predictive-current","route-enter-v7");["--back-x","--back-scale","--back-radius"].forEach(function(k){copy.style.removeProperty(k);});copy.inert=true;copy.setAttribute("aria-hidden","true");return copy;}
function clearBackPreview(){if(!backPreview)return;var p=backPreview;backPreview=null;p.current.classList.remove("predictive-current","predictive-overlay-v4");["--back-x","--back-scale","--back-radius"].forEach(function(k){p.current.style.removeProperty(k);});if(p.kind==="overlay"){p.current.style.transform=p.transform;p.current.style.transition=p.transition;}if(p.preview)p.preview.remove();}
function captureRouteExit(root){if(!motionAllowed()||!root.animate||!root.isConnected)return null;var snap=visualSnapshot(root),b=backPreview;return {node:snap,scroll:root.scrollTop,transform:getComputedStyle(root).transform,sign:b&&b.current===root?b.sign:1};}
function animateRouteExit(exit,root){if(!root.parentNode)return;var n=exit.node;n.classList.add("route-exit-v4");root.parentNode.appendChild(n);n.scrollTop=exit.scroll;var a=n.animate([{transform:exit.transform,opacity:1},{transform:"translateX("+(exit.sign*24)+"%) scale(.94)",opacity:0}],{duration:210,easing:"cubic-bezier(.2,.75,.2,1)"});a.onfinish=a.oncancel=function(){n.remove();};setTimeout(function(){n.remove();},350);}
function animateLocalBack(root){if(!motionAllowed()||!root.animate||backPreview)return;root.animate([{opacity:.8,transform:"translateX(3%)"},{opacity:1,transform:"none"}],{duration:180,easing:"ease-out"});}

function installScrollTop(root,page){
  if(!/^(home|category|library|history|favorites|sources|liveSources|live|downloads|search)$/.test(page))return;
  var button=document.getElementById("back-to-top");if(!button){button=el('<button id="back-to-top" class="back-to-top" aria-label="回到顶部" title="回到顶部" hidden>'+icon("up")+'</button>');document.body.appendChild(button);}
  function scroller(){if(page==="category"&&!isDesktop())return root.querySelector('.discover-pane[aria-hidden="false"]')||root;if(page==="library")return root.querySelector('.library-merged-content[aria-hidden="false"]')||root;if(page!=="search")return root;var pane=root.querySelector('.search-result-pane[aria-hidden="false"]');return root.querySelector('.search-track.results-on')&&pane?pane:root.querySelector('.search-history-pane')||root;}
  function sync(){if(!root.isConnected||Router.current.root!==root)return;button.hidden=scroller().scrollTop<=1;}
  button.onclick=function(){if(root.__cancelCacheRestore)root.__cancelCacheRestore();scroller().scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});};
  button.classList.toggle("above-source-fab",page==="sources");root.__syncTop=sync;if(!root.__topBound){root.addEventListener("scroll",function(){if(root.__syncTop)root.__syncTop();},true);root.__topBound=true;}sync();requestAnimationFrame(sync);
}
document.addEventListener("keydown", function (e) {
  if (Player.active && Player.handleKey && Player.handleKey(e)) return;
  if(isDesktop()&&Router.current&&Router.current.root.__refresh&&(e.key==="F5"||(e.ctrlKey&&e.key.toLowerCase()==="r"))&&!e.repeat){e.preventDefault();Router.current.root.__refresh();return;}
  if ((isDesktop()?Shortcut.matches("return",Shortcut.code(e)):e.key === "Escape") && !e.defaultPrevented) { e.preventDefault(); if(!e.repeat)handleBack(); }
});

// Handle browser side-button events outside the player as well as on the player.
var lastMouseBack=0;
function globalMouseReturn(e){if(!isDesktop()||e.pointerType==="touch"||document.querySelector(".shortcut-capture")||e.button<1||!Shortcut.matches("return",Shortcut.code(e)))return;e.preventDefault();e.stopImmediatePropagation();if(Date.now()-lastMouseBack<180)return;lastMouseBack=Date.now();if(Player.active&&Player.handleKey&&Player.handleKey(e))return;handleBack();}
window.nativeMouseSide=function(button,ctrl,alt,shift){var zone=document.querySelector(".shortcut-capture");var e=new MouseEvent("mousedown",{button:button,ctrlKey:ctrl,altKey:alt,shiftKey:shift,bubbles:true,cancelable:true});if(zone)zone.dispatchEvent(e);else if(Date.now()-(window.lastShortcutCapture||0)>300)document.dispatchEvent(e);};
["pointerdown","mousedown","auxclick"].forEach(function(type){document.addEventListener(type,globalMouseReturn,true);});
Events.on("moduleExported",function(r){if(r.error)toast(r.error);else if(r.ok)toast("视频源 ZIP 已导出");});
// The system only picks the directory; the in-app module selection is themed and custom drawn.
Events.on("moduleFolderSelection",function(r){
  if(!r||!r.token||!Array.isArray(r.folders))return;
  var done=false,body=el('<div class="folder-select-panel"><p class="hint">选择要导入的视频源文件夹</p><div class="folder-select-list"></div><div class="folder-select-actions"><button class="btn" data-a="all">全选 / 取消全选</button><button class="btn btn-primary" data-a="import">导入所选</button></div></div>');
  var list=body.querySelector('.folder-select-list');r.folders.forEach(function(name,i){var row=el('<label class="folder-select-option"><input type="checkbox" checked><span>'+icon('folder')+'<span></span></span></label>');row.querySelector('input').value=String(i);row.querySelector('span span').textContent=String(name);list.appendChild(row);});
  function finish(cancel){if(done)return;done=true;var selected=Array.from(list.querySelectorAll('input:checked')).map(function(n){return Number(n.value);});call('device.selectModuleFolders',{token:r.token,cancelled:cancel,selected:cancel?[]:selected}).catch(function(e){toast(e.message);});}
  var sh=sheet({title:'选择视频源文件夹',body:body,center:true,onClose:function(){finish(true);}});
  body.querySelector('[data-a=all]').onclick=function(){var inputs=Array.from(list.querySelectorAll('input'));var next=!inputs.every(function(n){return n.checked;});inputs.forEach(function(n){n.checked=next;});};
  body.querySelector('[data-a=import]').onclick=function(){if(!list.querySelector('input:checked')){toast('请至少选择一个文件夹');return;}finish(false);sh.close();};
});
Events.on("moduleImported",function(r){if(r.cancelled)return;invalidateSourceHome();if(Router.current&&Router.current.page==="sources")Pages.sources(Router.current.root);var failures=r.failed||[];toast(r.error||("成功导入 "+(r.installed||0)+" 个视频源"+(failures.length?"；失败 "+failures.length+" 个":"")));if(failures.length){var b=el('<div></div>');failures.forEach(function(f){var line=el('<p></p>');line.textContent=(f.id||"模块")+"："+f.error;b.appendChild(line);});sheet({title:"导入失败明细",body:b,center:true});}});
/* ---------- nav ---------- */
var NAV = [
  { id: "home", label: "首页", icon: "home" },
  { id: "category", label: "分类", icon: "grid" },
  { id: "history", label: "历史", icon: "history" },
  { id: "favorites", label: "收藏", icon: "heart" },
  { id: "settings", label: "设置", icon: "settings" }
];
var DESKTOP_NAV=NAV.slice();DESKTOP_NAV.splice(2,0,{id:"live",label:"直播",icon:"monitor"});
var MOBILE_NAV=[NAV[0],{id:"category",label:"分类",icon:"grid"},{id:"library",label:"历史 / 收藏",icon:"history"},NAV[4]];
function renderNav(active) {
  NAV = isDesktop()?DESKTOP_NAV:MOBILE_NAV;
  if(!isDesktop()&&active==="live")active="category";
  var tabbar = document.getElementById("tabbar");
  var sidebar = document.getElementById("sidebar");
  var html = "";
  for (var i = 0; i < NAV.length; i++) {
    var n = NAV[i];
    html += '<button class="nav-item' + ((n.id === active || n.id==="library"&&/^(history|favorites)$/.test(active)) ? " active" : "") + '" data-nav="' + n.id + '">' +
      icon(n.icon) + "<span>" + n.label + "</span></button>";
  }
  tabbar.innerHTML = html;
  if(!isDesktop())bindNavSwipe(tabbar);
  sidebar.innerHTML = '<div class="logo"><img src="youmu.svg" width="26" height="26" alt="">优幕</div>' + html;
  var btns = document.querySelectorAll("[data-nav]");
  for (var j = 0; j < btns.length; j++) {
    btns[j].onclick = function () { var dest=this.getAttribute("data-nav");if(Router.current.page!==dest){switchMainTab(dest);} };
  }
}

var mainTabs={};
function bindNavSwipe(bar){if(bar.__navSwipe)return;bar.__navSwipe=true;var p=null,ignore=0;bar.addEventListener("touchstart",function(e){if(e.touches.length===1){var t=e.touches[0];p={x:t.clientX,y:t.clientY};}},{passive:true});bar.addEventListener("touchmove",function(e){if(!p||!e.touches.length)return;var t=e.touches[0];if(Math.abs(t.clientX-p.x)>18&&Math.abs(t.clientX-p.x)>Math.abs(t.clientY-p.y)*1.4&&e.cancelable)e.preventDefault();},{passive:false});bar.addEventListener("touchend",function(e){if(!p)return;var t=e.changedTouches[0],dx=t.clientX-p.x,dy=t.clientY-p.y;p=null;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.5){var nav=window.LayoutEditor?LayoutEditor.navOrder():NAV,i=nav.findIndex(function(n){return n.id===(Router.current.page==="live"&&!isDesktop()?"category":Router.current.page);}),next=nav[i+(dx<0?1:-1)];if(next){ignore=Date.now()+350;switchMainTab(next.id);if(e.cancelable)e.preventDefault();}}},{passive:false});bar.addEventListener("touchcancel",function(){p=null;});bar.addEventListener("click",function(e){if(Date.now()<ignore){e.preventDefault();e.stopImmediatePropagation();}},true);}

function switchMainTab(page,returning){
 if(!NAV.some(function(n){return n.id===page;})||Router.current.page===page)return;
 var old=Router.current, base=Router.stack[0];
 function retain(e){return e&&/^(home|category|library|history|favorites|live)$/.test(e.page)&&e.root&&e.root.__alive;}
 if(retain(base))mainTabs[base.page]=base;
 var entry=mainTabs[page];if(!retain(entry))entry={page:page,params:{},scroll:0};
 Router.stack.forEach(function(e){if(e!==entry&&!retain(e)&&e.root)e.root.__alive=false;});
 Router.stack=[entry];Router.render(entry,!returning&&NAV.findIndex(function(n){return n.id===page;})>NAV.findIndex(function(n){return n.id===(base||old).page;}),!!entry.root);renderNav(page);
}
function bindMainPager(root){if(root.__mainPager)return;root.__mainPager=true;var start=null;
 root.addEventListener("touchstart",function(e){if(e.touches.length!==1||e.target.closest("input,textarea,select,button,#catalog,.tabs,.chips,.catalog-nav,.range-tabs,.row-tools,.search-pager,.library-pager,.library-date-tabs,.discover-pager,.discover-tabs,.source-pager,.source-view-tabs,.tvbox-rule-sites")){start=null;return;}var t=e.touches[0];if(t.clientX<24||t.clientX>innerWidth-24){start=null;return;}start={x:t.clientX,y:t.clientY};},{passive:true});
 root.addEventListener("touchmove",function(e){if(!start||!e.touches.length)return;var t=e.touches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;if(Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)){start=null;return;}if(Math.abs(dx)>20&&Math.abs(dx)>Math.abs(dy)*1.4&&e.cancelable)e.preventDefault();},{passive:false});
 root.addEventListener("touchend",function(e){if(!start)return;var t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;start=null;if(Math.abs(dx)<65||Math.abs(dx)<Math.abs(dy)*1.5)return;var order=window.LayoutEditor?LayoutEditor.navOrder():NAV,i=order.findIndex(function(n){return n.id===(Router.current.page==="live"&&!isDesktop()?"category":Router.current.page);}),n=order[i+(dx<0?1:-1)];if(n)switchMainTab(n.id);},{passive:true});root.addEventListener("touchcancel",function(){start=null;});
}
/* ---------- file pick ---------- */
var FilePick = { pending: null };
Events.on("filePicked", function (data) {
  if (FilePick.pending) {
    var p = FilePick.pending;
    FilePick.pending = null;
    if (data && data.cancelled) p.reject(new Error(data.error || "已取消"));
    else p.resolve(data);
  } else if(data && !data.cancelled && data.recovery) {
    Events.fire("filePickRecovered",data);
  } else if(data && data.error) toast(data.error);
});
function pickFile(accept, multiple, recovery) {
  return new Promise(function (resolve, reject) {
    if(FilePick.pending){reject(new Error("已有文件选择窗口"));return;}
    FilePick.pending = { resolve: resolve, reject: reject };
    call("device.pickFile", { accept: accept || "*/*", multiple: !!multiple, recovery: recovery || {} }).catch(function(e){FilePick.pending=null;reject(e);});
  });
}

/* ---------- shared list helpers ---------- */
function skeletonGrid(n) {
  var h = '<div class="card-grid">';
  for (var i = 0; i < (n || 12); i++) {
    h += '<div><div class="sk sk-cover"></div><div class="sk sk-line" style="width:85%"></div><div class="sk sk-line" style="width:55%"></div></div>';
  }
  return h + "</div>";
}
function emptyView(msg, iconName, actionHtml) {
  return '<div class="empty">' + icon(iconName || "film") + '<div class="msg">' + esc(msg) + "</div>" + (actionHtml || "") + "</div>";
}
function errorView(msg, retryFn) {
  var box = el(emptyView(msg || "加载失败", "alert", '<button class="btn btn-primary btn-sm">重试</button>'));
  box.querySelector("button").onclick = retryFn;
  return box;
}
function coverImg(url, ref, title) {
  var placeholder = '<div class="no-cover" role="img" aria-label="默认影视封面"></div>';
  var normalized = normalizeImage(url, ref);
  if (!normalized) return placeholder;
  return placeholder + '<img loading="'+(App.platform==="android"?"eager":"lazy")+'" decoding="async" src="' + esc(px(normalized, ref)) + '" data-retry="' + imageRetryAttr(normalized, ref) + '" onload="imageLoaded(this)" onerror="imageFailed(this)" alt="">';
}
// Recheck after a page completes and whenever its viewport changes, even without scrolling.
function infiniteScroll(pageEl, fn, active) {
  var queued=false, lastWidth=-1,lastHeight=-1;
  function check(){if(queued)return;queued=true;requestAnimationFrame(function(){queued=false;if(pageEl.isConnected&&!document.body.classList.contains("window-resizing")&&pageEl.clientHeight>0&&(!active||active())&&pageEl.scrollTop+pageEl.clientHeight>=pageEl.scrollHeight-100)fn();});}
  pageEl.addEventListener("scroll",check,{passive:true});
  if(window.ResizeObserver){var observer=new ResizeObserver(function(){var w=pageEl.clientWidth,h=pageEl.clientHeight;if(w!==lastWidth||h!==lastHeight){lastWidth=w;lastHeight=h;check();}});observer.observe(pageEl);}
  pageEl.__checkPagination=check;check();return check;
}
/* Shared themed status indicator. State changes do not replace the scroll container. */
function feedStatus(node,state,text,progress){
  node.style.setProperty("--feed-progress",String(Math.max(0,Math.min(1,progress||0))));
  if(node.dataset.feedState===state&&node.__feedText===text)return;node.dataset.feedState=state;node.__feedText=text;
  node.innerHTML='<span class="feed-symbol" aria-hidden="true">'+icon(state==="loading"?"refresh":state==="error"?"alert":state==="done"?"check":state==="more"?"chevUp":"chevDown")+'</span><span class="feed-copy">'+esc(text)+'</span><span class="feed-meter" aria-hidden="true"><i></i></span>';
}
function pullRefresh(pageEl, fn) {
  var touch=null,busy=false,armed=false,threshold=38,settle=0;
  var hint=el('<div class="pull-hint feed-status" role="status" aria-live="polite"></div>');
  pageEl.insertBefore(hint,pageEl.firstChild);feedStatus(hint,"idle","下拉刷新",0);
  function reset(){touch=null;armed=false;hint.classList.remove("on");hint.style.removeProperty("--pull-height");feedStatus(hint,"idle","下拉刷新",0);}
  pageEl.addEventListener("touchstart",function(e){
    if(busy||e.touches.length!==1||pageEl.scrollTop>3||e.target.closest("input,textarea,select,.tabs,.chips,.sheet,.dialog")){touch=null;return;}
    clearTimeout(settle);var t=e.touches[0];touch={id:t.identifier,x:t.clientX,y:t.clientY,axis:""};armed=false;
  },{passive:true});
  pageEl.addEventListener("touchmove",function(e){
    if(!touch||busy)return;if(e.touches.length!==1){reset();return;}
    var t=e.touches[0];if(t.identifier!==touch.id)return;
    var dx=t.clientX-touch.x,dy=t.clientY-touch.y;
    if(!touch.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=7)touch.axis=dy>0&&dy>Math.abs(dx)*1.15?"pull":"other";
    if(touch.axis!=="pull")return;
    if(pageEl.scrollTop>3||dy<=0){if(dy<=0)reset();return;}
    if(e.cancelable)e.preventDefault();
    armed=dy>=threshold;hint.classList.add("on");hint.style.setProperty("--pull-height",Math.min(56,Math.max(12,dy*.72))+"px");
    feedStatus(hint,armed?"armed":"pull",armed?"松开刷新":"下拉刷新",dy/threshold);
  },{passive:false});
  pageEl.addEventListener("touchend",function(e){
    if(!touch||!Array.from(e.changedTouches).some(function(t){return t.identifier===touch.id;}))return;
    touch=null;if(!armed||busy){reset();return;}armed=false;busy=true;
    hint.classList.add("on");hint.style.setProperty("--pull-height","50px");feedStatus(hint,"loading","正在刷新…",1);
    Promise.resolve().then(fn).then(function(ok){feedStatus(hint,ok===false?"error":"done",ok===false?"刷新失败":"刷新完成",1);},function(){feedStatus(hint,"error","刷新失败",1);}).finally(function(){settle=setTimeout(function(){busy=false;reset();},360);});
  });
  pageEl.addEventListener("touchcancel",function(){if(!busy)reset();},{passive:true});
}
function topbarScrollWatch(pageEl) {
  var bar = pageEl.querySelector(".topbar");
  if (!bar) return;
  pageEl.addEventListener("scroll", function () {
    bar.classList.toggle("scrolled", pageEl.scrollTop > 8);
  }, {passive:true});
}

/* ---------- boot / layout recovery ---------- */
function showStartup(root, message, failed) {
  if(!failed){root.innerHTML="";if(window.renderHomeStartup)renderHomeStartup(root);return;}
  root.innerHTML = '<div class="startup-status"><div class="startup-version">优幕 1.1.0</div><h2>本地页面初始化</h2><p></p></div>';
  root.querySelector("p").textContent = message;
  if (failed) {
    var b = document.createElement("button"); b.className = "btn btn-primary"; b.textContent = "重新连接";
    b.onclick = function () { location.reload(); }; root.firstChild.appendChild(b);
  }
}
function reportLayout(root, pageName) {
  // Wait for layout, then tell the native host the page really has a viewport.
  requestAnimationFrame(function () { requestAnimationFrame(function () {
    if (document.getElementById("page") !== root) return;
    var r = root.getBoundingClientRect(), main = document.getElementById("main");
    if (r.width < 2 || r.height < 2) {
      // Explicit pixel fallback for WebView viewport/percentage-height bugs.
      var nav = document.getElementById("tabbar"), side = document.getElementById("sidebar");
      var floating=App.platform==="android"&&["glass","silk","orbit"].indexOf(document.body.dataset.design)>=0;
      var bottom = floating||getComputedStyle(nav).display === "none" ? 0 : nav.offsetHeight || 58;
      var left = getComputedStyle(side).display === "none" ? 0 : side.offsetWidth || 86;
      var appRect=document.getElementById("app").getBoundingClientRect();
      main.style.width = Math.max(1, appRect.width-left) + "px";
      main.style.height = Math.max(1, appRect.height-bottom) + "px";
      root.style.width = "100%"; root.style.height = "100%";
      r = root.getBoundingClientRect();
    }
    if (r.width > 1 && r.height > 1 && root.firstChild && nativeBridge()) {
      call("device.uiReady", {page:pageName, width:Math.round(r.width),height:Math.round(r.height),version:(App.info&&App.info.version)||"1.1.0",ready:App.ready}).catch(function(){});
    }
  }); });
}
window.addEventListener("resize", function () {
  var main = document.getElementById("main"), root = document.getElementById("page");
  if (main) { main.style.width = ""; main.style.height = ""; }
  if (root) { root.style.width = ""; root.style.height = ""; }
});
function startUi() {
  if (startUi.started) return; startUi.started = true;
  try { document.body.classList.add("boot-pending"); } catch (_) {}
  boot();
}
function boot() {
  if (boot.running || App.ready) return; boot.running = true;
  var attempt = 0;
  function fail(e) {
    boot.running = false; try { document.body.classList.remove("boot-pending"); } catch (_) {} App.startupError = "初始化失败：" + (e && e.message || e);
    if (window.__errors && window.__errors.length) App.startupError += "；" + window.__errors.slice(-2).join("；");
    var entry = Router.current;
    if (entry && entry.page !== "settings" && entry.page !== "about") Router.render(entry, false);
    console.error(App.startupError);
  }
  function connect() {
    if (!nativeBridge()) {
      if (++attempt < 150) { setTimeout(connect, 100); return; }
      fail(new Error("本地宿主桥接未就绪")); return;
    }
    call("app.info").then(function (info) {
      App.info = info || {};
      App.platform = App.info.platform || "android";
      App.proxyBase = App.info.proxyBase || "";
      document.body.classList.add("platform-" + App.platform);
      if(isDesktop())installWindowBar();
      var themeRefP = Promise.resolve(InstalledThemes.refresh()).catch(function(){return null;});
      themeRefP.then(function(){ if(App.ready){ try{ applyTheme(); }catch(_){} } });
      return Promise.all([call("settings.all"),call("home.snapshot.get").catch(function(){return {}; }),isDesktop()?Promise.resolve(0):call("device.statusInset").catch(function(){return {top:0};})]);
    }).then(function (s) {
      if(!isDesktop())applyStatusInset(s[3]&&s[3].top);
      var _sdisk = s[0] || {}; Object.keys(Settings.data || {}).forEach(function(k){ if (_sdisk[k] === undefined) _sdisk[k] = Settings.data[k]; }); if (Settings.data && Settings.data.tvboxV1 && window.TvBoxStore && TvBoxStore.data && _sdisk.tvboxV1 && _sdisk.tvboxV1 !== TvBoxStore.data) { try { TvBoxStore.data = null; } catch(_) {} } Settings.data = _sdisk; if (window.TvBoxStore) TvBoxStore.load();if(window.restoreHomeSnapshot)restoreHomeSnapshot(s[2]); if(Settings.get("aspect","contain")==="safeFit")Settings.set("aspect","contain"); if(isDesktop()){
        if(Settings.get("playerEngine","web")!=="web")Settings.set("playerEngine","web");
        if(!Settings.get("shortcutV109",false)){var old={back:"Numpad4",forward:"Numpad6",volumeUp:"Numpad8",volumeDown:"Numpad2",boost:"Numpad6"};Object.keys(old).forEach(function(k){if(Settings.get("shortcut:"+k,old[k])===old[k])Settings.set("shortcut:"+k,Shortcut.defaults[k]);});Settings.set("shortcutV109",true);}
      } App.ready = true; boot.running = false; applyTheme(); applyLayoutWidth();
      document.body.classList.remove("boot-pending");
      var restoredCk = false; try { restoredCk = UiCheckpoint.restore(); } catch (_) {}
      if (!restoredCk) { if (!Router.current) { renderNav("home"); Router.reset("home"); } else { renderNav(Router.current.page || "home"); Router.render(Router.current, false); } }
      if(!isDesktop()&&window.prewarmDiscover)setTimeout(function(){var kick=function(){if(window.prewarmDiscover)window.prewarmDiscover();};if(window.requestIdleCallback)requestIdleCallback(kick,{timeout:900});else kick();},350);
      if(!isDesktop())call("device.takeShortcut").then(openAppShortcut).catch(function(){});
      if(window.runCloudAutoBackup)setTimeout(function(){if(App.ready)window.runCloudAutoBackup();},700);
      if(App.platform==="windows"&&window.KernelCenter)setTimeout(function(){try{KernelCenter.bootAutoDownload().catch(function(){});}catch(_){}} ,900);
      return (window.RemoteApp ? RemoteApp.check(false) : Promise.resolve()).then(function(){return call("modules.checkUpdates", {}).catch(function () { return []; });});
    }).then(function (updates) {
      if (updates && updates.length && window.showUpdateDialog) window.showUpdateDialog(updates);
    }).catch(function(e){if(App.ready){console.warn("启动后的远程检查失败",e);return;}fail(e);});
  }
  connect();
}

/* Windows physical-key shortcuts, stored as modifier + code (not layout-dependent). */
var Shortcut = {
  defaults:{play:"Space",fullscreen:"F11",back:"ArrowLeft",forward:"ArrowRight",volumeUp:"ArrowUp",volumeDown:"ArrowDown",previous:"PageUp",next:"PageDown",boost:"ArrowRight",return:"Escape",layoutSelectAll:"Mouse2"},
  names:{play:"播放 / 暂停",fullscreen:"全屏 / 退出全屏",back:"快退 5 秒",forward:"快进 5 秒",volumeUp:"提高音量",volumeDown:"降低音量",previous:"上一集",next:"下一集",boost:"长按倍速",return:"返回",layoutSelectAll:"实时编辑 · 全选模式"},
  get:function(id){return Settings.get("shortcut:"+id,this.defaults[id]);},
  keys:function(id){return [this.get(id),Settings.get("shortcut2:"+id,"")].filter(Boolean);},
  matches:function(id,k){return !!k&&this.keys(id).indexOf(k)>=0;},
  code:function(e){var k=e.type&&/^(pointer|mouse|auxclick)/.test(e.type)?"Mouse"+e.button:(e.code||e.key);if(!k||/^(Control|Alt|Shift|Meta)(Left|Right)?$/.test(k))return "";return (e.ctrlKey?"Ctrl+":"")+(e.altKey?"Alt+":"")+(e.shiftKey?"Shift+":"")+(e.metaKey?"Meta+":"")+k;},
  label:function(s){return String(s).replace(/Numpad4/g,"小键盘 ← (4)").replace(/Numpad6/g,"小键盘 → (6)").replace(/Numpad8/g,"小键盘 ↑ (8)").replace(/Numpad2/g,"小键盘 ↓ (2)").replace(/Mouse0/g,"鼠标左键").replace(/Mouse1/g,"鼠标中键").replace(/Mouse2/g,"鼠标右键").replace(/Mouse3/g,"鼠标侧键1").replace(/Mouse4/g,"鼠标侧键2").replace(/Escape/g,"Esc").replace(/Space/g,"空格").replace(/PageUp/g,"PgUp").replace(/PageDown/g,"PgDn");}
};

/* Resolve source-specific cover addresses on visible cards only, using declared capability. */
var SourceInfo={}, CoverCache={}, coverJobs=[], coverActive=0;
function coverBase(source,ref){var m=SourceInfo[source]||{};if(ref)return ref;if(m.baseUrl)return m.baseUrl;var hosts=m.hosts||[];var host=hosts.find(function(h){return typeof h==="string"&&!h.startsWith("*.");});return host?"https://"+host+"/":"";}
function sourceCover(box,d,source){
  if(!box||!d)return;
  if(box.matches(".card-cover,.row-cover"))bindPosterActions(box,d);
  if(d.localCover && App.proxyBase && d.localCover.indexOf(App.proxyBase+"/p/cache/")===0){var local=box.querySelector("img")||document.createElement("img");local.alt="";local.loading="lazy";local.decoding="async";local.src=d.localCover;local.removeAttribute("data-retry");local.onerror=function(){imageFailed(local);};if(!local.parentNode)box.appendChild(local);return;}
  var ref=coverBase(source,d.coverReferer||d.referer||((d.cover||{}).referer)||""), raw=d.cover||d.coverUrl||d.poster||d.pic||"";
  function show(url,r){var normalized=normalizeImage(url,r||ref);if(!normalized)return;var img=box.querySelector("img");if(!img){img=document.createElement("img");img.alt="";img.loading="lazy";img.decoding="async";box.appendChild(img);}img.style.display="";img.onload=function(){imageLoaded(img);};img.onerror=function(){imageFailed(img);};img.setAttribute("data-retry",JSON.stringify(imageCandidates(normalized,r||ref).slice(1)));img.src=px(normalized,r||ref);}
  if(raw&&(!box.querySelector("img")||!box.querySelector("img").getAttribute("src")))show(raw,ref);
  if(source==="live")return;
  var info=SourceInfo[source];
  if(info&&(!Array.isArray(info.capabilities)||info.capabilities.indexOf("cover")<0))return;
  if(!source||!(d.sourceId||d.id||d.dramaId))return;
  var key=source+"|"+(d.sourceId||d.id||d.dramaId||"");
  function resolve(){
    if(CoverCache[key]&&Date.now()-CoverCache[key].time<300000){CoverCache[key].promise.then(function(v){if(v)show(v.url,v.ref);});return;}
    var job=new Promise(function(done){coverJobs.push(function(){return call("source.cover",{source:source,drama:d,sourceId:d.sourceId||String(d.id||d.dramaId||"").replace(new RegExp("^"+source+":"),"")}).then(function(v){if(typeof v==="string")done({url:v,ref:ref});else if(v&&(v.url||v.address))done({url:v.url||v.address,ref:v.referer||ref});else done(null);},function(){delete CoverCache[key];done(null);});});pumpCover();});
    CoverCache[key]={time:Date.now(),promise:job}; job.then(function(v){if(v)show(v.url,v.ref);});
  }
  if(window.IntersectionObserver){var observer=new IntersectionObserver(function(entries){if(entries.some(function(e){return e.isIntersecting;})){observer.disconnect();resolve();}},{rootMargin:"160px"});observer.observe(box);}
  else resolve();
}
function offlineCover(d,source){var local=d.localCover&&App.proxyBase&&d.localCover.indexOf(App.proxyBase+"/p/cache/")===0;var box=el('<span class="offline-poster">'+coverImg(local?"":d.cover||d.coverUrl||d.poster||d.pic,d.coverReferer||d.referer,d.title||d.name)+'</span>');sourceCover(box,d,source);return box;}
function pumpCover(){while(coverActive<3&&coverJobs.length){coverActive++;Promise.resolve(coverJobs.shift()()).finally(function(){coverActive--;pumpCover();});}}

function installWindowBar(){
  if(document.getElementById("win-titlebar"))return;
  var bar=el('<div id="win-titlebar"><div class="win-drag">优幕</div><button data-win="minimize" title="最小化">−</button><button data-win="maximize" title="最大化或还原">□</button><button data-win="close" title="关闭">×</button></div>');document.body.classList.add("desktop-shell");document.body.appendChild(bar);var main=document.getElementById("main");main.style.width="";main.style.height="";
  function cmd(a){call("device.window",{action:a}).catch(function(e){toast(e.message);});}
  bar.querySelectorAll("[data-win]").forEach(function(b){b.onclick=function(){cmd(b.dataset.win);};});
  var frozenGrids=[],resizeRelease=0;
  function beginResize(){clearTimeout(resizeRelease);endResize();document.body.classList.add("window-resizing");document.querySelectorAll(".card-grid").forEach(function(grid){if(!grid.getClientRects().length)return;var tracks=getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/);if(!tracks.length||!tracks.every(function(x){return /^\d+(?:\.\d+)?px$/.test(x);}))return;var count=tracks.filter(function(x){return parseFloat(x)>0;}).length;if(!count)return;frozenGrids.push(grid);grid.style.setProperty("--resize-columns",String(count));grid.classList.add("resize-grid-lock");});}
  function endResize(){frozenGrids.forEach(function(grid){grid.classList.remove("resize-grid-lock");grid.style.removeProperty("--resize-columns");});frozenGrids=[];document.body.classList.remove("window-resizing");}
  function bindDrag(node,action,edge){var down=false;node.onpointerdown=function(e){if(e.button!==0)return;e.preventDefault();down=true;if(edge)beginResize();try{node.setPointerCapture(e.pointerId);}catch(_){}call("device.window",{action:action,edge:edge}).catch(function(err){stop();toast(err.message);});};function stop(){if(down){down=false;cmd("dragEnd");if(edge){clearTimeout(resizeRelease);resizeRelease=setTimeout(function(){endResize();var page=document.getElementById("page");if(page&&page.__checkPagination)page.__checkPagination();},120);}}}node.onpointerup=stop;node.onpointercancel=stop;node.onlostpointercapture=stop;window.addEventListener("blur",stop);}
  var drag=bar.firstChild;drag.ondblclick=function(){cmd("maximize");};bindDrag(drag,"dragStart");var grips=el('<div id="win-resize-grips"></div>');["n","s","e","w","ne","nw","se","sw"].forEach(function(edge){var grip=el('<div class="win-resize win-resize-'+edge+'"></div>');grip.dataset.edge=edge;grips.appendChild(grip);bindDrag(grip,"resizeStart",edge);});document.body.appendChild(grips);
  function state(v){if(v.nativeDecorated){bar.remove();grips.remove();document.body.classList.remove("desktop-shell");return;}document.body.classList.toggle("window-maximized",!!v.maximized);bar.querySelector('[data-win="maximize"]').textContent=v.maximized?"❐":"□";}Events.on("windowState",state);call("device.window",{action:"state"}).then(state).catch(function(){});
}

/* Category panels preserve actual controls, only one section is visible at a time. */
function categoryPanels(container, groups, initial){
  var tabs=el('<div class="category-filter" role="tablist" aria-label="设置分类"></div>');var panels=[];var symbols={"操作":"grid","播放":"play","手势":"settings","解码":"settings","解码与画质":"settings","音效":"volume","超分与颜色":"grid","画质":"grid","弹幕":"list","网络":"link"};
  groups.forEach(function(g){if(!g.nodes.length)return;var panel=el('<section class="category-panel"></section>');g.nodes.forEach(function(n){panel.appendChild(n);});container.appendChild(panel);var button=el('<button class="chip" role="tab">'+icon(symbols[g.name]||"settings")+'<span>'+esc(g.name)+'</span></button>');tabs.appendChild(button);panels.push({name:g.name,el:panel,button:button});});
  function select(i){panels.forEach(function(p,j){p.el.hidden=i!==j;if(i===j){p.el.classList.remove("panel-enter");requestAnimationFrame(function(){if(!p.el.hidden)p.el.classList.add("panel-enter");});}p.button.classList.toggle("active",i===j);p.button.setAttribute("aria-selected",String(i===j));});if(container.closest(".sheet-body"))container.closest(".sheet-body").scrollTop=0;}
  panels.forEach(function(p,i){p.button.onclick=function(){select(i);if(container.__categoryChanged)container.__categoryChanged(p.name);};});
  var idx=panels.findIndex(function(p){return p.name===initial;});select(Math.max(0,idx));return tabs;
}
/* Long press then drag. A normal swipe before activation still scrolls the list. */
function bindLongReorder(row,id,list,commit){
  row.dataset.sortId=id;var gesture=null, timer=0,suppress=0;
  function start(x,y,target){if(target.closest("button,input,.switch,.move-btns,.poster-action-cover"))return;clearTimeout(timer);gesture={x:x,y:y,active:false,target:id};timer=setTimeout(function(){if(!gesture)return;gesture.active=true;row.classList.add("dragging-item");list.classList.add("reorder-active");nativeHaptic("long");},420);}
  function move(x,y,e){if(!gesture)return;if(!gesture.active){if(Math.hypot(x-gesture.x,y-gesture.y)>9)finish(false);return;}if(e.cancelable)e.preventDefault();var target=document.elementFromPoint(x,y);target=target&&target.closest("[data-sort-id]");if(target&&list.contains(target)&&target!==row){list.querySelectorAll(".drop-target").forEach(function(n){n.classList.remove("drop-target");});target.classList.add("drop-target");gesture.target=target.dataset.sortId;}var sc=list.closest(".page");if(sc){var r=sc.getBoundingClientRect();if(y<r.top+45)sc.scrollTop-=24;else if(y>r.bottom-45)sc.scrollTop+=24;}}
  function finish(ok){clearTimeout(timer);if(!gesture)return;var g=gesture;gesture=null;row.classList.remove("dragging-item");list.classList.remove("reorder-active");list.querySelectorAll(".drop-target").forEach(function(n){n.classList.remove("drop-target");});if(g.active){suppress=Date.now()+700;if(ok&&g.target!==id)commit(id,g.target);}}
  row.addEventListener("click",function(e){if(Date.now()<suppress){e.preventDefault();e.stopImmediatePropagation();}},true);
  row.addEventListener("contextmenu",function(e){if(gesture&&gesture.active)e.preventDefault();});
  row.addEventListener("touchstart",function(e){if(e.touches.length===1){var t=e.touches[0];start(t.clientX,t.clientY,e.target);}},{passive:true});
  row.addEventListener("touchmove",function(e){if(e.touches.length!==1){finish(false);return;}var t=e.touches[0];move(t.clientX,t.clientY,e);},{passive:false});
  row.addEventListener("touchend",function(e){if(gesture&&gesture.active&&e.cancelable)e.preventDefault();finish(true);},{passive:false});row.addEventListener("touchcancel",function(){finish(false);});
  row.addEventListener("pointerdown",function(e){if(e.pointerType!=="mouse"||e.button!==0)return;start(e.clientX,e.clientY,e.target);if(!gesture)return;row.setPointerCapture(e.pointerId);});
  row.addEventListener("pointermove",function(e){if(e.pointerType==="mouse")move(e.clientX,e.clientY,e);});row.addEventListener("pointerup",function(e){if(e.pointerType==="mouse")finish(true);});row.addEventListener("pointercancel",function(){finish(false);});
}
function movedIds(items,key,from,to){var ids=items.map(function(i){return String(i[key]);});var a=ids.indexOf(String(from)),b=ids.indexOf(String(to));if(a<0||b<0||a===b)return null;ids.splice(a,1);ids.splice(b,0,String(from));return ids;}

// Native haptics are optional, follow Android's system feedback preference, and are throttled.
var lastHapticAt=0;
function nativeHaptic(kind){if(App.platform!=="android"||!App.ready||Date.now()-lastHapticAt<110)return;lastHapticAt=Date.now();call("device.haptic",{kind:kind||"tick"}).catch(function(){});}
document.addEventListener("click",function(e){if(e.isTrusted&&e.target.closest&&e.target.closest(".choice-option,.custom-select,.switch,.category-filter .chip,.nav-item"))nativeHaptic("tick");},true);

/* v1.0.0 common interaction helpers */
function bindHoldAction(node, click, hold){var start=null,timer=0,held=false;function clear(){clearTimeout(timer);start=null;}node.onpointerdown=function(e){if(e.button!==0||e.target.closest("button,input,.poster-action-cover"))return;held=false;start=[e.clientX,e.clientY];timer=setTimeout(function(){held=true;clear();hold();},550);};node.onpointermove=function(e){if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>10)clear();};node.onpointerup=node.onpointercancel=node.onpointerleave=clear;node.oncontextmenu=function(e){e.preventDefault();if(!held){held=true;clear();hold();}};node.onclick=function(e){if(e.target.closest("button,input")&&e.target!==node)return;if(held){held=false;return;}click();};}
var buttonHelp={back:"返回上一页",search:"搜索",add:"添加",threads:"下载设置", "cache-delete-all":"删除全部缓存", "p-back":"返回上一页", "p-timer":"定时关闭", "p-cast":"DLNA 投屏", "p-fav":"收藏或取消收藏", "p-cache":"缓存剧集", "p-more":"播放设置", "c-play":"播放 / 暂停", "c-next":"下一集", "c-speed":"播放倍速", "c-dm":"弹幕设置", "c-ep":"选集与线路", "c-fs":"全屏 / 退出全屏",lock:"锁定 / 解锁控件", "c-volume":"音量（滚轮或点击调节）"};
document.addEventListener("click",function(e){
  if(!isDesktop()||!(window.Player&&Player.active))return;
  var b=e.target.closest(".player-stage button,.player-stage .p-title,.player-info button,.player-info .pi-title,.player-info .episode-expand,.sheet button,.sheet .set-item.clickable,.sheet .custom-select");
  if(b&&(e.isTrusted||!window.PlayerMenuAnchor)){var r=b.getBoundingClientRect();if(r.width&&r.height)window.PlayerMenuAnchor=b;}
},true);
var iconHelp={plus:"添加",heartO:"收藏",monitor:"投屏",grid:"网格与集数",chevLeft:"上一项",back:"返回",close:"关闭",search:"搜索",add:"添加",trash:"删除",edit:"编辑",more:"更多操作",check:"确认",chevRight:"展开",chevDown:"展开选项",chevUp:"收起",up:"上移",down:"下移",refresh:"刷新",heart:"收藏",download:"缓存",settings:"设置",play:"播放",pause:"暂停",skip:"下一集",tv:"投屏",info:"详情",tune:"筛选与设置",lock:"锁定",unlock:"解锁",volume:"音量",speed:"倍速",fullscreen:"全屏",drag:"拖动排序",copy:"复制",history:"历史记录",home:"首页",menu:"菜单"};
var toolTip=null,tipTarget=null;document.addEventListener("pointerover",function(e){if(!isDesktop()||e.pointerType==="touch")return;var b=e.target.closest("button,[role=button],.icon-btn,.switch");if(!b||b===tipTarget)return;if(b.closest("[data-no-tip],.kc-card,.kernel-card,.src-v6-item,.src-v6-with-kids"))return;var label=b.getAttribute("aria-label")||b.title||buttonHelp[b.id]||b.innerText.trim()||iconHelp[(b.querySelector("[data-icon]")||{getAttribute:function(){return "";}}).getAttribute("data-icon")];if(!label)return;tipTarget=b;if(!toolTip){toolTip=el('<div class="desktop-tooltip" role="tooltip"></div>');document.body.appendChild(toolTip);}toolTip.textContent=label;toolTip.classList.add("shown");var r=b.getBoundingClientRect();toolTip.style.left=Math.max(6,Math.min(innerWidth-toolTip.offsetWidth-6,r.left+(r.width-toolTip.offsetWidth)/2))+"px";toolTip.style.top=(r.top>toolTip.offsetHeight+10?r.top-toolTip.offsetHeight-8:r.bottom+8)+"px";});document.addEventListener("pointerout",function(e){if(tipTarget&&!tipTarget.contains(e.relatedTarget)){tipTarget=null;if(toolTip)toolTip.classList.remove("shown");}});document.addEventListener("pointerdown",function(){if(toolTip)toolTip.classList.remove("shown");},true);
function enhanceRange(input){if(input.dataset.customSlider)return;input.dataset.customSlider="1";var parent=input.parentNode;if(!parent)return;var shell=el('<div class="custom-range"><div class="custom-range-track"><i></i><b></b></div></div>');parent.insertBefore(shell,input);shell.appendChild(input);function draw(){var min=Number(input.min||0),max=Number(input.max||100);shell.style.setProperty("--range-pct",Math.max(0,Math.min(100,(Number(input.value)-min)/Math.max(.0001,max-min)*100))+"%");shell.classList.toggle("disabled",input.disabled);}function position(e){var r=shell.getBoundingClientRect(),min=Number(input.min||0),max=Number(input.max||100),step=Number(input.step)||1;input.value=String(Math.max(min,Math.min(max,min+Math.round((Math.max(0,Math.min(1,(e.clientX-r.left-9)/Math.max(1,r.width-18)))*(max-min))/step)*step)));draw();input.dispatchEvent(new Event("input",{bubbles:true}));}shell.addEventListener("pointerdown",function(e){if(input.disabled||e.button!==0)return;e.preventDefault();input.focus();shell.setPointerCapture(e.pointerId);position(e);});shell.addEventListener("pointermove",function(e){if(shell.hasPointerCapture(e.pointerId))position(e);});shell.addEventListener("pointerup",function(e){if(shell.hasPointerCapture(e.pointerId)){position(e);input.dispatchEvent(new Event("change",{bubbles:true}));}});shell.addEventListener("pointercancel",function(){input.dispatchEvent(new Event("change",{bubbles:true}));});input.addEventListener("input",draw);input.addEventListener("change",draw);var descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value");Object.defineProperty(input,"value",{get:function(){return descriptor.get.call(input);},set:function(v){descriptor.set.call(input,v);draw();},configurable:true});draw();}
var rangeObserver=new MutationObserver(function(records){records.forEach(function(r){r.addedNodes.forEach(function(n){if(n.nodeType!==1)return;if(n.matches('input[type=range]'))enhanceRange(n);n.querySelectorAll('input[type=range]').forEach(enhanceRange);});});});rangeObserver.observe(document.body,{childList:true,subtree:true});

function animateSharedCover(node, navigate){if(!isDesktop()||!node||matchMedia("(prefers-reduced-motion: reduce)").matches||!node.animate){navigate();return;}var a=node.getBoundingClientRect(),copy=node.cloneNode(true);navigate();var dest=document.querySelector("#page .detail-cover");if(!dest||!a.width||!a.height)return;var b=dest.getBoundingClientRect();if(!b.width||!b.height)return;copy.style.cssText="position:fixed;pointer-events:none;z-index:9999;overflow:hidden;left:"+a.left+"px;top:"+a.top+"px;width:"+a.width+"px;height:"+a.height+"px;transform-origin:top left;";document.body.appendChild(copy);var animation=copy.animate([{transform:"none",opacity:1},{transform:"translate("+(b.left-a.left)+"px,"+(b.top-a.top)+"px) scale("+(b.width/a.width)+","+(b.height/a.height)+")",opacity:.2}],{duration:230,easing:"cubic-bezier(.2,.7,.2,1)"});animation.onfinish=animation.oncancel=function(){copy.remove();};}

function episodeOrderButton(onChange,initial){var reversed=!!initial;var b=el('<button type="button" class="btn btn-sm episode-order"></button>');function draw(){b.textContent=reversed?"↓ 倒序":"↑ 正序";b.setAttribute("aria-pressed",String(reversed));}draw();b.onclick=function(e){e.stopPropagation();reversed=!reversed;draw();onChange(reversed);};return b;}

// A layout width preference is committed only when the user applies it.
function applyLayoutWidth(){var n=Math.max(60,Math.min(100,Number(Settings.get("layoutWidth",100))||100));document.documentElement.style.setProperty("--layout-width",n+"%");document.documentElement.style.setProperty("--list-scale",n/100);}
function openAppShortcut(v){var page=typeof v==="string"?v:v&&v.page;if(!App.ready||!Router.current||!/^(search|downloads)$/.test(page||""))return;if(Router.current.page===page)return;while(Overlays.length&&closeTopOverlay()){}Router.reset("home");Router.push(page);}
Events.on("appShortcut",openAppShortcut);
// Android system back is dispatched by AndroidX; no competing in-app edge gesture.
Events.on("playerInsets",function(v){if(Router.current&&Router.current.page==="player")document.documentElement.style.setProperty("--player-status",(Number(v&&v.top)||0)+"px");});
Events.on("statusInset",function(v){applyStatusInset(v&&v.top);});
Events.on("shortcutAvailable",function(){if(App.ready)call("device.takeShortcut").then(openAppShortcut).catch(function(){});});

function watchDramaKey(source,drama){return String(drama&&drama.id||String(source||"")+":title:"+String(drama&& (drama.title||drama.name)||"影视"));}
function episodeProgressKey(source,drama,chapter,cacheId){return watchDramaKey(source,drama)+"|"+String(chapter&&chapter.id!=null&&String(chapter.id)!==""?chapter.id:chapter&&chapter.title?"title:"+chapter.title:chapter&&chapter.currentEpisode!=null?"episode:"+chapter.currentEpisode:"cache:"+(cacheId||chapter&&chapter.offlineCacheId||"unknown"));}

// Mouse wheel over horizontal overflow: preserve native vertical scrolling elsewhere.
document.addEventListener("wheel",function(e){if(!isDesktop()||e.defaultPrevented||e.ctrlKey||e.target.closest(".library-date-tabs,input,textarea,select,.player-stage"))return;var delta=e.deltaY;if(!delta||Math.abs(e.deltaX)>Math.abs(delta))return;for(var n=e.target;n&&n!==document.body;n=n.parentElement){if(n.scrollWidth-n.clientWidth<3)continue;var css=getComputedStyle(n);if(!/auto|scroll/.test(css.overflowX))continue;var old=n.scrollLeft,amount=delta*(e.deltaMode===1?16:e.deltaMode===2?n.clientWidth:1);n.scrollLeft+=amount;if(Math.abs(old-n.scrollLeft)>.5){e.preventDefault();return;}}},{passive:false});

/* Poster actions operate only on displayed images. No extra source/verification requests. */
function bindTitleCopy(node,title){if(!node||!title)return;node.classList.add("copyable-title");node.tabIndex=0;node.setAttribute("role","button");node.title="点击复制名称";function copy(){call("device.copy",{text:String(title)}).then(function(){toast("已复制名称");}).catch(function(e){toast(e.message);});}node.onclick=copy;node.onkeydown=function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();copy();}};}
function saveDisplayedPoster(anchor,d){
  var img=anchor.matches("img")?anchor:anchor.querySelector("img");if(!img||!img.complete||!img.naturalWidth||getComputedStyle(img).display==="none")return Promise.reject(new Error("图片尚未成功加载"));
  return new Promise(function(resolve,reject){try{var c=document.createElement("canvas"),scale=Math.min(1,Math.sqrt(3500000/(img.naturalWidth*img.naturalHeight)));c.width=Math.max(1,Math.floor(img.naturalWidth*scale));c.height=Math.max(1,Math.floor(img.naturalHeight*scale));c.getContext("2d").drawImage(img,0,0,c.width,c.height);c.toBlob(function(blob){if(!blob||blob.size>8*1024*1024){reject(new Error("图片过大或无法编码"));return;}var reader=new FileReader();reader.onerror=function(){reject(new Error("无法读取图片"));};reader.onload=function(){call("device.savePoster",{name:String(d.title||d.name||"影视封面").slice(0,80),png:String(reader.result).split(",")[1]}).then(resolve,reject);};reader.readAsDataURL(blob);},"image/png");}catch(e){reject(new Error("当前图片不允许导出或无法读取"));}});
}
function posterMenu(anchor,d,extra){var body=el('<div class="scope-menu-list poster-actions"></div>');if(extra)body.appendChild(extra);var sh=sheet({title:extra?"影片信息":"影视菜单",body:body,menuAnchor:anchor});var save=el('<button class="app-menu-option">'+icon("download")+'<span>保存图片</span></button>'),copy=el('<button class="app-menu-option">'+icon("copy")+'<span>复制名称</span></button>');save.onclick=function(){sh.close();saveDisplayedPoster(anchor,d).catch(function(e){toast(e.message);});};copy.onclick=function(){sh.close();call("device.copy",{text:String(d.title||d.name||"")}).then(function(){toast("已复制名称");}).catch(function(e){toast(e.message);});};body.append(save,copy);return sh;}
function bindPosterActions(cover,d){if(cover.__posterBound)return;cover.__posterBound=true;var host=cover.closest(".card")||cover, timer=0,start=null,suppress=0;cover.classList.add("poster-action-cover");function cancel(){clearTimeout(timer);start=null;}function open(){cancel();if(!host.isConnected)return;suppress=Date.now()+1000;nativeHaptic("long");posterMenu(cover,d);}
  cover.addEventListener("pointerdown",function(e){if(e.button!==0||isDesktop())return;cancel();start={x:e.clientX,y:e.clientY};timer=setTimeout(open,520);});cover.addEventListener("pointermove",function(e){if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)cancel();});["pointerup","pointercancel","pointerleave"].forEach(function(n){cover.addEventListener(n,cancel);});host.addEventListener("contextmenu",function(e){e.preventDefault();e.stopImmediatePropagation();if(Date.now()>=suppress)open();});host.addEventListener("click",function(e){if(Date.now()<suppress){e.preventDefault();e.stopImmediatePropagation();}},true);
}
Events.on("posterSaved",function(v){if(v&&v.ok)toast("图片已保存");else if(v&&v.error)toast(v.error);});

// Cache indicators use original source + drama + episode identity, never collection titles.
var EpisodeCacheStatus={items:new Map(),pending:false};
function cacheIdentity(source,drama,chapter){return JSON.stringify([String(source||""),String(drama&&(drama.id||drama.title)||""),String(chapter&&(chapter.id||chapter.title||chapter.currentEpisode)||"")]);}
function episodeCacheBadge(node,source,drama,chapter){var mark=document.createElement("small");mark.className="episode-cache-badge";mark.dataset.cacheEpisode=cacheIdentity(source,drama,chapter);if(chapter&&chapter.offlineCacheId)mark.dataset.local="1";node.appendChild(mark);updateEpisodeCacheBadge(mark);}
function updateEpisodeCacheBadge(mark){var st=mark.dataset.local?"completed":EpisodeCacheStatus.items.get(mark.dataset.cacheEpisode);mark.textContent=st==="completed"?"本地":st==="queued"||st==="downloading"?"下载中":st==="paused"?"已暂停":"";mark.hidden=!mark.textContent;mark.classList.toggle("local",st==="completed");}
function pollEpisodeCache(){if(!App.ready||EpisodeCacheStatus.pending||!document.querySelector("[data-cache-episode]"))return;EpisodeCacheStatus.pending=true;call("downloads.list").then(function(ts){var map=new Map();(ts||[]).forEach(function(t){var k=cacheIdentity(t.source,t.drama,t.chapter);if(map.get(k)!=="completed")map.set(k,t.status);});EpisodeCacheStatus.items=map;document.querySelectorAll("[data-cache-episode]").forEach(updateEpisodeCacheBadge);}).catch(function(){}).finally(function(){EpisodeCacheStatus.pending=false;});}
setInterval(pollEpisodeCache,1800);

/* Windows remote kernels (libVLC / MPV / VLC) + external kernels. Decoded frames render into DOM canvas. */
var WindowsKernel = (function(){
  var builtin=window.Hls, loaded={}, nativeIds=["libvlc","mpv","vlc"];
  function selection(){
    if(App.platform!=="windows")return "default";
    var s=Settings.get("windowsKernel","libvlc");
    if(!s||s==="default"||s==="hls"||s==="dash"||s==="shaka")s="libvlc";
    return s;
  }
  function normalizeStored(id){
    if(id==="web")return "web";
    return (nativeIds.indexOf(id)!==-1||String(id||"").indexOf("ext_")===0)?id:"libvlc";
  }
  function allIds(){
    var ex=Settings.get("windowsExternalKernelIds",[])||[];
    return nativeIds.concat(ex.filter(function(x){return typeof x==="string";}));
  }
  function load(id){if(!builtin)builtin=window.Hls;if(id==="default")return Promise.resolve(builtin||window.Hls);if(loaded[id])return loaded[id];
    var p=call("kernels.url",{id:id}).then(function(url){return new Promise(function(resolve,reject){var script=document.createElement("script");script.src=url;script.onload=function(){var lib=id==="hls"?window.Hls:id==="dash"?window.dashjs:window.shaka;if(id==="hls"&&builtin)window.Hls=builtin;script.remove();if(lib)resolve(lib);else reject(Error("内核没有导出预期接口"));};script.onerror=function(){script.remove();reject(Error("无法加载已安装内核"));};document.head.appendChild(script);});});loaded[id]=p.catch(function(e){delete loaded[id];throw e;});return loaded[id];}
  return {selection:selection,normalizeStored:normalizeStored,nativeIds:nativeIds,allIds:allIds,load:load,builtin:function(){return builtin||window.Hls;},forget:function(id){delete loaded[id];}};
})();

var KernelCenter = (function(){
  var JSON_URL='https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/windows_player_kernel.json';
  var tasks={}, engines=[], title='Windows播放器内核', fromNet=true, catalogError='';
  var subs=[], timer=0, pollBusy=false;

  function isActiveStatus(s){return s==='downloading'||s==='connecting'||s==='extracting';}
  function anyActive(){return Object.keys(tasks).some(function(k){return isActiveStatus(tasks[k].status);});}
  function taskOf(id){return tasks[id]||{id:id,status:'idle',bytes:0,total:0,speed:0,error:''};}
  function kernelOf(id){for(var i=0;i<engines.length;i++)if(engines[i].id===id)return engines[i];return null;}
  function fmtBytes(n){n=Number(n)||0;if(n>=1073741824)return (n/1073741824).toFixed(2)+' GB';if(n>=1048576)return (n/1048576).toFixed(1)+' MB';if(n>=1024)return (n/1024).toFixed(0)+' KB';return n+' B';}
  function fmtSpeed(b){b=Number(b)||0;if(b<=0)return '0 KB/s';return fmtBytes(b)+'/s';}

  function ingestTasks(arr){
    var next={}, statusChanged=false, doneIds=[], prev=tasks;
    (arr||[]).forEach(function(t){if(t&&t.id)next[t.id]=t;});
    var keys={};Object.keys(prev).forEach(function(k){keys[k]=1;});Object.keys(next).forEach(function(k){keys[k]=1;});
    Object.keys(keys).forEach(function(id){
      var a=prev[id],b=next[id];
      var sa=a?a.status:'idle',sb=b?b.status:'idle';
      if(sa!==sb)statusChanged=true;
      if(sb==='done'&&sa!=='done')doneIds.push(id);
    });
    tasks=next;
    return {statusChanged:statusChanged,doneIds:doneIds};
  }
  function ingestEngines(res){
    if(res&&Array.isArray(res.kernels)){
      engines=res.kernels;
      var extIds=[], extMap={};
      engines.forEach(function(k){if(k.external){extIds.push(k.id);extMap[k.id]={engine:k.engine||'libvlc',name:k.name};}});
      Settings.set("windowsExternalKernelIds",extIds);
      Settings.set("windowsExternalKernelMap",extMap);
      var firstRemote=engines.filter(function(k){return !k.external;})[0];
      if(firstRemote&&firstRemote.fileName)title='Windows播放器内核';
    }
    if(res&&res.downloads)ingestTasks(res.downloads);
  }
  function refresh(){
    return call("winPlayer.engines").then(function(r){ingestEngines(r);return r;}).catch(function(){return null;});
  }
  function notify(s){subs.slice().forEach(function(sub){if(sub.root&&!sub.root.isConnected)return;try{sub.fn(s);}catch(e){}});}
  function ensureTimer(){
    if(timer)return;
    timer=setInterval(tick,450);
  }
  function tick(){
    subs=subs.filter(function(s){return !s.root||s.root.isConnected;});
    if(!subs.length&&!anyActive()){clearInterval(timer);timer=0;return;}
    if(pollBusy)return;pollBusy=true;
    call("winPlayer.downloads").then(function(r){
      var ing=ingestTasks(r&&r.tasks);
      if(ing.doneIds.length||ing.statusChanged){
        refresh().then(function(){notify({structural:true,doneIds:ing.doneIds});});
      }else notify({structural:false,doneIds:[]});
    }).catch(function(){}).finally(function(){pollBusy=false;});
  }
  function subscribe(root,fn){var sub={root:root,fn:fn};subs.push(sub);ensureTimer();return function(){subs=subs.filter(function(x){return x!==sub;});};}

  function start(id){var p=call("winPlayer.downloadKernel",{id:id});ensureTimer();return p.then(function(r){return pollOnce(r);});}
  function pause(id){return call("winPlayer.pauseKernelDownload",{id:id}).then(function(r){ingestSingle(r&&r.task);ensureTimer();notify({structural:true,doneIds:[]});return r;});}
  function resume(id){var p=call("winPlayer.resumeKernelDownload",{id:id});ensureTimer();return p.then(function(r){ingestSingle(r&&r.task);notify({structural:true,doneIds:[]});return r;});}
  function cancel(id){return call("winPlayer.cancelKernelDownload",{id:id}).then(function(r){delete tasks[id];ensureTimer();notify({structural:true,doneIds:[]});setTimeout(function(){refresh().then(function(){notify({structural:true,doneIds:[]});});},500);return r;});}
  function pollOnce(r){if(r&&r.task)ingestSingle(r.task);ensureTimer();notify({structural:true,doneIds:[]});return r;}
  function ingestSingle(t){if(t&&t.id){tasks[t.id]=t;}}

  function removeExternal(id){return call("winPlayer.removeExternalKernel",{id:id}).then(function(r){return refresh().then(function(){notify({structural:true,doneIds:[]});return r;});});}
  function deleteKernel(id){return call("winPlayer.deleteKernel",{id:id}).then(function(r){return refresh().then(function(){notify({structural:true,doneIds:[]});return r;});});}
  function addExternalPick(mode,name){
    return call("winPlayer.pickExternalKernel",{mode:mode||"dir",name:name||""}).then(function(r){
      if(r&&(r.cancelled||r.error))return r;
      return refresh().then(function(){notify({structural:true,doneIds:[]});return r;});
    });
  }
  function addExternalPath(path,name){
    return call("winPlayer.addExternalKernel",{path:path,name:name||""}).then(function(r){
      return refresh().then(function(){notify({structural:true,doneIds:[]});return r;});
    });
  }
  function refreshRemote(){return call("winPlayer.refreshCatalog").then(function(r){fromNet=!(r&&r.fromNetwork===false);if(r&&r.catalogError)catalogError=r.catalogError;ingestEngines(r);if(r&&r.kernels)engines=r.kernels;notify({structural:true,doneIds:[]});return r;});}

  function openAddExternalMenu(onDone){
    chooseSheet("添加外部内核",[
      {v:"dir",label:"选择外部内核文件夹"},
      {v:"dll",label:"选择 libvlc.dll / libmpv-2.dll 文件"},
      {v:"manual",label:"手动输入目录或 DLL 路径"}
    ],"dir",function(v){
      if(v==="manual"){
        var body=el('<div class="kc-manual-box"><p class="ps-note">输入包含 libvlc.dll（含 plugins）或 libmpv-2.dll 的文件夹完整路径，或直接选择 DLL 文件路径。</p><input type="text" class="kc-path-input" placeholder="例如 D:\\\\Kernels\\\\libvlc 或 D:\\\\mpv\\\\libmpv-2.dll" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:12px;border:1px solid var(--line);background:var(--surface2);color:var(--text);font-size:13px;margin:8px 0 12px;"><button type="button" class="btn btn-primary btn-block kc-path-ok">确认添加</button></div>');
        var sh=sheet({title:"手动添加外部内核",body:body});
        body.querySelector(".kc-path-ok").onclick=function(){
          var val=body.querySelector(".kc-path-input").value.trim();
          if(!val)return toast("请输入路径");
          addExternalPath(val,"").then(function(r){
            if(r&&r.error)return toast(r.error||"添加失败",3200);
            var k=r&&(r.kernel||(r.data&&r.data.kernel));toast("已添加外部内核："+((k&&k.name)||val),2200);sh.close();if(onDone)onDone(r);
          }).catch(function(e){toast(e.message||"添加失败");});
        };
        return;
      }
      addExternalPick(v,"").then(function(r){
        if(!r||r.cancelled)return;
        if(r.error)return toast(r.error||"添加失败",3400);
        var k=r.kernel||(r.data&&r.data.kernel);toast("已添加外部内核："+((k&&k.name)||"外部内核"),2200);if(onDone)onDone(r);
      }).catch(function(e){toast(e.message||"添加失败",3000);});
    });
  }

  /* Clean custom-drawn kernel cards: monogram avatar, concise info, single CTA or compact menu. */
  var BOOT_IDS = ["libvlc","mpv","vlc"];
  var TONES = { libvlc:"kc-tone-a", mpv:"kc-tone-b", vlc:"kc-tone-c" };
  var MONO = { libvlc:"LV", mpv:"MP", vlc:"VL" };

  function readyNativeIds(){
    return BOOT_IDS.filter(function(id){var k=kernelOf(id);return !!(k && k.downloaded && k.available!==false);});
  }
  function applyKernel(id){
    Settings.set("windowsKernel",id);Settings.data.windowsKernel=id;
    try{ if(window.Events) Events.fire("windowsKernelChanged",{id:id}); }catch(_){}
  }
  function isKernelReady(k){return !!(k && k.downloaded && k.available!==false);}
  function ensureSelectedReady(){
    var cur=WindowsKernel.selection();
    if(cur==="web")return cur;
    var ck=kernelOf(cur);
    if(isKernelReady(ck))return cur;
    var rn=readyNativeIds();
    if(rn.length){applyKernel(rn[0]);return rn[0];}
    var ex=engines.filter(function(k){return k.external && isKernelReady(k);})[0];
    if(ex){applyKernel(ex.id);return ex.id;}
    return cur;
  }
  function checkReady(){
    return refresh().then(function(){
      var cur=WindowsKernel.selection(), ck=kernelOf(cur), rn=readyNativeIds();
      var extReady=engines.some(function(k){return k.external && isKernelReady(k);});
      return {anyReady:rn.length>0||extReady, nativeReady:rn, selectedReady:isKernelReady(ck)};
    });
  }
  function startMissingAll(){
    return refresh().then(function(){
      var jobs=[];
      BOOT_IDS.forEach(function(id){
        var k=kernelOf(id), t=taskOf(id);
        if(isKernelReady(k)||isActiveStatus(t.status))return;
        jobs.push(start(id).catch(function(e){return {error:(e&&e.message)||"启动下载失败"};}));
      });
      return Promise.all(jobs);
    });
  }

  // Global startup monitor: once downloads are running, first completed kernel becomes default.
  var bootMon = { unsub:null, doneOrder:[], applied:false };
  function startBootMonitor(fresh){
    if(bootMon.unsub){if(!fresh)return;bootMon.unsub();bootMon.unsub=null;}
    bootMon.doneOrder=[];bootMon.applied=false;
    bootMon.unsub=subscribe(document.body,function(ev){
      if(ev&&Array.isArray(ev.doneIds))ev.doneIds.forEach(function(id){if(BOOT_IDS.indexOf(id)!==-1&&bootMon.doneOrder.indexOf(id)<0)bootMon.doneOrder.push(id);});
      var rn=readyNativeIds();
      var inOrder=bootMon.doneOrder.filter(function(id){return BOOT_IDS.indexOf(id)!==-1&&rn.indexOf(id)!==-1;});
      // Only kernels that genuinely finished downloading in this session count (never pre-installed ones).
      if(!bootMon.applied && inOrder.length){
        var pick=inOrder[0];
        bootMon.applied=true;
        applyKernel(pick);
        var nm=(kernelOf(pick)&&kernelOf(pick).name)||pick;
        toast("「"+nm+"」播放内核已下载完成，已自动设为默认播放内核",2600);
      }
      // Clean up global monitor once all builtin kernels are ready or all activity has settled after applying.
      if((rn.length===BOOT_IDS.length&&!anyActive())||(bootMon.applied&&!anyActive())){
        if(bootMon.unsub){bootMon.unsub();bootMon.unsub=null;}
      }
    });
  }
  function bootAutoDownload(){
    if(App.platform!=="windows")return Promise.resolve({platform:"skip"});
    return refresh().then(function(){
      var rn=readyNativeIds();
      if(rn.length){ensureSelectedReady();return {autoStarted:false,ready:rn};}
      startBootMonitor(true);
      return startMissingAll().then(function(){return {autoStarted:true};});
    });
  }

  function shortName(k){return (k&&(k.name||k.title))||k.id;}
  function verText(k){
    if(k.external)return "外部内核";
    var f=k.fileName||"";
    var m=f.match(/(\d+\.\d+(?:\.\d+)*)/);
    return m?("v"+m[1]):"内核包";
  }
  function subLineFor(k,t){
    if(k.external){
      if(k.available===false)return "外部路径不可用，请检查原文件位置";
      return "外部内核 · 本机已添加";
    }
    if(t.status==='error')return "下载失败：" + String(t.error||"网络异常，可点击重试").slice(0,34);
    if(t.status==='paused')return "下载已暂停 · 支持断点继续下载";
    if(t.status==='extracting')return "正在自动解压并安装内核文件…";
    if(t.status==='connecting')return "正在连接下载服务器…";
    if(t.status==='downloading')return "正在下载内核安装包…";
    if(isKernelReady(k))return k.id==='libvlc'?"经典原生解码内核 · 兼容性强":k.id==='mpv'?"轻量高性能解码内核 · 起播迅速":"桌面增强内核 · 硬件解码稳定";
    return "远程内核包 · 下载完成后自动解压安装";
  }
  function badgeInfo(k,t){
    var st=t.status;
    if(st==='extracting')return {cls:"is-busy",txt:"解压安装中"};
    if(st==='downloading'||st==='connecting')return {cls:"is-busy",txt:"下载中"};
    if(st==='paused')return {cls:"is-pause",txt:"已暂停"};
    if(st==='error')return {cls:"is-err",txt:"下载失败"};
    if(isKernelReady(k))return {cls:"is-ok",txt:k.external?"外部可用":"已就绪"};
    return {cls:"is-none",txt:"未下载"};
  }

  function renderListInto(container, opts){
    opts=opts||{};
    var mode=opts.context||"panel";
    var curAuto={};
    var lastStatusSig='';

    function orderedIds(){
      var ex=engines.filter(function(k){return k.external;}).map(function(k){return k.id;});
      return BOOT_IDS.concat(ex);
    }
    function currentSig(){
      return WindowsKernel.selection()+'#'+orderedIds().map(function(id){var k=kernelOf(id);return (k&&k.downloaded?1:0)+':'+(k&&k.available===false?0:1)+':'+taskOf(id).status;}).join(',');
    }

    function addMenuOpt(body, sh, ic, label, cls, fn){
      var b=el('<button type="button" class="app-menu-option kc-menu-opt '+cls+'">'+icon(ic)+'<span>'+esc(label)+'</span></button>');
      b.onclick=function(e){e.stopPropagation();sh.close();setTimeout(fn,20);};
      body.appendChild(b);
    }

    function doDelete(k){
      confirmDlg({title:"删除播放内核",body:"确定删除已下载的「"+shortName(k)+"」内核文件？若当前正在使用该内核，建议先切换其它内核。",danger:true,okText:"删除内核"}).then(function(ok){
        if(!ok)return;
        deleteKernel(k.id).then(function(r){
          if(r&&(r.ok===false||r.error)){toast(r.error||"删除失败");return;}
          if(WindowsKernel.selection()===k.id){
            var rn=readyNativeIds().filter(function(x){return x!==k.id;});
            if(rn[0])applyKernel(rn[0]);
            if(opts.onSelect)opts.onSelect(WindowsKernel.selection());
          }
          toast("已删除内核："+shortName(k));build();
        }).catch(function(e){toast(e.message||"删除失败");});
      });
    }
    function doRemoveExt(k){
      confirmDlg({title:"移除外部内核记录",body:"将从软件中移除「"+shortName(k)+"」外部内核引用，不会删除您磁盘上的原文件。",okText:"移除记录"}).then(function(ok){
        if(!ok)return;
        removeExternal(k.id).then(function(){
          if(WindowsKernel.selection()===k.id){
            var rn=readyNativeIds();
            applyKernel(rn[0]||"libvlc");
          }
          toast("已移除外部内核记录");build();
        }).catch(function(e){toast(e.message||"操作失败");});
      });
    }
    function doReinstall(k){
      var t=taskOf(k.id);
      if(isActiveStatus(t.status)){toast("该内核正在下载中");return;}
      curAuto[k.id]={armedAt:Date.now(),ran:true};
      var p=deleteKernel(k.id).then(function(){return start(k.id);});
      p.then(function(r){if(r&&r.error)toast(r.error);else toast("已开始重新下载「"+shortName(k)+"」",1600);})
       .catch(function(e){toast(e.message||"下载失败");});
    }

    function openCardMenu(anchor, k){
      var menuBody=el('<div class="scope-menu-list kc-menu-list"></div>');
      var sh=sheet({title:shortName(k)+" · 内核选项",body:menuBody,menuAnchor:anchor,menuWidth:248});
      var t=taskOf(k.id), ready=isKernelReady(k), sel=WindowsKernel.selection()===k.id;
      if(ready && !sel){
        addMenuOpt(menuBody, sh, "check", "设为默认内核", "kc-menu-use", function(){chooseKernel(k);});
      }
      if(!k.external){
        if(isActiveStatus(t.status)){
          addMenuOpt(menuBody, sh, "pause", "暂停下载", "kc-menu-pause", function(){pause(k.id).catch(function(e){toast(e.message);});});
        } else if(t.status==='paused'){
          addMenuOpt(menuBody, sh, "play", "继续下载", "kc-menu-resume", function(){resume(k.id).catch(function(e){toast(e.message);});});
        }
        if(t.status!=='idle'||!ready){
          if(isActiveStatus(t.status)||t.status==='paused'||t.status==='error'){
            addMenuOpt(menuBody, sh, "close", "取消下载任务", "kc-menu-cancel", function(){cancel(k.id).catch(function(e){toast(e.message);});});
          }
        }
        if(!isActiveStatus(t.status)){
          addMenuOpt(menuBody, sh, "refresh", ready?"重新下载内核":"重新下载", "kc-menu-reinstall", function(){doReinstall(k);});
        }
      }
      if(ready && !k.external){
        addMenuOpt(menuBody, sh, "trash", "删除内核文件", "kc-menu-delete kc-danger-opt", function(){doDelete(k);});
      }
      if(k.external){
        addMenuOpt(menuBody, sh, "trash", "移除外部内核记录", "kc-menu-remove-ext kc-danger-opt", function(){doRemoveExt(k);});
      }
      addMenuOpt(menuBody, sh, "download", "查看下载任务与速度", "kc-menu-dialog", function(){openKernelDialog({mode:"manage"});});
    }

    function chooseKernel(k){
      if(!isKernelReady(k))return;
      applyKernel(k.id);
      toast("已切换至「"+shortName(k)+"」内核",1600);
      build();
      if(opts.onSelect)opts.onSelect(k.id);
    }

    function mkMiniBtn(cls, ic, label, fn){
      var b=el('<button type="button" class="kc-mini-btn '+cls+'">'+(ic?icon(ic):'')+'<span>'+esc(label)+'</span></button>');
      b.onclick=function(e){e.stopPropagation();fn();};
      return b;
    }

    function renderDlZone(k, zone, t){
      zone.replaceChildren();
      var st=t.status, active=isActiveStatus(st), paused=st==='paused', err=st==='error';
      var barWrap=el('<div class="kc-bar'+(st==='extracting'?' indeterminate':'')+'"><i></i></div>');
      var pct=t.total>0?Math.min(100,Math.round((Number(t.bytes)||0)/Number(t.total)*100)):((st==='done'||st==='extracting')?100:0);
      barWrap.firstChild.style.width=(st==='extracting'?100:pct)+'%';
      if(active||paused)zone.appendChild(barWrap);

      var row=el('<div class="kc-dl-row"></div>');
      var hint=el('<span class="kc-dl-hint"></span>');
      hint.textContent=subLineFor(k,t);
      row.appendChild(hint);

      if(active){
        var stats=el('<div class="kc-dl-inline-stats"><span class="kc-pct">'+(st==='extracting'?'解压中':pct+'%')+'</span><span class="kc-bytes">'+(t.bytes?fmtBytes(t.bytes):'0 MB')+(t.total?' / '+fmtBytes(t.total):'')+'</span><span class="kc-speed">'+(st==='downloading'?fmtSpeed(t.speed):'')+'</span></div>');
        row.appendChild(stats);
      }
      var btns=el('<div class="kc-inline-btns"></div>');
      if(active){
        btns.appendChild(mkMiniBtn("kc-pause","pause","暂停",function(){pause(k.id).catch(function(e){toast(e.message);});}));
        btns.appendChild(mkMiniBtn("kc-cancel","close","取消",function(){cancel(k.id).catch(function(){});}));
      }else if(paused){
        btns.appendChild(mkMiniBtn("kc-resume kc-primary-mini","play","继续下载",function(){curAuto[k.id]={armedAt:Date.now(),ran:true};resume(k.id).catch(function(e){toast(e.message);});}));
        btns.appendChild(mkMiniBtn("kc-cancel","close","取消",function(){cancel(k.id).catch(function(){});}));
      }else if(err){
        btns.appendChild(mkMiniBtn("kc-start kc-primary-mini","refresh","重试下载",function(){curAuto[k.id]={armedAt:Date.now(),ran:false};start(k.id).catch(function(e){toast(e.message);});}));
        btns.appendChild(mkMiniBtn("kc-cancel","close","清除任务",function(){cancel(k.id).catch(function(){});}));
      }else{
        btns.appendChild(mkMiniBtn("kc-start kc-primary-mini","download","下载内核",function(){
          curAuto[k.id]={armedAt:Date.now(),ran:false};
          start(k.id).then(function(r){if(r&&r.error)toast(r.error);}).catch(function(e){toast(e.message||'下载失败');});
        }));
      }
      row.appendChild(btns);
      zone.appendChild(row);
    }

    function build(){
      var sel=WindowsKernel.selection();
      container.replaceChildren();
      var listBox=el('<div class="kc-list"></div>');
      orderedIds().forEach(function(id){
        var k=kernelOf(id)||{id:id,name:id==='libvlc'?'libVLC':id==='mpv'?'MPV':'VLC',downloaded:false,available:false};
        var t=taskOf(id), ready=isKernelReady(k);
        var card=el('<div class="kernel-card kc-card win-core-card'+(sel===id?' selected':'')+(k.external?' is-external':'')+'" data-kid="'+esc(id)+'" data-no-tip="1"></div>');
        var tone=k.external?'kc-tone-d':(TONES[id]||'kc-tone-a');
        var mark=k.external?'EX':(MONO[id]||'KC');

        var head=el('<div class="kc-head"></div>');
        head.appendChild(el('<div class="kc-mark '+tone+'">'+mark+'</div>'));
        var main=el('<div class="kc-main"><div class="kc-name-row"><strong class="kc-name"></strong><span class="kc-ver"></span><span class="kc-badge"></span></div><div class="kc-desc"></div></div>');
        main.querySelector(".kc-name").textContent=shortName(k);
        main.querySelector(".kc-ver").textContent=verText(k);
        main.querySelector(".kc-desc").textContent=subLineFor(k,t);
        head.appendChild(main);

        var hActs=el('<div class="kc-head-actions"></div>');
        if(ready){
          if(sel===id)hActs.appendChild(el('<span class="kc-cur-pill">'+icon('check')+'<span>使用中</span></span>'));
          else hActs.appendChild(el('<button type="button" class="kc-use-btn">使用</button>'));
        }
        var moreBtn=el('<button type="button" class="kc-more-btn" aria-label="更多内核操作" data-no-tip="1">'+icon('more')+'</button>');
        hActs.appendChild(moreBtn);
        head.appendChild(hActs);

        card.appendChild(head);
        var zone=el('<div class="kc-dl-zone"></div>');
        if(!ready)card.appendChild(zone);

        // Events (stop propagation from inner controls so card click only selects/starts cleanly)
        moreBtn.onclick=function(e){e.stopPropagation();openCardMenu(moreBtn,kernelOf(id)||k);};
        hActs.querySelectorAll(".kc-use-btn").forEach(function(b){b.onclick=function(e){e.stopPropagation();chooseKernel(kernelOf(id)||k);};});
        card.onclick=function(e){
          if(e.target.closest("button"))return;
          if(isKernelReady(k)){chooseKernel(k);return;}
          if(k.external){toast("外部内核路径当前不可用，请检查文件是否移动或移除记录");return;}
          var st=taskOf(k.id).status;
          if(st==='paused'){curAuto[k.id]={armedAt:Date.now(),ran:true};resume(k.id).catch(function(e){toast(e.message);});}
          else if(!isActiveStatus(st)){curAuto[k.id]={armedAt:Date.now(),ran:false};start(k.id).catch(function(e){toast(e.message||'下载失败');});}
        };

        card._zoneKey=null;
        card._zone=zone;
        card._k=k;
        card._update=function(){
          var t2=taskOf(k.id), k2=kernelOf(id)||k;
          var ready2=isKernelReady(k2), sel2=WindowsKernel.selection()===id;
          var badge=badgeInfo(k2,t2), bEl=card.querySelector(".kc-badge");
          bEl.className='kc-badge '+badge.cls;bEl.textContent=badge.txt;
          card.querySelector(".kc-desc").textContent=subLineFor(k2,t2);
          card.classList.toggle("selected",sel2);
          var zKey=ready2?('ready|'+sel2):(t2.status+'|'+(t2.status==='error'?'e':'')+'|'+(sel2?'1':'0'));
          if(!ready2){
            if(!card.contains(card._zone))card.appendChild(card._zone);
            if(card._zoneKey!==zKey){renderDlZone(k2,card._zone,t2);card._zoneKey=zKey;}
            else{
              var bar=card._zone.querySelector(".kc-bar > i");
              var pct=t2.total>0?Math.min(100,Math.round((Number(t2.bytes)||0)/Number(t2.total)*100)):0;
              if(bar){bar.style.width=(t2.status==='extracting'?100:pct)+'%';card._zone.querySelector(".kc-bar").classList.toggle("indeterminate",t2.status==='extracting');}
              var pctEl=card._zone.querySelector(".kc-pct");if(pctEl)pctEl.textContent=t2.status==='extracting'?'解压中':(t2.status==='connecting'?'连接中':(pct+'%'));
              var byEl=card._zone.querySelector(".kc-bytes");if(byEl)byEl.textContent=(t2.bytes?fmtBytes(t2.bytes):'0 MB')+(t2.total?' / '+fmtBytes(t2.total):'');
              var spEl=card._zone.querySelector(".kc-speed");if(spEl)spEl.textContent=t2.status==='downloading'?fmtSpeed(t2.speed):'';
            }
          }else{
            card._zone.remove();card._zoneKey=null;
            card._useKey='ready|'+(sel2?1:0)+'|'+sel;
            // Re-render header action buttons if selection state changed
            var sig='ha|'+(sel2?1:0);
            if(card._haSig!==sig){
              card._haSig=sig;
              hActs.replaceChildren();
              if(sel2)hActs.appendChild(el('<span class="kc-cur-pill">'+icon('check')+'<span>使用中</span></span>'));
              else{var ub=el('<button type="button" class="kc-use-btn">使用</button>');ub.onclick=function(e){e.stopPropagation();chooseKernel(kernelOf(id)||k);};hActs.appendChild(ub);}
              hActs.appendChild(moreBtn);
            }
          }
        };
        card._k=k;
        card._id=id;
        listBox.appendChild(card);
      });
      container.appendChild(listBox);
      lastStatusSig=currentSig();
      syncAll();
    }

    function syncAll(){
      var sig=currentSig();
      if(sig!==lastStatusSig){build();return;}
      var cards=container.querySelectorAll(".kc-card");
      for(var i=0;i<cards.length;i++)if(cards[i]._update)cards[i]._update();
    }

    function checkAutoDone(ev){
      Object.keys(curAuto).forEach(function(id){
        var rec=curAuto[id];if(!rec)return;
        var st=taskOf(id).status;
        if(st==='downloading'||st==='connecting'||st==='extracting'||st==='paused')rec.ran=true;
        if(st==='done'&&(rec.ran||Date.now()-rec.armedAt>1200)){
          delete curAuto[id];
          var nm=(kernelOf(id)&&kernelOf(id).name)||id;
          if(mode!=='page'){
            applyKernel(id);
            toast("内核「"+nm+"」已安装完成，正在使用",2000);
            if(opts.onDownloaded)opts.onDownloaded(id);
          }else{
            if(!isKernelReady(kernelOf(WindowsKernel.selection())))ensureSelectedReady();
            toast("内核「"+nm+"」下载安装完成",2000);
            refresh().then(build);
          }
        }
      });
    }

    var unsub=subscribe(container,function(ev){
      checkAutoDone(ev);
      if(ev&&ev.structural)build();else syncAll();
    });
    build();
    return {refresh:function(){refresh().then(build);},build:build,destroy:unsub,sync:syncAll};
  }

  /* Gorgeous centered modal for kernel download progress / gate before playback. */
  var dlgState=null;
  function openKernelDialog(opts){
    opts=opts||{};
    var mode=opts.mode||"gate";
    if(dlgState&&dlgState.mask.isConnected){
      if(mode==="gate"&&dlgState.mode!=="gate"){
        dlgState.mode="gate";dlgState.onReady=opts.onReady||dlgState.onReady;dlgState.allowWebFallback=!!opts.allowWebFallback;dlgState.onUseWeb=opts.onUseWeb||dlgState.onUseWeb;
        dlgState.titleEl.textContent="准备播放内核";
        dlgState.subEl.textContent="首个就绪的内核将自动应用，并自动进入播放页面";
        dlgState.footMode();
      }
      dlgState.refreshNow();
      document.getElementById("overlay-root").appendChild(dlgState.mask);
      return dlgState.handle;
    }
    var mask=el('<div class="kk-mask" data-no-tip="1"><section class="kk-dialog" role="dialog" aria-modal="true" aria-label="播放内核下载">'+
      '<header class="kk-head">'+
        '<div class="kk-head-ico">'+icon('download')+'</div>'+
        '<div class="kk-head-txt"><div class="kk-kicker">YOUMU NATIVE KERNEL</div><h3 class="kk-title"></h3><p class="kk-sub"></p></div>'+
        '<button type="button" class="kk-close" aria-label="关闭下载窗口">'+icon('close')+'</button>'+
      '</header>'+
      '<div class="kk-summary">'+
        '<div class="kk-sum-top"><span class="kk-sum-label">内核准备进度</span><span class="kk-sum-pct">0%</span></div>'+
        '<div class="kk-sum-bar"><i></i></div>'+
        '<div class="kk-sum-bottom"><span class="kk-sum-ready">正在检测内核状态…</span><span class="kk-sum-speed"></span></div>'+
      '</div>'+
      '<div class="kk-list"></div>'+
      '<footer class="kk-foot"><div class="kk-foot-left"></div><div class="kk-foot-right"></div></footer>'+
    '</section></div>');
    var oroot=document.getElementById('overlay-root')||document.body,maxZ=300;Array.from(oroot.children).forEach(function(n){var nz=Number(n.style.zIndex||0);if(nz>maxZ)maxZ=nz;});mask.style.zIndex=String(maxZ+2);oroot.appendChild(mask);
    var titleEl=mask.querySelector(".kk-title"), subEl=mask.querySelector(".kk-sub");
    var listEl=mask.querySelector(".kk-list"), footLeft=mask.querySelector(".kk-foot-left"), footRight=mask.querySelector(".kk-foot-right");
    var rowMap={}, doneOrder=[], closed=false, finishing=false;
    var stObj={mode:mode,onReady:opts.onReady,onUseWeb:opts.onUseWeb,allowWebFallback:!!opts.allowWebFallback,mask:mask,titleEl:titleEl,subEl:subEl};

    function paintStatic(){
      stObj.titleEl.textContent=stObj.mode==="gate"?"准备播放内核":"播放内核下载管理";
      stObj.subEl.textContent=stObj.mode==="gate"?"正在为您准备原生解码内核，首个就绪的内核将自动应用并进入播放":"实时查看下载进度与速度，支持暂停、继续、取消或下载全部内核";
      paintFoot();
    }
    function mkBtn(cls,label,fn){var b=el('<button type="button" class="kk-btn '+cls+'">'+label+'</button>');b.onclick=function(e){e.stopPropagation();fn();};return b;}
    function paintFoot(){
      footLeft.replaceChildren();footRight.replaceChildren();
      var addB=mkBtn("kk-btn-ghost",icon('plus')+'<span>添加外部内核</span>',function(){
        openAddExternalMenu(function(){refresh().then(function(){paintList(true);paintSummary();});});
      });
      footLeft.appendChild(addB);
      if(stObj.allowWebFallback&&stObj.onUseWeb){
        footLeft.appendChild(mkBtn("kk-btn-text","临时使用网页兼容播放",function(){closeDialog("web");stObj.onUseWeb();}));
      }
      if(stObj.mode==="manage"){
        footRight.appendChild(mkBtn("kk-btn-ghost","下载缺失内核",function(){startMissingAll().then(function(){refresh().then(function(){paintList(true);paintSummary();});});}));
        footRight.appendChild(mkBtn("kk-btn-primary","完成",function(){closeDialog("ok");}));
      }else{
        footRight.appendChild(mkBtn("kk-btn-ghost","后台继续下载",function(){closeDialog("bg");}));
      }
    }
    stObj.footMode=paintFoot;

    function rowCtlKey(k,t){
      return (isKernelReady(k)?"ready":t.status)+"|"+(WindowsKernel.selection()===k.id?1:0);
    }
    function fillRow(k, t){
      var id=k.id, refs=rowMap[id];
      if(!refs){
        var row=el('<div class="kk-item" data-kid="'+esc(id)+'"></div>');
        var tone=k.external?"kc-tone-d":(TONES[id]||"kc-tone-a");
        var ava=el('<div class="kk-ava '+tone+'">'+(k.external?"EX":(MONO[id]||"KC"))+'</div>');
        var info=el('<div class="kk-info">'+
          '<div class="kk-name-row"><strong class="kk-name"></strong><span class="kk-ver"></span><span class="kk-badge"></span></div>'+
          '<div class="kk-desc"></div>'+
          '<div class="kk-bar-wrap"><div class="kk-bar"><i></i></div><div class="kk-stats"><span class="kk-pct">0%</span><span class="kk-bytes"></span><span class="kk-speed"></span></div></div>'+
        '</div>');
        var ctrl=el('<div class="kk-ctrl"></div>');
        info.querySelector(".kk-name").textContent=shortName(k);
        info.querySelector(".kk-ver").textContent=verText(k);
        row.appendChild(ava);row.appendChild(info);row.appendChild(ctrl);
        refs={row:row,ava:ava,nameEl:info.querySelector(".kk-name"),verEl:info.querySelector(".kk-ver"),badgeEl:info.querySelector(".kk-badge"),descEl:info.querySelector(".kk-desc"),barWrap:info.querySelector(".kk-bar-wrap"),barEl:info.querySelector(".kk-bar"),fillEl:info.querySelector(".kk-bar > i"),pctEl:info.querySelector(".kk-pct"),bytesEl:info.querySelector(".kk-bytes"),speedEl:info.querySelector(".kk-speed"),ctrl:ctrl};
        rowMap[id]=refs;
      }
      var ready=isKernelReady(k), pct=t.total>0?Math.min(100,Math.round((Number(t.bytes)||0)/Number(t.total)*100)):((t.status==='done'||ready)?100:0);
      var badge=badgeInfo(k,t);
      refs.badgeEl.className="kk-badge "+badge.cls;refs.badgeEl.textContent=badge.txt;
      refs.descEl.textContent=subLineFor(k,t);
      refs.pctEl.textContent=t.status==='extracting'?'解压中':(t.status==='connecting'?'连接中':pct+'%');
      refs.bytesEl.textContent=(t.bytes?fmtBytes(t.bytes):'0 MB')+(t.total?' / '+fmtBytes(t.total):(k.sizeBytes?' / '+fmtBytes(k.sizeBytes):''));
      refs.speedEl.textContent=t.status==='downloading'?fmtSpeed(t.speed):(t.status==='extracting'?'正在解压':(ready?'已安装就绪':''));
      refs.fillEl.style.width=(t.status==='extracting'?100:pct)+'%';
      refs.barEl.classList.toggle("indeterminate",t.status==='extracting');
      refs.barWrap.classList.toggle("is-dim",!ready&&t.status==='idle');
      var ck=rowCtlKey(k,t);
      if(refs.ctlKey!==ck){
        refs.ctlKey=ck;
        refs.ctrl.replaceChildren();
        if(ready){
          if(WindowsKernel.selection()===id)refs.ctrl.appendChild(el('<span class="kk-cur-tag">'+icon('check')+'<span>当前内核</span></span>'));
          else refs.ctrl.appendChild(el('<span class="kk-ready-tag">'+icon('check')+'<span>已就绪</span></span>'));
        }else if(isActiveStatus(t.status)){
          refs.ctrl.appendChild(mkBtn("kk-mini-btn","暂停",function(){pause(id).catch(function(e){toast(e.message);});}));
          refs.ctrl.appendChild(mkBtn("kk-mini-btn kk-btn-danger-ghost","取消",function(){cancel(id).catch(function(){});}));
        }else if(t.status==='paused'){
          refs.ctrl.appendChild(mkBtn("kk-mini-btn kk-btn-primary-soft","继续",function(){resume(id).catch(function(e){toast(e.message);});}));
          refs.ctrl.appendChild(mkBtn("kk-mini-btn kk-btn-danger-ghost","取消",function(){cancel(id).catch(function(){});}));
        }else{
          refs.ctrl.appendChild(mkBtn("kk-dl-btn",icon('download')+'<span>'+(t.status==='error'?'重试':'下载')+'</span>',function(){
            curAutoSafeStart(id);
          }));
        }
      }
    }
    function ctlSanitize(c){return c;}
    function curAutoSafeStart(id){start(id).then(function(r){if(r&&r.error)toast(r.error);}).catch(function(e){toast(e.message||"下载失败");});}

    function orderedModalIds(){
      var ex=engines.filter(function(k){return k.external;}).map(function(k){return k.id;});
      return BOOT_IDS.concat(ex);
    }
    function paintList(rebuild){
      if(rebuild)rowMap={};
      listEl.replaceChildren();
      orderedModalIds().forEach(function(id){
        var k=kernelOf(id)||{id:id,name:id==='libvlc'?'libVLC':id==='mpv'?'MPV':'VLC',downloaded:false};
        fillRow(k,taskOf(id));
        listEl.appendChild(rowMap[id].row);
      });
    }
    function paintSummary(){
      var ready=readyNativeIds();
      var sumPct=0, sumSpd=0;
      BOOT_IDS.forEach(function(id){
        var k=kernelOf(id),t=taskOf(id);
        if(isKernelReady(k))sumPct+=100;
        else if(t.total>0)sumPct+=Math.min(100,(Number(t.bytes)||0)/Number(t.total)*100);
        if(t.status==='downloading')sumSpd+=Number(t.speed)||0;
      });
      var avg=Math.round(sumPct/BOOT_IDS.length);
      mask.querySelector(".kk-sum-pct").textContent=avg+"%";
      mask.querySelector(".kk-sum-bar > i").style.width=avg+"%";
      mask.querySelector(".kk-sum-ready").textContent="已就绪 "+ready.length+" / "+BOOT_IDS.length+" 个内核"+(ready.length?"（当前："+(((kernelOf(WindowsKernel.selection())||{}).name)||WindowsKernel.selection())+"）":"");
      mask.querySelector(".kk-sum-speed").textContent=sumSpd>0?("合计速度 "+fmtSpeed(sumSpd)):(ready.length===BOOT_IDS.length?"全部内核已就绪":"");
    }

    function checkGateReady(){
      if(finishing||closed||stObj.mode!=="gate")return;
      var rn=readyNativeIds();
      if(!rn.length)return;
      var inOrder=doneOrder.filter(function(id){return BOOT_IDS.indexOf(id)!==-1&&rn.indexOf(id)!==-1;});
      var pick=inOrder.length?inOrder[0]:(!anyActive()?rn[0]:null);
      if(!pick)return;
      finishing=true;
      applyKernel(pick);
      stObj.titleEl.textContent="内核已就绪，正在进入播放";
      stObj.subEl.textContent="已自动选择「"+(((kernelOf(pick)||{}).name)||pick)+"」原生内核播放";
      var b=mask.querySelector(".kk-head-ico");if(b)b.classList.add("is-success");
      refresh().then(paintList.bind(null,false));paintList(true);paintSummary();
      setTimeout(function(){
        if(closed)return;
        closeDialog("ready");
        if(stObj.onReady){try{stObj.onReady(pick);}catch(e){toast(e.message||"启动播放失败");}}
      },420);
    }

    var refreshTimer=0, lastRefreshAt=0;
    function refreshEnginesSoon(force){
      if(!force&&Date.now()-lastRefreshAt<1400)return;
      lastRefreshAt=Date.now();
      refresh().then(function(){if(!closed){paintList(false);paintSummary();checkGateReady();}});
    }
    stObj.refreshNow=function(){refreshEnginesSoon(true);};

    var unsub=subscribe(mask,function(ev){
      if(closed)return;
      if(ev&&Array.isArray(ev.doneIds))ev.doneIds.forEach(function(id){if(doneOrder.indexOf(id)<0)doneOrder.push(id);});
      paintList(false);paintSummary();
      if(ev&&ev.structural)refreshEnginesSoon(true);else refreshEnginesSoon(false);
      checkGateReady();
    });
    refreshTimer=setInterval(function(){if(!closed){refreshEnginesSoon(true);}},1500);

    function closeDialog(reason){
      if(closed)return false;
      closed=true;clearInterval(refreshTimer);
      unsub();
      mask.remove();
      Overlays=Overlays.filter(function(f){return f!==closeFn;});
      if(dlgState===stObj)dlgState=null;
      return true;
    }
    var closeFn=function(){closeDialog("back");return true;};
    Overlays.push(closeFn);
    mask.querySelector(".kk-close").onclick=function(){closeDialog("close");};
    mask.addEventListener("click",function(e){if(e.target===mask)closeDialog("mask");});

    // Ensure global first-completed auto-apply monitor is active too (keeps applying if user closes dialog early).
    startBootMonitor();
    paintStatic();paintList(true);paintSummary();
    refresh().then(function(){if(!closed){paintList(true);paintSummary();checkGateReady();}});
    // Kick off missing downloads automatically in gate mode.
    if(stObj.mode==="gate")startMissingAll().then(function(){if(!closed){paintList(false);paintSummary();}});

    dlgState=stObj;
    stObj.handle={mask:mask,close:function(){closeDialog("api");}};
    return stObj.handle;
  }

  return {
    JSON_URL:JSON_URL,fmtBytes:fmtBytes,fmtSpeed:fmtSpeed,
    tasks:function(){return tasks;},engines:function(){return engines;},
    refresh:refresh,refreshRemote:refreshRemote,ingestEngines:ingestEngines,subscribe:subscribe,
    start:start,pause:pause,resume:resume,cancel:cancel,
    readyNativeIds:readyNativeIds,applyKernel:applyKernel,ensureSelectedReady:ensureSelectedReady,
    checkReady:checkReady,startMissingAll:startMissingAll,bootAutoDownload:bootAutoDownload,
    openKernelDialog:openKernelDialog,
    addExternalPick:addExternalPick,addExternalPath:addExternalPath,removeExternal:removeExternal,deleteKernel:deleteKernel,
    openAddExternalMenu:openAddExternalMenu,renderListInto:renderListInto
  };
})();


function windowsKernelPanel(onChange, panelOpts){
  panelOpts=panelOpts||{};
  var body=el('<div class="kernel-panel win-native-panel" data-no-tip="1">'+
    '<div class="kernel-hero kc-panel-hero"><div class="kc-hero-txt"><span class="kernel-kicker">NATIVE CANVAS ENGINE</span><h3>原生播放内核</h3><p>画面绘制在底层画布上，弹幕、控制栏与弹窗均位于其上层，不会被遮挡。</p></div><div class="kc-hero-actions"><button type="button" class="kc-head-pill kc-add-ext">'+icon('plus')+'<span>外部内核</span></button><button type="button" class="kc-icon-pill kc-panel-refresh" aria-label="刷新内核状态" title="刷新内核状态">'+icon('refresh')+'</button></div></div>'+
    '<div class="kc-quick-bar"><span class="kc-quick-hint">点击卡片或「使用」切换内核</span><button type="button" class="kc-link-btn kc-open-tasks">下载任务管理</button></div>'+
    '<div class="kernel-list kc-container"></div>'+
    '<div class="ps-section kernel-decoder-box"><div class="ps-label">解码方式 <span class="kernel-inline-hint">切换后立即在当前进度生效</span></div><div class="chips kernel-decoder-chips"></div></div>'+
    '<div class="kernel-footer-actions"><button type="button" class="btn btn-block kernel-use-web">临时使用 WebView2 兼容模式</button></div></div>');
  var listHost=body.querySelector(".kc-container"), webBtn=body.querySelector(".kernel-use-web");

  function renderDecoders(){
    var cur=Settings.get("decoderMode","auto"),box=body.querySelector(".kernel-decoder-chips");box.replaceChildren();
    [["auto","自动"],["hardware","硬件解码"],["software","软件解码"]].forEach(function(o){
      var c=el('<button type="button" class="chip'+(cur===o[0]?" active":"")+'">'+o[1]+'</button>');
      c.onclick=function(){
        Settings.set("decoderMode",o[0]);renderDecoders();
        if(window.Player&&Player.active&&Player.st&&!Player.st.destroyed&&typeof Player.st.reloadWindowsKernel==="function"){Player.st.reloadWindowsKernel();}
        toast("解码方式已切换为「"+o[1]+"」");
      };
      box.appendChild(c);
    });
  }
  function syncWebBtn(){
    var cur=WindowsKernel.selection();
    webBtn.classList.toggle("active-mode",cur==="web");
    webBtn.textContent=cur==="web"?"当前：WebView2 兼容模式（点击切回原生内核）":"临时使用 WebView2 兼容模式";
  }
  var ctrl=KernelCenter.renderListInto(listHost,{
    context:"panel",
    onSelect:function(id){
      syncWebBtn();
      if(onChange){onChange(id);}
      else if(window.Player&&Player.active&&Player.st&&!Player.st.destroyed&&typeof Player.st.reloadWindowsKernel==="function"){Player.st.reloadWindowsKernel();}
    },
    onDownloaded:function(id){
      if(onChange){onChange(id);}
      else if(window.Player&&Player.active&&Player.st&&!Player.st.destroyed&&typeof Player.st.reloadWindowsKernel==="function"){Player.st.reloadWindowsKernel();}
    }
  });
  body.querySelector(".kc-add-ext").onclick=function(e){e.stopPropagation();KernelCenter.openAddExternalMenu(function(){ctrl.refresh();});};
  body.querySelector(".kc-panel-refresh").onclick=function(e){
    e.stopPropagation();
    KernelCenter.refresh().then(function(){ctrl.refresh();syncWebBtn();toast("内核状态已刷新",1200);});
  };
  body.querySelector(".kc-open-tasks").onclick=function(e){e.stopPropagation();KernelCenter.openKernelDialog({mode:"manage"});};
  webBtn.onclick=function(){
    var cur=WindowsKernel.selection(),next=cur==="web"?"libvlc":"web";
    Settings.set("windowsKernel",next);Settings.data.windowsKernel=next;
    syncWebBtn();ctrl.build();
    if(onChange)onChange(next);
    else if(window.Player&&Player.active&&Player.st&&!Player.st.destroyed&&typeof Player.st.reloadWindowsKernel==="function")Player.st.reloadWindowsKernel();
    toast(next==="web"?"已临时使用 WebView2 兼容播放":"已恢复原生画布内核");
  };
  renderDecoders();syncWebBtn();
  body._kcRefresh=function(){if(!body.isConnected)return;KernelCenter.refresh().then(function(){if(body.isConnected){ctrl.build();syncWebBtn();}});};
  KernelCenter.refresh().then(function(){if(body.isConnected)ctrl.build();});
  return body;
}

function skipSettingKey(source,drama,kind){drama=drama||{};var id=String(drama.sourceId||drama.id||drama.title||drama.name||"");if(id.startsWith(source+":"))id=id.slice(source.length+1);return "skip-v7:"+encodeURIComponent(String(source))+":"+encodeURIComponent(id)+":"+kind;}
function skipSettingValue(source,drama,kind){var per=Settings.get(skipSettingKey(source,drama,kind),null);if(per==null&&drama.id&&String(drama.id).startsWith(source+":"))per=Settings.get("skip:"+drama.id+":"+kind,null);if(per==null)per=Settings.get("skipDefaultV2:"+kind,0);return Math.max(0,Math.min(180,Number(per)||0));}

/* Persist uncaught WebView errors into the host log folder (Android / Windows 软件日志). */
(function(){
  var sent=0,lastAt=0,recent={};
  function record(scope,message,extra){
    try{
      if(!App.ready||!App.info||(App.platform!=="android"&&App.platform!=="windows"))return;
      var now=Date.now();if(sent>=40||now-lastAt<150)return;var key=String(message||"").slice(0,120);if(recent[key]&&now-recent[key]<4000)return;recent[key]=now;sent++;lastAt=now;
      var page=Router.current&&Router.current.page||"";var text="[JS "+scope+(page?" @ "+page:"")+"] "+(String(message||"Unknown error").slice(0,900))+(extra?"\n"+String(extra).slice(0,5000):"");
      call("logs.append",{file:"app.log",text:text}).catch(function(){});
    }catch(_){}
  }
  window.addEventListener("error",function(ev){
    try{if(ev&&ev.target&&ev.target!==window&&ev.target.tagName)return;var msg=ev&&ev.message?ev.message:"Script error";var where=ev&&ev.filename?" ("+String(ev.filename).split("/").pop()+":"+ev.lineno+":"+ev.colno+")":"";record("error",msg+where,ev&&ev.error&&ev.error.stack);}catch(_){}
  },true);
  window.addEventListener("unhandledrejection",function(ev){
    try{var r=ev&&ev.reason;var msg=r&&r.message?r.message:String(r||"Unhandled rejection");record("promise",msg,r&&r.stack);}catch(_){}
  });
})();
