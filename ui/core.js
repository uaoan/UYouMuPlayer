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
      var timer = setTimeout(function () { delete Bridge.cbs[id]; reject(new Error("请求超时，请重试")); }, /^(app\.info|settings\.all)$/.test(method) ? 12000 : method === "device.chooseDownloadFolder" ? 600000 : /^logvar\./.test(method) ? 150000 : 90000);
      Bridge.cbs[id] = function (res) {
        clearTimeout(timer);
        if (res && res.ok) resolve(res.data);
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
    call("settings.set", { key: key, value: value }).catch(function () {});
    if(window.WatchTogether)WatchTogether.setting(key,value);
  }
};
function preferredPlayerEngine(){return isDesktop()?"web":Settings.get("playerEngine","exo");}
function preferredDecoderMode(){return Settings.get("decoderMode","software");}
function softwareFrameRate(){var n=Number(Settings.get("softwareFrameRate",0));return [20,30,60,90,120,180,240].includes(n)?n:0;}
var APPEARANCES=[
 {id:"studio",name:"映室 · Studio",desc:"暖色电影刊物 · 精致线性分区"},
 {id:"classic",name:"经典 · Classic",desc:"清爽蓝调 · 紧凑海报与轻量导航"},
 {id:"glass",name:"澄光 · Glass",desc:"冰蓝半透明 · 悬浮卡片与胶囊导航"},
 {id:"bloom",name:"万象 · Bloom",desc:"植物绿 · 宽松画廊与柔和分组"},
 {id:"mono",name:"墨格 · Mono",desc:"高对比 · 硬朗网格与方形按钮"},
 {id:"aurora",name:"极光 · Aurora",desc:"紫蓝渐变 · 宽幅横向海报"},
 {id:"paper",name:"书影 · Paper",desc:"纸张与墨色 · 编辑式横排图文"},
 {id:"noir",name:"午夜 · Noir",desc:"深红剧院 · 大海报与聚焦式导航"},
 {id:"retro",name:"像素 · Retro",desc:"青橙复古 · 窄卡片、硬边与刻度"},
 {id:"tide",name:"潮汐 · Tide",desc:"海盐青 · 留白式卡片与侧栏"}
];
function gridLayoutConfig(page){var raw=Settings.get("gridLayout:"+page,{})||{},out={};[["columns",0,16],["width",0,420],["height",0,600],["font",0,28],["lines",0,5]].forEach(function(x){var n=Math.round(Number(raw[x[0]])||0);out[x[0]]=Math.min(x[2],Math.max(x[1],n));});out.mode=raw.mode==="list"?"list":"grid";out.align=["left","center","right"].includes(raw.align)?raw.align:"auto";return out;}
function applyGridLayout(root,page,config){if(!root||!["home","category","search"].includes(page))return;var c=config||gridLayoutConfig(page);root.dataset.gridCustom=(c.mode==="list"||[c.columns,c.width,c.height,c.font,c.lines].some(Boolean))?"yes":"no";root.dataset.gridGeometry=(c.mode!=="list"&&(c.columns||c.width||c.height))?"yes":"no";Object.keys(c).forEach(function(k){root.dataset["grid"+k[0].toUpperCase()+k.slice(1)]=String(c[k]);root.style.setProperty("--grid-"+k,c[k]+(["width","height","font"].includes(k)?"px":""));});if(root.__checkPagination)root.__checkPagination();}
function applyTheme() {
  var t = Settings.get("theme", "dark");
  if (t === "system" && window.matchMedia) {
    t = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  document.body.classList.toggle("light", t === "light");
  APPEARANCES.filter(function(a){return a.id!=="classic";}).map(function(a){return a.id;}).forEach(function(n){document.body.classList.toggle("appearance-"+n,Settings.get("appearance","studio")===n);});
  if (App.ready && !isDesktop()) call("device.systemBars",{light:t==="light",background:getComputedStyle(document.body).getPropertyValue("--bg").trim()}).catch(function(){});
}

/* ---------- helpers ---------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function fmtTime(sec) {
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
  if (/^data:image\//i.test(url)) return url;
  if (url.indexOf("//") === 0) url = "https:" + url;
  try { var u = /^https?:\/\//i.test(url) ? new URL(url) : new URL(url, ref || undefined); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch (_) { return ""; }
}
function px(url, ref, noRef) {
  url = normalizeImage(url, ref);
  if (!url || /^data:image\//i.test(url) || !App.proxyBase || url.indexOf(App.proxyBase + "/") === 0) return url;
  if (!ref && !noRef) { try { ref = /doubanio\.com/.test(url) ? "https://movie.douban.com/" : new URL(url).origin + "/"; } catch (_) {} }
  var out = App.proxyBase + "/p?t=" + encodeURIComponent(App.info.proxyToken || "") + "&img=1&u=" + b64url(url);
  if (ref && !noRef) out += "&r=" + b64url(ref);
  return out;
}
function imageFailed(img) {
  var retry = img.getAttribute("data-retry");
  if (retry) { img.removeAttribute("data-retry"); img.src = retry; }
  else img.style.display = "none";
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
  download: "M5 20h14v-2H5v2zm14-11h-4V3H9v6H5l7 7 7-7z",
  copy: "M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm4 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h12v14z",
  home: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
  history: "M13 3a9 9 0 0 0-9 9H1l3.9 3.9L8.9 12H6a7 7 0 1 1 7 7c-1.9 0-3.6-.8-4.9-2l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2V8z",
  heart: "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
  heartO: "M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z",
  settings: "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z",
  search: "M21 21l-5.2-5.2M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z",
  back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
  play: "M8 5v14l11-7z",
  pause: "M6 19h4V5H6v14zm8-14v14h4V5h-4z",
  next: "M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z",
  people: "M16 11c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3 1.34 3 3 3zM8 11c1.66 0 3-1.34 3-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5C15 14.17 10.33 13 8 13zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z",
  monitor: "M21 3H3c-1.1 0-2 .9-2 2v13h2V5h18v13h2V5c0-1.1-.9-2-2-2zM3 20h18v2H3zm6-4h6v2H9z",
  fullscreen: "M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z",
  fsExit: "M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z",
  list: "M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z",
  aspect: "M19 12h-2v3h-3v2h5v-5zM7 9h3V7H5v5h2V9zm14-6H3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 16H3V5h18v14z",
  timer: "M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A8.962 8.962 0 0 0 12 4a9 9 0 1 0 9 9c0-2.12-.74-4.07-1.97-5.61zM12 20a7 7 0 1 1 0-14 7 7 0 0 1 0 14z",
  danmaku: "M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-9 9H6V9h5v2zm7 0h-5V9h5v2zm0-4H6V5h12v2z",
  more: "M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  close: "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
  chevDown: "M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z",
  chevRight: "M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z",
  plus: "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z",
  edit: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z",
  trash: "M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
  check: "M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
  refresh: "M17.65 6.35A7.958 7.958 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z",
  grid: "M4 11h5V5H4v6zm0 7h5v-6H4v6zm6 0h5v-6h-5v6zm6 0h5v-6h-5v6zm-6-7h5V5h-5v6zm6-6v6h5V5h-5z",
  film: "M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V4h-4z",
  volume: "M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z",
  brightness: "M20 8.69V4h-4.69L12 .69 8.69 4H4v4.69L.69 12 4 15.31V20h4.69L12 23.31 15.31 20H20v-4.69L23.31 12 20 8.69zM12 18a6 6 0 1 1 0-12 6 6 0 0 1 0 12zm0-10a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  lock: "M18 8h-1V6a5 5 0 0 0-10 0v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0v2z",
  unlock: "M12 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6-9h-1V6a5 5 0 0 0-10 0h1.9a3.1 3.1 0 0 1 6.2 0v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2z",
  up: "M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z",
  down: "M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z",
  alert: "M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z",
  update: "M21 10.12h-6.78l2.74-2.82c-2.73-2.7-7.15-2.8-9.88-.1a6.875 6.875 0 0 0 0 9.79 7.02 7.02 0 0 0 9.88 0C18.32 15.65 19 14.08 19 12.1h2c0 1.98-.88 4.55-2.64 6.29-3.51 3.48-9.21 3.48-12.72 0-3.5-3.47-3.53-9.11-.02-12.58a8.987 8.987 0 0 1 12.65 0L21 3v7.12z",
  folder: "M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z",
  link: "M3.9 12a3.1 3.1 0 0 1 3.1-3.1h4V7H7a5 5 0 0 0 0 10h4v-1.9H7A3.1 3.1 0 0 1 3.9 12zM8 13h8v-2H8v2zm9-6h-4v1.9h4a3.1 3.1 0 0 1 0 6.2h-4V17h4a5 5 0 0 0 0-10z",
  sort: "M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z",
  speed: "M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z",
  tv: "M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5v2h8v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18v12z",
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z",
  tune: "M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z",
  spark: "M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5z",
  cpu: "M15 9H9v6h6V9zm-2 4h-2v-2h2v2zm8-2V9h-2V7a2 2 0 0 0-2-2h-2V3h-2v2h-2V3H9v2H7a2 2 0 0 0-2 2v2H3v2h2v2H3v2h2v2a2 2 0 0 0 2 2h2v2h2v-2h2v2h2v-2h2a2 2 0 0 0 2-2v-2h2v-2h-2v-2h2zm-4 6H7V7h10v10z",
  drag: "M11 18c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zm-2-8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z",
  skip: "M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z",
  rotate: "M16.48 2.52c3.27 1.55 5.61 4.72 5.97 8.48h1.5C23.44 4.84 18.29 0 12 0l-.66.03 3.81 3.81 1.33-1.32zm-6.25-.77c-.59-.59-1.54-.59-2.12 0L1.75 8.11c-.59.59-.59 1.54 0 2.12l12.02 12.02c.59.59 1.54.59 2.12 0l6.36-6.36c.59-.59.59-1.54 0-2.12L10.23 1.75zm4.6 19.44L2.81 9.17l6.36-6.36 12.02 12.02-6.36 6.36zm-7.31.29C4.25 19.94 1.91 16.76 1.55 13H.05C.56 19.16 5.71 24 12 24l.66-.03-3.81-3.81-1.33 1.32z"
};
function icon(name, cls) {
  var d = ICONS[name] || ICONS.info;
  if(name==="search")return '<svg data-icon="search" class="'+(cls||"")+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="'+d+'"/></svg>';
  return '<svg data-icon="' + esc(name) + '" class="' + (cls || "") + '" viewBox="0 0 24 24" fill="currentColor"><path d="' + d + '"/></svg>';
}

/* ---------- toast ---------- */
function toast(msg, ms) {
  var root = document.getElementById("toast-root");
  var t = el('<div class="toast">' + esc(msg) + "</div>");
  root.appendChild(t);
  setTimeout(function () {
    t.classList.add("out");
    setTimeout(function () { t.remove(); }, 300);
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
  var cls = "sheet" + (side ? " right" : "") + ((desktopModal||opts.menuAnchor) ? (anchor?" center player-anchor-v12":" center player-float-v11") : (!playerOpen && !side && opts.center && wideScreen() ? " center" : ""));
  var box = el('<div class="' + cls + '">' +
    '<div class="sheet-grip" role="button" tabindex="0" aria-label="向下滑动关闭"><div class="sheet-handle"></div></div>' +
    (opts.title ? '<div class="sheet-title"><span>' + esc(opts.title) + '</span><span class="sp"></span><button class="icon-btn small" data-a="close">' + icon("close") + "</button></div>" : "") +
    '<div class="sheet-body"></div></div>');
  var body = box.querySelector(".sheet-body");
  if (typeof opts.body === "string") body.innerHTML = opts.body;
  else if (opts.body) body.appendChild(opts.body);
  var overlayLevel=Array.from(root.querySelectorAll(".sheet,.sheet-mask")).reduce(function(level,node){return Math.max(level,(Number(node.style.zIndex)||200)+1);},200);
  mask.style.zIndex=overlayLevel;box.style.zIndex=overlayLevel+1;
  root.appendChild(mask);
  root.appendChild(box);
  function placeAnchor(){
    if(!anchor||closed)return;
    if(!usable(anchor)){if(opts.menuAnchor){if(closed===false)close();return;}anchor=document.querySelector(".player-stage #p-more");}
    if(!usable(anchor))return;
    var ar=anchor.getBoundingClientRect(),margin=12,gap=10,width=Math.min(opts.menuWidth||440,innerWidth-margin*2);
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

/* ---------- router ---------- */
var Pages = {};
var Router = {
  stack: [],
  current: null,
  push: function (page, params) {
    if (this.current && this.current.root) this.current.scroll = this.current.root.scrollTop;
    var entry = { page: page, params: params || {}, scroll: 0 };
    this.stack.push(entry);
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
    if(!isDesktop() && this.current && this.current.page!=="home" && NAV.some(function(n){return n.id===Router.current.page;})){switchMainTab("home",true);return true;}
    return false;
  },
  render: function (entry, forward, restore) {
    var previous = this.current;
    var exit = !forward && previous && previous!==entry && previous.root && !isDesktop() ? captureRouteExit(previous.root) : null;
    clearBackPreview();
    if (previous && previous.root && previous!==entry) { previous.scroll = previous.root.scrollTop; if(previous.root.__suspend)previous.root.__suspend(); }
    this.current = entry;
    // Each page owns a distinct DOM root. Late network responses cannot erase another page.
    if (entry.page !== "player" && window.Player && Player.active) Player.destroy();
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
    var navPages = { home: 1, category:1, library:1, history: 1, favorites: 1, settings: 1 };
    document.body.classList.toggle("player-open", entry.page === "player");
    if(!isDesktop() && App.ready)call("device.playerInsets",{on:entry.page==="player"}).then(function(v){if(Router.current===entry)document.documentElement.style.setProperty("--player-status",(Number(v&&v.top)||0)+"px");}).catch(function(){});
    document.body.classList.toggle("android-subpage", !isDesktop() && !navPages[entry.page]);
    if (navPages[entry.page]) renderNav(entry.page);
    if(!isDesktop() && navPages[entry.page]) bindMainPager(root);
    var oldTop=document.getElementById("back-to-top");if(oldTop)oldTop.hidden=true;
    installScrollTop(root,entry.page);
    if(!exit && !isDesktop() && previous && previous!==entry && !matchMedia("(prefers-reduced-motion: reduce)").matches && root.animate){
      root.animate(forward?[{transform:"translateX(12%)",opacity:.65},{transform:"none",opacity:1}]:[{transform:"translateX(-4%)",opacity:.8},{transform:"none",opacity:1}],{duration:220,easing:"cubic-bezier(.2,.75,.2,1)"});
    } else if(!cached && entry.page!=="player")root.classList.add("route-enter-v7");
    if(exit)animateRouteExit(exit,root);
    if(cached && entry.page==="downloads"){root.scrollTop=entry.scroll||0;if(root.__resume)root.__resume();}
    applyGridLayout(root,entry.page);
    if(root.__checkPagination)root.__checkPagination();
    reportLayout(root, entry.page);
    if(window.WatchTogether)WatchTogether.route(entry);
  }
};
function handleBack() {
  if (closeTopOverlay(true)) return;
  if (Player.active && Player.handleBack()) return;
  if (!Router.back()) {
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
  if(lastEdgeCommit&&Date.now()-lastEdgeCommit<450&&nativeBackAt<lastEdgeCommit){lastEdgeCommit=0;return;}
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
function previousBackEntry(){if(Router.stack.length>1)return Router.stack[Router.stack.length-2];if(Router.current&&Router.current.page!=="home"&&NAV.some(function(n){return n.id===Router.current.page;}))return mainTabs.home||null;return null;}
function startBackPreview(data){
  clearBackPreview();if(!motionAllowed()||!Settings.get("predictiveBack",false)||!Router.current)return;
  var current=Router.current.root,previous=previousBackEntry(),sign=data&&data.edge===1?-1:1;
  if(Overlays.length){var nodes=Array.from(document.querySelectorAll("#overlay-root .sheet.open,#overlay-root .dialog-mask"));var target=nodes[nodes.length-1];if(!target)return;var panel=target.querySelector(".dialog")||target;backPreview={current:panel,kind:"overlay",sign:sign,transform:panel.style.transform,transition:panel.style.transition,base:getComputedStyle(panel).transform};panel.classList.add("predictive-overlay-v4");panel.style.transition="none";return;}
  if(!current)return;
  var local=current.__predictiveBlocked&&current.__predictiveBlocked(),fullscreen=Player.active&&document.body.classList.contains("fullscreen-player");
  if(!previous&&!local&&!fullscreen&&Router.stack.length<2&&Router.current.page==="home")return;
  var preview=null;
  if(previous&&previous.root&&!local&&!fullscreen){preview=visualSnapshot(previous.root);preview.classList.add("predictive-preview");current.parentNode.insertBefore(preview,current);preview.scrollTop=previous.scroll||0;}
  current.classList.add("predictive-current");backPreview={current:current,preview:preview,sign:sign,kind:"page"};
}
function updateBackPreview(data){if(!backPreview)startBackPreview(data);if(!backPreview)return;var p=Math.max(0,Math.min(1,Number(data.progress)||0)),b=backPreview,c=b.current;if(b.kind==="overlay"){c.style.transform="translateX("+(b.sign*p*32)+"px) scale("+(1-p*.06)+") "+(b.base==="none"?"":b.base);return;}c.style.setProperty("--back-x",(b.sign*p*innerWidth*.24)+"px");c.style.setProperty("--back-scale",String(1-p*.14));c.style.setProperty("--back-radius",(p*24)+"px");if(b.preview)b.preview.style.opacity=String(.65+.35*p);}
function captureRouteExit(root){if(!motionAllowed()||!root.animate||!root.isConnected)return null;var snap=visualSnapshot(root),b=backPreview;return {node:snap,scroll:root.scrollTop,transform:getComputedStyle(root).transform,sign:b&&b.current===root?b.sign:1};}
function animateRouteExit(exit,root){if(!root.parentNode)return;var n=exit.node;n.classList.add("route-exit-v4");root.parentNode.appendChild(n);n.scrollTop=exit.scroll;var a=n.animate([{transform:exit.transform,opacity:1},{transform:"translateX("+(exit.sign*24)+"%) scale(.94)",opacity:0}],{duration:210,easing:"cubic-bezier(.2,.75,.2,1)"});a.onfinish=a.oncancel=function(){n.remove();};setTimeout(function(){n.remove();},350);}
function animateLocalBack(root){if(!motionAllowed()||!root.animate||backPreview)return;root.animate([{opacity:.8,transform:"translateX(3%)"},{opacity:1,transform:"none"}],{duration:180,easing:"ease-out"});}
Events.on("backStarted",startBackPreview);Events.on("backProgressed",updateBackPreview);Events.on("backCancelled",function(){if(!backPreview)return;var b=backPreview,c=b.current,from=getComputedStyle(c).transform;clearBackPreview();if(!c.animate||!motionAllowed())return;c.animate([{transform:from},{transform:getComputedStyle(c).transform}],{duration:180,easing:"cubic-bezier(.2,.75,.2,1)"});});
function installScrollTop(root,page){
  if(!/^(home|category|library|history|favorites|sources|downloads|search)$/.test(page))return;
  var button=document.getElementById("back-to-top");if(!button){button=el('<button id="back-to-top" class="back-to-top" aria-label="回到顶部" title="回到顶部" hidden>'+icon("up")+'</button>');document.body.appendChild(button);}
  function scroller(){if(page==="library")return root.querySelector('.library-merged-content[aria-hidden="false"]')||root;if(page!=="search")return root;var pane=root.querySelector('.search-result-pane[aria-hidden="false"]');return root.querySelector('.search-track.results-on')&&pane?pane:root.querySelector('.search-history-pane')||root;}
  function sync(){if(!root.isConnected||Router.current.root!==root)return;button.hidden=scroller().scrollTop<=1;}
  button.onclick=function(){if(root.__cancelCacheRestore)root.__cancelCacheRestore();scroller().scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});};
  button.classList.toggle("above-source-fab",page==="sources");root.__syncTop=sync;if(!root.__topBound){root.addEventListener("scroll",function(){if(root.__syncTop)root.__syncTop();},true);root.__topBound=true;}sync();requestAnimationFrame(sync);
}
document.addEventListener("keydown", function (e) {
  if (Player.active && Player.handleKey && Player.handleKey(e)) return;
  if ((isDesktop()?Shortcut.matches("return",Shortcut.code(e)):e.key === "Escape") && !e.defaultPrevented) { e.preventDefault(); if(!e.repeat)handleBack(); }
});

// Handle browser side-button events outside the player as well as on the player.
var lastMouseBack=0;
function globalMouseReturn(e){if(!isDesktop()||e.pointerType==="touch"||document.querySelector(".shortcut-capture")||e.button<1||!Shortcut.matches("return",Shortcut.code(e)))return;e.preventDefault();e.stopImmediatePropagation();if(Date.now()-lastMouseBack<180)return;lastMouseBack=Date.now();if(Player.active&&Player.handleKey&&Player.handleKey(e))return;handleBack();}
window.nativeMouseSide=function(button,ctrl,alt,shift){var zone=document.querySelector(".shortcut-capture");var e=new MouseEvent("mousedown",{button:button,ctrlKey:ctrl,altKey:alt,shiftKey:shift,bubbles:true,cancelable:true});if(zone)zone.dispatchEvent(e);else if(Date.now()-(window.lastShortcutCapture||0)>300)document.dispatchEvent(e);};
["pointerdown","mousedown","auxclick"].forEach(function(type){document.addEventListener(type,globalMouseReturn,true);});
Events.on("moduleExported",function(r){if(r.error)toast(r.error);else if(r.ok)toast("视频源 ZIP 已导出");});
Events.on("moduleImported",function(r){if(r.cancelled)return;invalidateSourceHome();if(Router.current&&Router.current.page==="sources")Pages.sources(Router.current.root);var failures=r.failed||[];toast(r.error||("成功导入 "+(r.installed||0)+" 个视频源"+(failures.length?"；失败 "+failures.length+" 个":"")));if(failures.length){var b=el('<div></div>');failures.forEach(function(f){var line=el('<p></p>');line.textContent=(f.id||"模块")+"："+f.error;b.appendChild(line);});sheet({title:"导入失败明细",body:b,center:true});}});
/* ---------- nav ---------- */
var NAV = [
  { id: "home", label: "首页", icon: "home" },
  { id: "category", label: "分类", icon: "grid" },
  { id: "history", label: "历史", icon: "history" },
  { id: "favorites", label: "收藏", icon: "heart" },
  { id: "settings", label: "设置", icon: "settings" }
];
var DESKTOP_NAV=NAV.slice(),MOBILE_NAV=[NAV[0],NAV[1],{id:"library",label:"历史 / 收藏",icon:"history"},NAV[4]];
function renderNav(active) {
  NAV = isDesktop()?DESKTOP_NAV:MOBILE_NAV;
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
function bindNavSwipe(bar){if(bar.__navSwipe)return;bar.__navSwipe=true;var p=null,ignore=0;bar.addEventListener("touchstart",function(e){if(e.touches.length===1){var t=e.touches[0];p={x:t.clientX,y:t.clientY};}},{passive:true});bar.addEventListener("touchmove",function(e){if(!p||!e.touches.length)return;var t=e.touches[0];if(Math.abs(t.clientX-p.x)>18&&Math.abs(t.clientX-p.x)>Math.abs(t.clientY-p.y)*1.4&&e.cancelable)e.preventDefault();},{passive:false});bar.addEventListener("touchend",function(e){if(!p)return;var t=e.changedTouches[0],dx=t.clientX-p.x,dy=t.clientY-p.y;p=null;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.5){var nav=window.LayoutEditor?LayoutEditor.navOrder():NAV,i=nav.findIndex(function(n){return n.id===Router.current.page;}),next=nav[i+(dx<0?1:-1)];if(next){ignore=Date.now()+350;switchMainTab(next.id);if(e.cancelable)e.preventDefault();}}},{passive:false});bar.addEventListener("touchcancel",function(){p=null;});bar.addEventListener("click",function(e){if(Date.now()<ignore){e.preventDefault();e.stopImmediatePropagation();}},true);}

function switchMainTab(page,returning){
 if(!NAV.some(function(n){return n.id===page;})||Router.current.page===page)return;
 var old=Router.current, base=Router.stack[0];
 function retain(e){return e&&/^(home|category|library|history|favorites)$/.test(e.page)&&e.root&&e.root.__alive;}
 if(retain(base))mainTabs[base.page]=base;
 var entry=mainTabs[page];if(!retain(entry))entry={page:page,params:{},scroll:0};
 Router.stack.forEach(function(e){if(e!==entry&&!retain(e)&&e.root)e.root.__alive=false;});
 Router.stack=[entry];Router.render(entry,!returning&&NAV.findIndex(function(n){return n.id===page;})>NAV.findIndex(function(n){return n.id===(base||old).page;}),!!entry.root);renderNav(page);
}
function bindMainPager(root){if(root.__mainPager)return;root.__mainPager=true;var start=null;
 root.addEventListener("touchstart",function(e){if(e.touches.length!==1||e.target.closest("input,textarea,select,button,#catalog,.tabs,.chips,.catalog-nav,.range-tabs,.row-tools,.search-pager,.library-pager,.library-date-tabs")){start=null;return;}var t=e.touches[0];if(t.clientX<24||t.clientX>innerWidth-24){start=null;return;}start={x:t.clientX,y:t.clientY};},{passive:true});
 root.addEventListener("touchmove",function(e){if(!start||!e.touches.length)return;var t=e.touches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;if(Math.abs(dy)>18&&Math.abs(dy)>Math.abs(dx)){start=null;return;}if(Math.abs(dx)>20&&Math.abs(dx)>Math.abs(dy)*1.4&&e.cancelable)e.preventDefault();},{passive:false});
 root.addEventListener("touchend",function(e){if(!start)return;var t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;start=null;if(Math.abs(dx)<65||Math.abs(dx)<Math.abs(dy)*1.5)return;var order=window.LayoutEditor?LayoutEditor.navOrder():NAV,i=order.findIndex(function(n){return n.id===Router.current.page;}),n=order[i+(dx<0?1:-1)];if(n)switchMainTab(n.id);},{passive:true});root.addEventListener("touchcancel",function(){start=null;});
}
/* ---------- file pick ---------- */
var FilePick = { pending: null };
Events.on("filePicked", function (data) {
  if (FilePick.pending) {
    var p = FilePick.pending;
    FilePick.pending = null;
    if (data && data.cancelled) p.reject(new Error(data.error || "已取消"));
    else p.resolve(data);
  }
});
function pickFile(accept, multiple) {
  return new Promise(function (resolve, reject) {
    FilePick.pending = { resolve: resolve, reject: reject };
    call("device.pickFile", { accept: accept || "*/*", multiple: !!multiple }).catch(function(e){FilePick.pending=null;reject(e);});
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
  return placeholder + '<img loading="lazy" decoding="async" src="' + esc(px(normalized, ref)) + '" data-retry="' + esc(px(normalized, "", true)) + '" onerror="imageFailed(this)" alt="">';
}
// Recheck after a page completes and whenever its viewport changes, even without scrolling.
function infiniteScroll(pageEl, fn, active) {
  var queued=false, lastWidth=-1,lastHeight=-1;
  function check(){if(queued)return;queued=true;requestAnimationFrame(function(){queued=false;if(pageEl.isConnected&&pageEl.clientHeight>0&&(!active||active())&&pageEl.scrollTop+pageEl.clientHeight>=pageEl.scrollHeight-100)fn();});}
  pageEl.addEventListener("scroll",check,{passive:true});
  if(window.ResizeObserver){var observer=new ResizeObserver(function(){var w=pageEl.clientWidth,h=pageEl.clientHeight;if(w!==lastWidth||h!==lastHeight){lastWidth=w;lastHeight=h;check();}});observer.observe(pageEl);}
  pageEl.__checkPagination=check;check();return check;
}
function pullRefresh(pageEl, fn) {
  var startY = 0, pulling = false;
  var hint = el('<div class="pull-hint">下拉刷新</div>');
  pageEl.insertBefore(hint, pageEl.firstChild);
  pageEl.addEventListener("touchstart", function (e) {
    if (pageEl.scrollTop <= 0) { startY = e.touches[0].clientY; pulling = true; }
  }, { passive: true });
  pageEl.addEventListener("touchmove", function (e) {
    if (!pulling) return;
    var dy = e.touches[0].clientY - startY;
    if (dy > 60 && pageEl.scrollTop <= 0) { hint.classList.add("on"); hint.textContent = "松开刷新"; }
    else hint.classList.remove("on");
  }, { passive: true });
  pageEl.addEventListener("touchend", function () {
    if (hint.classList.contains("on")) {
      hint.textContent = "正在刷新…";
      Promise.resolve(fn()).then(function () {
        hint.classList.remove("on"); hint.textContent = "下拉刷新";
      });
    }
    pulling = false;
  });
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
  if(!failed){root.innerHTML=skeletonGrid(12);return;}
  root.innerHTML = '<div class="startup-status"><div class="startup-version">优幕 1.0.5</div><h2>本地页面初始化</h2><p></p></div>';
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
      var bottom = getComputedStyle(nav).display === "none" ? 0 : nav.offsetHeight || 58;
      var left = getComputedStyle(side).display === "none" ? 0 : side.offsetWidth || 86;
      var appRect=document.getElementById("app").getBoundingClientRect();
      main.style.width = Math.max(1, appRect.width-left) + "px";
      main.style.height = Math.max(1, appRect.height-bottom) + "px";
      root.style.width = "100%"; root.style.height = "100%";
      r = root.getBoundingClientRect();
    }
    if (r.width > 1 && r.height > 1 && root.firstChild && nativeBridge()) {
      call("device.uiReady", {page:pageName, width:Math.round(r.width),height:Math.round(r.height),version:"1.0.5",ready:App.ready}).catch(function(){});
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
  renderNav("home"); Router.reset("home");
  boot();
}
function boot() {
  if (boot.running || App.ready) return; boot.running = true;
  var attempt = 0;
  function fail(e) {
    boot.running = false; App.startupError = "初始化失败：" + (e && e.message || e);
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
      if(isDesktop()&&!App.info.nativeWindowDecorations)installWindowBar();
      return call("settings.all");
    }).then(function (s) {
      Settings.data = s || {}; if(Settings.get("aspect","contain")==="safeFit")Settings.set("aspect","contain"); if(isDesktop()){
        if(Settings.get("playerEngine","web")!=="web")Settings.set("playerEngine","web");
        if(!Settings.get("shortcutV109",false)){var old={back:"Numpad4",forward:"Numpad6",volumeUp:"Numpad8",volumeDown:"Numpad2",boost:"Numpad6"};Object.keys(old).forEach(function(k){if(Settings.get("shortcut:"+k,old[k])===old[k])Settings.set("shortcut:"+k,Shortcut.defaults[k]);});Settings.set("shortcutV109",true);}
      } App.ready = true; boot.running = false; applyTheme(); applyLayoutWidth();
      if (Router.current) Router.render(Router.current, false);
      if(!isDesktop())call("device.takeShortcut").then(openAppShortcut).catch(function(){});
      return (window.RemoteApp ? RemoteApp.check(false) : Promise.resolve()).then(function(){return call("modules.checkUpdates", {}).catch(function () { return []; });});
    }).then(function (updates) {
      if (updates && updates.length && window.showUpdateDialog) window.showUpdateDialog(updates);
    }).catch(fail);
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
  function show(url,r){var normalized=normalizeImage(url,r||ref);if(!normalized)return;var img=box.querySelector("img");if(!img){img=document.createElement("img");img.alt="";img.loading="lazy";img.decoding="async";box.appendChild(img);}img.style.display="";img.onerror=function(){imageFailed(img);};img.setAttribute("data-retry",px(normalized,"",true));img.src=px(normalized,r||ref);}
  if(raw&&(!box.querySelector("img")||!box.querySelector("img").getAttribute("src")))show(raw,ref);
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
  var drag=bar.firstChild,down=false;drag.ondblclick=function(){cmd("maximize");};drag.onpointerdown=function(e){if(e.button!==0)return;down=true;drag.setPointerCapture(e.pointerId);cmd("dragStart");};function stop(){if(down){down=false;cmd("dragEnd");}}drag.onpointerup=stop;drag.onpointercancel=stop;drag.onlostpointercapture=stop;window.addEventListener("blur",stop);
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
var toolTip=null,tipTarget=null;document.addEventListener("pointerover",function(e){if(!isDesktop()||e.pointerType==="touch")return;var b=e.target.closest("button,[role=button],.icon-btn,.switch");if(!b||b===tipTarget)return;var label=b.getAttribute("aria-label")||b.title||buttonHelp[b.id]||b.innerText.trim()||iconHelp[(b.querySelector("[data-icon]")||{getAttribute:function(){return "";}}).getAttribute("data-icon")];if(!label)return;tipTarget=b;if(!toolTip){toolTip=el('<div class="desktop-tooltip" role="tooltip"></div>');document.body.appendChild(toolTip);}toolTip.textContent=label;toolTip.classList.add("shown");var r=b.getBoundingClientRect();toolTip.style.left=Math.max(6,Math.min(innerWidth-toolTip.offsetWidth-6,r.left+(r.width-toolTip.offsetWidth)/2))+"px";toolTip.style.top=(r.top>toolTip.offsetHeight+10?r.top-toolTip.offsetHeight-8:r.bottom+8)+"px";});document.addEventListener("pointerout",function(e){if(tipTarget&&!tipTarget.contains(e.relatedTarget)){tipTarget=null;if(toolTip)toolTip.classList.remove("shown");}});document.addEventListener("pointerdown",function(){if(toolTip)toolTip.classList.remove("shown");},true);
function enhanceRange(input){if(input.dataset.customSlider)return;input.dataset.customSlider="1";var parent=input.parentNode;if(!parent)return;var shell=el('<div class="custom-range"><div class="custom-range-track"><i></i><b></b></div></div>');parent.insertBefore(shell,input);shell.appendChild(input);function draw(){var min=Number(input.min||0),max=Number(input.max||100);shell.style.setProperty("--range-pct",Math.max(0,Math.min(100,(Number(input.value)-min)/Math.max(.0001,max-min)*100))+"%");shell.classList.toggle("disabled",input.disabled);}function position(e){var r=shell.getBoundingClientRect(),min=Number(input.min||0),max=Number(input.max||100),step=Number(input.step)||1;input.value=String(Math.max(min,Math.min(max,min+Math.round((Math.max(0,Math.min(1,(e.clientX-r.left-9)/Math.max(1,r.width-18)))*(max-min))/step)*step)));draw();input.dispatchEvent(new Event("input",{bubbles:true}));}shell.addEventListener("pointerdown",function(e){if(input.disabled||e.button!==0)return;e.preventDefault();input.focus();shell.setPointerCapture(e.pointerId);position(e);});shell.addEventListener("pointermove",function(e){if(shell.hasPointerCapture(e.pointerId))position(e);});shell.addEventListener("pointerup",function(e){if(shell.hasPointerCapture(e.pointerId)){position(e);input.dispatchEvent(new Event("change",{bubbles:true}));}});shell.addEventListener("pointercancel",function(){input.dispatchEvent(new Event("change",{bubbles:true}));});input.addEventListener("input",draw);input.addEventListener("change",draw);var descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value");Object.defineProperty(input,"value",{get:function(){return descriptor.get.call(input);},set:function(v){descriptor.set.call(input,v);draw();},configurable:true});draw();}
var rangeObserver=new MutationObserver(function(records){records.forEach(function(r){r.addedNodes.forEach(function(n){if(n.nodeType!==1)return;if(n.matches('input[type=range]'))enhanceRange(n);n.querySelectorAll('input[type=range]').forEach(enhanceRange);});});});rangeObserver.observe(document.body,{childList:true,subtree:true});

function animateSharedCover(node, navigate){if(!isDesktop()||!node||matchMedia("(prefers-reduced-motion: reduce)").matches||!node.animate){navigate();return;}var a=node.getBoundingClientRect(),copy=node.cloneNode(true);navigate();var dest=document.querySelector("#page .detail-cover");if(!dest||!a.width||!a.height)return;var b=dest.getBoundingClientRect();if(!b.width||!b.height)return;copy.style.cssText="position:fixed;pointer-events:none;z-index:9999;overflow:hidden;left:"+a.left+"px;top:"+a.top+"px;width:"+a.width+"px;height:"+a.height+"px;transform-origin:top left;";document.body.appendChild(copy);var animation=copy.animate([{transform:"none",opacity:1},{transform:"translate("+(b.left-a.left)+"px,"+(b.top-a.top)+"px) scale("+(b.width/a.width)+","+(b.height/a.height)+")",opacity:.2}],{duration:230,easing:"cubic-bezier(.2,.7,.2,1)"});animation.onfinish=animation.oncancel=function(){copy.remove();};}

function episodeOrderButton(onChange,initial){var reversed=!!initial;var b=el('<button type="button" class="btn btn-sm episode-order"></button>');function draw(){b.textContent=reversed?"↓ 倒序":"↑ 正序";b.setAttribute("aria-pressed",String(reversed));}draw();b.onclick=function(e){e.stopPropagation();reversed=!reversed;draw();onChange(reversed);};return b;}

// A layout width preference is committed only when the user applies it.
function applyLayoutWidth(){var n=Math.max(60,Math.min(100,Number(Settings.get("layoutWidth",100))||100));document.documentElement.style.setProperty("--layout-width",n+"%");document.documentElement.style.setProperty("--list-scale",n/100);}
function openAppShortcut(v){var page=typeof v==="string"?v:v&&v.page;if(!App.ready||!Router.current||!/^(search|downloads)$/.test(page||""))return;if(Router.current.page===page)return;while(Overlays.length&&closeTopOverlay()){}Router.reset("home");Router.push(page);}
Events.on("appShortcut",openAppShortcut);
// The native callback is authoritative. The in-app edge fallback also supports older Android/WebView builds.
var nativeBackAt=0,edgeBack=null,lastEdgeCommit=0;
Events.on("backStarted",function(){nativeBackAt=Date.now();edgeBack=null;});
Events.on("backProgressed",function(){nativeBackAt=Date.now();edgeBack=null;});
Events.on("back",function(){nativeBackAt=Date.now();edgeBack=null;});
document.addEventListener("touchstart",function(e){if(isDesktop()||!Settings.get("predictiveBack",false)||e.touches.length!==1||Date.now()-nativeBackAt<350)return;var t=e.touches[0];if(t.clientX>28&&t.clientX<innerWidth-28)return;if(!previousBackEntry()&&!Overlays.length&&!Player.active)return;edgeBack={x:t.clientX,y:t.clientY,edge:t.clientX<innerWidth/2?0:1,active:false,p:0};},{passive:true,capture:true});
document.addEventListener("touchmove",function(e){var b=edgeBack;if(!b||e.touches.length!==1)return;var t=e.touches[0],dx=(t.clientX-b.x)*(b.edge===1?-1:1),dy=Math.abs(t.clientY-b.y);if(!b.active&&dy>15&&dy>dx){edgeBack=null;return;}if(!b.active&&dx>12&&dx>dy*1.3){b.active=true;if(Player.active&&Player.st&&Player.st.cancelTouchGesture)Player.st.cancelTouchGesture();startBackPreview(b);}if(b.active){if(e.cancelable)e.preventDefault();e.stopPropagation();b.p=Math.max(0,Math.min(1,dx/Math.max(100,innerWidth*.36)));updateBackPreview({edge:b.edge,progress:b.p});}},{passive:false,capture:true});
function finishEdgeBack(cancel,e){var b=edgeBack;edgeBack=null;if(!b||!b.active)return;if(e&&e.cancelable)e.preventDefault();if(e)e.stopPropagation();if(!cancel&&b.p>.36){lastEdgeCommit=Date.now();handleBack();clearBackPreview();}else{var current=backPreview&&backPreview.current,from=current&&getComputedStyle(current).transform;clearBackPreview();if(current&&current.animate)current.animate([{transform:from},{transform:getComputedStyle(current).transform}],{duration:170});}}
document.addEventListener("touchend",function(e){finishEdgeBack(false,e);},{passive:false,capture:true});document.addEventListener("touchcancel",function(e){finishEdgeBack(true,e);},{passive:false,capture:true});

Events.on("playerInsets",function(v){if(Router.current&&Router.current.page==="player")document.documentElement.style.setProperty("--player-status",(Number(v&&v.top)||0)+"px");});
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
