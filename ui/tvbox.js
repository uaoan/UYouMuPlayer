/* TVBOX / 影视仓 视频源引擎（本地添加 / 手动输入 / 影视仓索引） */
var TVBOX_PREFIX = "tvbox:";
/* 不内置任何影视仓 JSON 索引，视频源统一由用户手动添加或本地导入。 */
var __tvboxNativeCall = call;
var TB_EP_PREFIX = "tbep:";
var TB_UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
var TB_PC_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function tbHash(s) { var h = 2166136261; s = String(s || ""); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function tbJoinUrl(base, rel) {
  rel = String(rel == null ? "" : rel).trim();
  if (!rel) return "";
  if (/^file:/i.test(rel)) return rel;
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.indexOf("//") === 0) return "https:" + rel;
  try { return new URL(rel, base || undefined).href; } catch (_) { return rel; }
}
function tbCleanText(s) {
  return String(s == null ? "" : s)
    .replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”")
    .replace(/\s+/g, " ").trim();
}
function tbStripTags(html) { return tbCleanText(html).replace(/\s+/g, " ").trim(); }
function tbDedupe(rows, keyFn) { var seen = new Set(), out = []; rows.forEach(function (r) { var k = keyFn(r); if (seen.has(k)) return; seen.add(k); out.push(r); }); return out; }

/* Tolerant JSONC parser: stripps comments / trailing commas / raw control chars / JSONP / JS assignment wrappers. */
function tbParseLooseJson(text) {
  var raw = String(text == null ? "" : text).replace(/^\uFEFF/, "").trim();
  if (!raw) throw Error("内容为空");
  function tryParse(s) { try { return { ok: true, v: JSON.parse(s) }; } catch (e) { return { ok: false, e: e }; } }
  var r = tryParse(raw); if (r.ok) return r.v;
  var s = raw;
  var jp = s.match(/^[\w$.\u4e00-\u9fa5]+\s*\(\s*([\s\S]*?)\s*\)\s*;?$/);
  if (jp) { s = jp[1]; r = tryParse(s); if (r.ok) return r.v; }
  if (!/^[\[{]/.test(s)) {
    var am = s.match(/^(?:var|let|const)?\s*[\w$.\u4e00-\u9fa5"'\s]+\s*=\s*([\[{][\s\S]*)$/);
    if (am) { s = am[1].replace(/;\s*$/, ""); }
  }
  while (true) {
    s = s.replace(/^\s+/, "");
    if (s.indexOf("//") === 0) { var nl = s.indexOf("\n"); s = nl >= 0 ? s.slice(nl + 1) : ""; continue; }
    if (s.indexOf("/*") === 0) { var ce = s.indexOf("*/"); s = ce >= 0 ? s.slice(ce + 2) : ""; continue; }
    break;
  }
  if (!/^[\[{]/.test(s)) {
    var fObj = s.indexOf("{"), fArr = s.indexOf("[");
    var f = fObj >= 0 && (fArr < 0 || fObj < fArr) ? fObj : fArr;
    if (f > 0) s = s.slice(f);
  }
  var tail = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
  if (tail >= 0 && tail < s.length - 1) s = s.slice(0, tail + 1);
  var out = "", i = 0, n = s.length, inStr = false, esc = false, quote = "";
  while (i < n) {
    var c = s[i], d = s[i + 1];
    if (inStr) {
      if (esc) { out += c; esc = false; i++; continue; }
      if (c === "\\") { out += c; esc = true; i++; continue; }
      if (c === quote) { inStr = false; out += '"'; i++; continue; }
      if (c === "\n") { out += "\\n"; i++; continue; }
      if (c === "\r") { out += "\\r"; i++; continue; }
      if (c === "\t") { out += "\\t"; i++; continue; }
      if (quote === "'" && c === '"') { out += '\\"'; i++; continue; }
      if (c.charCodeAt(0) < 0x20) { out += "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4); i++; continue; }
      out += c; i++; continue;
    }
    if (c === '"' || c === "'") { inStr = true; quote = c; out += '"'; i++; continue; }
    if (c === "/" && d === "/") { while (i < n && s[i] !== "\n") i++; continue; }
    if (c === "#" && d === "#") { while (i < n && s[i] !== "\n") i++; continue; }
    if (c === "#") { while (i < n && s[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { i += 2; while (i < n && !(s[i] === "*" && s[i + 1] === "/")) i++; i += 2; continue; }
    if (c === ",") { var j = i + 1; while (j < n && /\s/.test(s[j])) j++; if (s[j] === "}" || s[j] === "]") { i++; continue; } }
    out += c; i++;
  }
  r = tryParse(out);
  if (r.ok) return r.v;
  var fixed = tbFixJsonSyntax(out);
  if (fixed !== out) { r = tryParse(fixed); if (r.ok) return r.v; out = fixed; }
  /* Last resort: values missing an opening quote, e.g. ,日韩剧", */
  var repaired = out.replace(/([,:\[])(\s*)([^"\\\s\[\]{},:][^"\\\[\]{},:]*?)(\s*)",/g, function (m, p1, sp, tok) {
    if (/^(true|false|null|\d[\d.eE+-]*)$/.test(tok)) return m;
    return p1 + sp + '"' + tok + '",';
  });
  if (repaired !== out) { r = tryParse(repaired); if (r.ok) return r.v; out = repaired; }
  var lc = Math.max(out.lastIndexOf("}"), out.lastIndexOf("]"));
  if (lc >= 0) { r = tryParse(out.slice(0, lc + 1)); if (r.ok) return r.v; }
  throw Error("JSON 解析失败：" + ((r.e && r.e.message) || "格式错误"));
}
/* Repair unquoted keys / bare string values some unofficial configs contain. */
function tbFixJsonSyntax(s) {
  var res = "", i = 0, n = s.length, inStr = false, esc = false, prevSig = "";
  while (i < n) {
    var c = s[i];
    if (inStr) { res += c; if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') { inStr = false; prevSig = '"'; } i++; continue; }
    if (c === '"') { inStr = true; res += c; i++; continue; }
    if (/\s/.test(c)) { res += c; i++; continue; }
    if (c === ":") {
      res += ":"; i++;
      var j = i; while (j < n && /\s/.test(s[j])) j++;
      var ch = s[j];
      if (ch !== undefined && !/["\[\{\-0-9]/.test(ch)) {
        var k = j; while (k < n && !/[,}\]\r\n]/.test(s[k])) k++;
        var tok = s.slice(j, k).replace(/\s+$/, "");
        if (/^(true|false|null)$/.test(tok)) res += tok;
        else res += '"' + tok.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
        prevSig = "v"; i = k; continue;
      }
      prevSig = ":"; continue;
    }
    if ((prevSig === "{" || prevSig === ",") && c !== "}" && c !== "]") {
      var k2 = s.indexOf(":", i);
      var rest = s.slice(i), stop = rest.search(/[,}\]]/);
      var keyRaw = k2 > i ? s.slice(i, k2).trim() : "";
      var keyClean = keyRaw.replace(/^"+|"+$/g, "").trim();
      if (k2 > i && (stop < 0 || k2 - i < stop) && keyClean && !/["\[\]{}]/.test(keyClean)) {
        res += '"' + keyClean.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
        i = k2; prevSig = '"'; continue;
      }
    }
    res += c;
    prevSig = (c === "{" || c === "[" || c === "," || c === "}" || c === "]" || c === ":") ? c : "v";
    i++;
  }
  return res;
}
function tbHexToBytes(hex) {
  hex = String(hex || "").replace(/\s+/g, "");
  if (!hex || hex.length % 2) return null;
  var out = new Uint8Array(hex.length / 2);
  for (var i = 0; i < out.length; i++) { var v = parseInt(hex.substr(i * 2, 2), 16); if (isNaN(v)) return null; out[i] = v; }
  return out;
}
function tbBytesHead(bytes, n) { var s = ""; for (var i = 0; i < Math.min(bytes.length, n || 400); i++) s += String.fromCharCode(bytes[i]); return s; }
function tbUtf8DecodeBytes(bytes) { try { var s = tbBytesHead(bytes, bytes.length); return decodeURIComponent(escape(s)); } catch (_) { return ""; } }
/* Decode a TVBOX config body: plain JSON / JSONC / JSONP / hex-wrapped JSON, with descriptive errors for pages, images and encrypted configs. */
function tbTrimJs(s) { return String(s || "").replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, ""); }
function tbPadKey16(s) { var k = tbTrimJs(s); if (k.length > 16) return k.slice(0, 16); while (k.length < 16) k += "0"; return k; }
async function tbDecodeCipherWebCrypto(text) {
  var compact = String(text || "").replace(/\s+/g, "");
  if (compact.slice(0, 4) !== "2423" || compact.length <= 26) return null;
  var dataMark = compact.indexOf("2324");
  if (dataMark < 0) return null;
  var dataHex = compact.slice(dataMark + 4, compact.length - 26);
  var fullBytes = tbHexToBytes(compact);
  var cipherBytes = tbHexToBytes(dataHex);
  if (!fullBytes || !cipherBytes || !fullBytes.length || !cipherBytes.length) return null;
  var raw = ""; for (var i = 0; i < fullBytes.length; i++) raw += String.fromCharCode(fullBytes[i]);
  var keyStart = raw.indexOf("$#"), keyEnd = raw.indexOf("#$");
  if (keyStart < 0 || keyEnd <= keyStart) return null;
  var keyStr = tbPadKey16(raw.slice(keyStart + 2, keyEnd));
  var ivStr = tbPadKey16(raw.slice(raw.length - 13));
  if (!crypto || !crypto.subtle) return null;
  var enc = new TextEncoder();
  var key = await crypto.subtle.importKey("raw", enc.encode(keyStr), { name: "AES-CBC" }, false, ["decrypt"]);
  var plainBuf = await crypto.subtle.decrypt({ name: "AES-CBC", iv: enc.encode(ivStr) }, key, new Uint8Array(cipherBytes));
  var decoded = new TextDecoder("utf-8").decode(plainBuf);
  return tbParseLooseJson(decoded);
}
async function tbDecodePackedWeb(text) {
  var m = /[A-Za-z0-9]{8}\*\*/.exec(String(text || ""));
  if (!m) return null;
  var b64 = String(text).slice(m.index + m[0].length).replace(/\s+/g, "");
  var bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  var decoded = new TextDecoder("utf-8").decode(bytes);
  if (!/^\s*[\[{]/.test(decoded)) return null;
  return tbParseLooseJson(decoded);
}
async function tbDecodeConfigText(raw) {
  var t = String(raw == null ? "" : raw).replace(/^\uFEFF/, "").trim();
  if (!t) throw Error("配置内容为空");
  try {
    var nat = await __tvboxNativeCall("tvbox.decodeConfig", { text: t });
    if (nat && nat.text && String(nat.text).trim() !== t) return tbParseLooseJson(String(nat.text));
  } catch (ne) {}
  try { var cw = await tbDecodeCipherWebCrypto(t); if (cw) return cw; } catch (ce) {}
  try { var pw = await tbDecodePackedWeb(t); if (pw) return pw; } catch (pe) {}
  if (/^2423/i.test(t.replace(/\s+/g, ""))) throw Error("影视仓密文配置解密失败");
  return tbDecodeConfigTextLegacy(t);
}
function tbDecodeConfigTextLegacy(text) {
  var t = String(text == null ? "" : text).replace(/^\uFEFF/, "").trim();
  if (!t) throw Error("配置内容为空");
  if (/^<(!doctype|html|head|body|\?xml|script)/i.test(t)) throw Error("该链接返回的是网页而不是影视仓配置（链接可能已失效或已改版）");
  if (/^(?:\uFFFD)+(?:PNG|JFIF)/.test(t) || /^(PNG|JFIF|GIF87a|GIF89a|RIFF)/.test(t) || /^\uFFFD+JFIF/.test(t)) throw Error("该链接返回的是图片，不是影视仓配置");
  var badChars = (t.slice(0, 4096).match(/[\uFFFD\u0000-\u0008\u000E-\u001F]/g) || []).length;
  if (badChars > 24 && badChars / Math.min(4096, t.length) > 0.02) throw Error("该链接返回的是图片或二进制数据，不是影视仓配置");
  if (/^\$#[\s\S]{1,48}#\$/.test(t)) throw Error("该影视仓配置已加密（$#… 密钥格式），客户端无法直接解密");
  var compact = t.replace(/\s+/g, "");
  if (compact.length >= 64 && /^[0-9a-fA-F]+$/.test(compact)) {
    if (compact.slice(0, 4).toLowerCase() === "2423") throw Error("该影视仓配置已加密（$#… 密钥格式），客户端无法直接解密");
    var bytes = tbHexToBytes(compact);
    if (bytes) {
      var head = tbBytesHead(bytes, 64);
      if (/^\$#/.test(head)) throw Error("该影视仓配置已加密（$#… 密钥格式），客户端无法直接解密");
      if (/^\x89?PNG|JFIF|^GIF8/.test(head)) throw Error("该链接返回的是图片，不是影视仓配置");
      var dec = tbUtf8DecodeBytes(bytes);
      if (dec && /^\s*[\[{]/.test(dec)) return tbParseLooseJson(dec);
    }
  }
  return tbParseLooseJson(t);
}

function tbRequest(url, opt) {
  opt = opt || {};
  url = String(url || "").trim();
  if (url.indexOf("//") === 0) url = "https:" + url;
  var headers = Object.assign({ "User-Agent": opt.userAgent || TB_UA, "Accept": "*/*", "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8" }, opt.headers || {});
  function send(u, hs) {
    return __tvboxNativeCall("net.request", { url: u, method: opt.method || "GET", headers: hs, body: opt.body || "", timeoutMs: opt.timeoutMs || 15000 }).then(function (r) {
      if (!r || !r.status) throw Error("网络请求失败");
      if (r.status < 200 || r.status >= 300) { var er = Error("HTTP " + r.status); er.status = r.status; throw er; }
      return { text: String(r.body == null ? "" : r.body), url: r.finalUrl || u, status: r.status };
    });
  }
  function attempt(u, hs, flags) {
    return send(u, hs).catch(function (e) {
      var msg = String(e && e.message || e);
      // Some networks/TLS stacks are stricter than Android's OkHttp: retry over HTTP when the HTTPS handshake is rejected.
      if (!flags.httpTried && /^https:\/\//i.test(u) && /handshake|ssl|tls|certificate|证书|握手|reset|closed|econn|连接|terminated|failed to connect|timeout|超时|网络请求失败/i.test(msg)) {
        return attempt(u.replace(/^https:/i, "http:"), hs, Object.assign({}, flags, { httpTried: true }));
      }
      // 403/412 or handshake failure: retry once with a desktop browser UA + Referer.
      if (!flags.uaTried && (e.status === 403 || e.status === 412 || /handshake|ssl|tls|reset|terminated|超时|timeout|网络请求失败/i.test(msg))) {
        var hs2 = Object.assign({}, hs, { "User-Agent": TB_PC_UA, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" });
        if (!hs2.Referer) hs2.Referer = u.replace(/^(https?:\/\/[^\/]+).*$/i, "$1/");
        return attempt(u, hs2, Object.assign({}, flags, { uaTried: true }));
      }
      throw e;
    });
  }
  return attempt(url, headers, {});
}

/* ================= persistence ================= */
function tbLinkIdOfSourceId(id) {
  if (typeof id !== "string" || id.indexOf(TVBOX_PREFIX) !== 0) return "";
  var rest = id.slice(TVBOX_PREFIX.length);
  if (rest.indexOf("link:") === 0) return rest.slice(5);
  var k = rest.lastIndexOf(":");
  return k > 0 ? rest.slice(0, k) : "";
}
var TvBoxStore = {
  data: null,
  _norm: function (d) {
    if (!d || typeof d !== "object") d = {};
    if (!Array.isArray(d.customLinks)) d.customLinks = [];
    if (!Array.isArray(d.enabled)) d.enabled = [];
    if (!d.localConfigs || typeof d.localConfigs !== "object") d.localConfigs = {};
    if (!d.siteInfo || typeof d.siteInfo !== "object") d.siteInfo = {};
    if (!d.displayNames || typeof d.displayNames !== "object") d.displayNames = {};
    if (!d.linkNames || typeof d.linkNames !== "object") d.linkNames = {};
    if (!d.siteOverrides || typeof d.siteOverrides !== "object") d.siteOverrides = {};
    if (!d.linkSitesCache || typeof d.linkSitesCache !== "object") d.linkSitesCache = {};
    return d;
  },
  _linkKey: function (l) { return String(l && (l.id || l.url) || ""); },
  _mergeLinks: function (a, b) {
    var out = [], seen = {}, seenUrl = {};
    (a || []).concat(b || []).forEach(function (l) {
      if (!l || typeof l !== "object" || !l.id) return;
      var k = String(l.id), u = String(l.url || "").trim();
      if (seen[k] || (u && seenUrl[u])) return;
      seen[k] = true; if (u) seenUrl[u] = true;
      out.push(l);
    });
    return out;
  },
  _readBackupLinks: function () {
    var list = [];
    try { var ls = JSON.parse(localStorage.getItem("tvboxLinksBackupV2") || "null"); if (Array.isArray(ls)) list = list.concat(ls); } catch (_) {}
    try { var sk = Settings.get("tvboxLinksBackupV2", null); if (Array.isArray(sk)) list = list.concat(sk); } catch (_) {}
    return list;
  },
  _writeBackupLinks: function () {
    try {
      var slim = (this.data.customLinks || []).map(function (l) {
        var o = {}; for (var k in l) if (Object.prototype.hasOwnProperty.call(l, k) && k !== "cache" && k !== "sitesCache" && typeof l[k] !== "object") o[k] = l[k];
        return o;
      });
      localStorage.setItem("tvboxLinksBackupV2", JSON.stringify(slim));
      Settings.data["tvboxLinksBackupV2"] = slim;
      Settings.set("tvboxLinksBackupV2", slim);
    } catch (_) {}
  },
  load: function () {
    var sv = (Settings.data && Settings.data.tvboxV1 && typeof Settings.data.tvboxV1 === "object") ? Settings.data.tvboxV1 : null;
    if (this.data) {
      if (sv && sv !== this.data) {
        var self = this;
        var merged = this._norm(Object.assign({}, sv, this.data));
        merged.customLinks = this._mergeLinks(sv.customLinks, this.data.customLinks);
        var en = {}; (sv.enabled || []).concat(this.data.enabled || []).forEach(function (x) { if (x) en[x] = true; });
        merged.enabled = Object.keys(en);
        ["localConfigs","siteInfo","displayNames","linkNames","siteOverrides","linkSitesCache"].forEach(function (k) {
          merged[k] = Object.assign({}, sv[k] || {}, self.data[k] || {});
        });
        this.data = merged;
      }
      if (!this.data.customLinks.length) {
        var bak = this._mergeLinks([], this._readBackupLinks());
        if (bak.length) { this.data.customLinks = bak; try { this.save(); } catch (_) {} }
      }
      if (Settings.data) Settings.data["tvboxV1"] = this.data;
      return this.data;
    }
    var raw = sv || Settings.get("tvboxV1", null);
    var d = this._norm(raw && typeof raw === "object" ? JSON.parse(JSON.stringify(raw)) : null);
    var dirty = false;
    if (d.indexCache) {
      var legacyBuilt = {};
      (Array.isArray(d.indexCache.links) ? d.indexCache.links : []).forEach(function (l) { if (l && l.id) legacyBuilt[l.id] = true; });
      if (Object.keys(legacyBuilt).length) {
        d.enabled = d.enabled.filter(function (id) { var lid = tbLinkIdOfSourceId(id); return !(lid && legacyBuilt[lid]); });
        Object.keys(d.siteInfo).forEach(function (k) { var lid = tbLinkIdOfSourceId(k); if (lid && legacyBuilt[lid]) delete d.siteInfo[k]; });
        var cur = Settings.get("currentSource", ""), clid = tbLinkIdOfSourceId(cur);
        if (clid && legacyBuilt[clid]) Settings.set("currentSource", "");
      }
      d.indexCache = null;
      dirty = true;
    }
    if (!d.customLinks.length) {
      var bak2 = this._mergeLinks([], this._readBackupLinks());
      if (bak2.length) { d.customLinks = bak2; dirty = true; }
    }
    this.data = d;
    if (Settings.data) Settings.data["tvboxV1"] = this.data;
    if (dirty) { try { this.save(); } catch (_) {} }
    return d;
  },
  save: function () {
    if (!this.data) return;
    this._norm(this.data);
    if (Settings.data) Settings.data["tvboxV1"] = this.data;
    try { Settings.set("tvboxV1", this.data); } catch (_) {}
    this._writeBackupLinks();
  }
};

/* ================= store / source ids ================= */
var TVBOX_LINK_PREFIX = TVBOX_PREFIX + "link:";
var TvBox = {
  configCache: {}, resolvedCache: {}, detailCache: {}, listCache: {}, aggCats: {},
  _indexLinks: null, _indexPromise: null, _readyPromise: null, _initTriedAt: 0,

  isTvBoxSource: function (id) { return typeof id === "string" && id.indexOf(TVBOX_PREFIX) === 0; },
  isLinkSource: function (id) { return typeof id === "string" && id.indexOf(TVBOX_LINK_PREFIX) === 0; },
  linkModuleId: function (linkId) { return TVBOX_LINK_PREFIX + linkId; },
  linkIdOfModule: function (id) { return this.isLinkSource(id) ? id.slice(TVBOX_LINK_PREFIX.length) : ""; },
  sourceId: function (linkId, idx) { return TVBOX_PREFIX + linkId + ":" + idx; },
  parseSourceId: function (id) {
    if (!this.isTvBoxSource(id)) return null;
    if (this.isLinkSource(id)) return { linkId: id.slice(TVBOX_LINK_PREFIX.length), idx: -1, link: true };
    var rest = id.slice(TVBOX_PREFIX.length), k = rest.lastIndexOf(":");
    if (k <= 0) return null;
    return { linkId: rest.slice(0, k), idx: Number(rest.slice(k + 1)) };
  },
  prepareSource: async function (id) {
    var p = this.parseSourceId(id);
    if (!p || p.link || !(p.idx >= 0)) return null;
    return await this.resolveSite(p.linkId, p.idx, false, false);
  },
  findLink: function (linkId) {
    var d = TvBoxStore.load();
    var all = (d.customLinks || []).slice();
    return all.find(function (l) { return l.id === linkId; }) || null;
  },
  linkDisplayName: function (linkId) {
    var d = TvBoxStore.load();
    var mid = this.linkModuleId(linkId);
    if (d.linkNames[mid]) return d.linkNames[mid];
    var l = this.findLink(linkId);
    return (l && l.name) || "影视仓";
  },
  linkSitesSync: function (linkId) {
    var d = TvBoxStore.load();
    var c = d.linkSitesCache && d.linkSitesCache[linkId];
    return c && Array.isArray(c.sites) ? c.sites : [];
  },
  cacheLinkSites: function (linkId, sites) {
    var d = TvBoxStore.load();
    d.linkSitesCache[linkId] = { time: Date.now(), v: 3, sites: sites.map(tbSiteCacheEntry) };
    TvBoxStore.save();
  },
  siteFlagsSync: function (linkId, idx) {
    var cached = this.linkSitesSync(linkId), hit = null;
    for (var i = 0; i < cached.length; i++) if (Number(cached[i].idx) === Number(idx)) { hit = cached[i]; break; }
    hit = hit || {};
    return {
      indexs: Number(hit.indexs || 0) || 0,
      searchable: !(hit.searchable === false || hit.searchable === 0 || hit.searchable === "0"),
      quickSearch: !(hit.quickSearch === false || hit.quickSearch === 0 || hit.quickSearch === "0"),
      changeable: !(hit.changeable === false || hit.changeable === 0 || hit.changeable === "0")
    };
  },

  /* ---------- 影视仓链接索引 ---------- */
  parseIndexText: async function (text, baseUrl) {
    var j = await tbDecodeConfigText(text);
    var rows = Array.isArray(j) ? j : (j.urls || j.list || j.sites || []);
    var links = [];
    (rows || []).forEach(function (x) {
      if (!x) return;
      var u = typeof x === "string" ? x : (x.url || x.url1 || x.u || x.api);
      var nm = typeof x === "string" ? x : (x.name || x.title || x.n);
      if (!u) return;
      u = tbJoinUrl(baseUrl, u);
      if (!/^https?:\/\//i.test(u)) return;
      links.push({ id: "l" + tbHash(u), name: String(nm || u), url: u, builtin: true });
    });
    return tbDedupe(links, function (l) { return l.url; });
  },
  fetchIndexLinks: function () {
    this._indexLinks = [];
    return Promise.resolve([]);
  },
  ensureLinks: async function () {
    this._indexLinks = [];
    return [];
  },
  allLinks: function () {
    var d = TvBoxStore.load();
    return (d.customLinks || []).map(function (l) { return Object.assign({ custom: true }, l); });
  },
  refreshIndex: async function () {
    this._indexLinks = [];
    Events.fire("tvboxChanged", {});
    return [];
  },
  addCustomLink: async function (name, url, text) {
    url = String(url || "").trim();
    name = String(name || "").trim();
    var linkId, cfgText, baseUrl, parsedCfg;
    if (text != null && String(text).trim()) {
      cfgText = String(text).replace(/^\uFEFF/, "").trim();
      parsedCfg = await tbDecodeConfigText(cfgText);
      if (!parsedCfg || typeof parsedCfg !== "object") throw Error("配置 JSON 格式无效");
      baseUrl = url || "";
    } else {
      if (!/^https?:\/\//i.test(url)) throw Error("请输入有效的 HTTP(S) 链接");
      var r = await tbRequest(url, { timeoutMs: 15000 });
      cfgText = r.text; baseUrl = r.url || url;
      parsedCfg = await tbDecodeConfigText(cfgText);
      if (!parsedCfg || typeof parsedCfg !== "object") throw Error("该链接不是有效的 TVBOX / 影视仓配置");
    }
    var d = TvBoxStore.load();
    if (!Array.isArray(parsedCfg.sites) && Array.isArray(parsedCfg.urls) && parsedCfg.urls.length) {
      /* 索引格式（urls 数组）：把其中每条影视仓链接都加入本地链接列表 */
      var extra = (await this.parseIndexText(cfgText, baseUrl || "")).map(function (l) { l.builtin = false; l.custom = true; return l; });
      var added = 0;
      extra.forEach(function (l) {
        if (d.customLinks.some(function (x) { return x.id === l.id || x.url === l.url; })) return;
        d.customLinks.push(l); added++;
      });
      if (!added) throw Error("索引中的链接已全部存在");
      TvBoxStore.save(); Events.fire("tvboxChanged", {});
      return { id: extra[0].id, name: name || ("影视仓索引（" + added + " 条链接）"), url: "", custom: true, indexAdded: added };
    }
    if (!Array.isArray(parsedCfg.sites)) throw Error("该配置中没有 sites 站点数据");
    if (text != null && String(text).trim()) {
      linkId = "lc" + tbHash(cfgText) + "_" + Date.now().toString(36);
    } else {
      linkId = "l" + tbHash(url);
      if (d.customLinks.some(function (l) { return l.id === linkId || l.url === url; })) throw Error("该视频源链接已存在");
    }
    if (!name) { try { name = parsedCfg.name || (url ? (new URL(url)).hostname : "TVBOX 视频源"); } catch (_) { name = "TVBOX 视频源"; } }
    var link = { id: linkId, name: name, url: url || "", custom: true, local: text != null && String(text).trim() ? true : false };
    if (link.local) d.localConfigs[linkId] = cfgText;
    d.customLinks.push(link);
    this.configCache[linkId] = { time: Date.now(), cfg: parsedCfg, sites: parsedCfg.sites, baseUrl: baseUrl || "", text: cfgText };
    TvBoxStore.save(); Events.fire("tvboxChanged", {});
    return link;
  },
  removeCustomLink: function (linkId) {
    var d = TvBoxStore.load();
    d.customLinks = d.customLinks.filter(function (l) { return l.id !== linkId; });
    d.enabled = d.enabled.filter(function (sid) { var p = TvBox.parseSourceId(sid); return !p || p.linkId !== linkId; });
    d.enabled.forEach(function (sid) { if (d.siteInfo[sid] && d.siteInfo[sid].linkId === linkId) delete d.siteInfo[sid]; });
    delete d.localConfigs[linkId]; delete TvBox.configCache[linkId];
    TvBoxStore.save(); Events.fire("tvboxChanged", {});
  },

  /* ---------- config / site classification ---------- */
  loadConfig: async function (linkId, force) {
    var link = this.findLink(linkId);
    if (!link) throw Error("影视仓链接不存在");
    var cached = this.configCache[linkId];
    if (!force && cached && cached.ok && Date.now() - cached.time < 10 * 60 * 1000) return cached;
    if (!force && cached && cached.ok === false && Date.now() - cached.time < 60000) throw Error(cached.error || "配置读取失败");
    var d = TvBoxStore.load();
    var text = d.localConfigs && d.localConfigs[linkId] != null ? d.localConfigs[linkId] : null;
    var baseUrl = link.url || "";
    try {
      if (text == null) {
        if (!link.url) throw Error("该影视仓链接没有内容");
        var r = await tbRequest(link.url, { timeoutMs: 15000 });
        text = r.text; baseUrl = r.url || link.url;
      }
      var cfg = await tbDecodeConfigText(text);
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) throw Error("影视仓配置格式无效");
      var sites = Array.isArray(cfg.sites) ? cfg.sites : [];
      if (!sites.length) {
        if (Array.isArray(cfg.urls) && cfg.urls.length) throw Error("该链接是影视仓索引，请通过“添加 TVBOX 源 → TVBOX 链接”导入");
        throw Error("配置中没有 sites 站点数据（可能已改版、失效或需要密码）");
      }
      var entry = { time: Date.now(), ok: true, cfg: cfg, sites: sites, baseUrl: baseUrl, text: text };
      this.configCache[linkId] = entry;
      try {
        var regSites = sites.map(function (rs) {
          return {
            key: String(rs.key || rs.api || ""), name: String(rs.name || ""), api: String(rs.api || ""),
            ext: rs.ext != null ? (typeof rs.ext === "string" ? rs.ext : JSON.stringify(rs.ext)) : "",
            type: Number(rs.type != null ? rs.type : 3),
            jar: rs.jar ? tbJoinUrl(baseUrl, String(rs.jar)) : (cfg.spider ? tbJoinUrl(baseUrl, String(cfg.spider)) : "")
          };
        });
        __tvboxNativeCall("tvbox.registerConfig", { sites: regSites, flags: cfg.flags || [] }).catch(function () {});
      } catch (_) {}
      return entry;
    } catch (e) {
      this.configCache[linkId] = { time: Date.now(), ok: false, error: e.message };
      throw e;
    }
  },
  classifySite: function (site, idx, baseUrl) {
    return tbClassifySite(site, idx, baseUrl);
  },
  resolveSite: function (linkId, idx, showProgress, force) {
    var key = linkId + ":" + idx, self = this;
    if (!force && this.resolvedCache[key]) return Promise.resolve(this.resolvedCache[key]);
    this._resolving = this._resolving || {};
    if (!force && this._resolving[key]) return this._resolving[key];
    var p = this._resolveSiteImpl(linkId, idx, showProgress, force).finally(function () { try { delete self._resolving[key]; } catch (_) {} });
    this._resolving[key] = p;
    return p;
  },
  _resolveSiteImpl: async function (linkId, idx, showProgress, force) {
    var key = linkId + ":" + idx;
    if (!force && this.resolvedCache[key]) return this.resolvedCache[key];
    var cfg = await this.loadConfig(linkId);
    var d = TvBoxStore.load();
    var ov = d.siteOverrides && d.siteOverrides[key];
    var rawSite = cfg.sites[idx] || {};
    var site = ov && ov.site ? Object.assign({}, rawSite, ov.site) : cfg.sites[idx];
    if (!site) throw Error("站点不存在（配置可能已更新）");
    var info = tbClassifySite(site, idx, cfg.baseUrl);
    var progressId = linkId + ":" + idx;
    // 站点自带规则/插件覆盖，例如 XBPQ 的 ext URL 会作为规则地址交给本地缓存下载。
    if (info.kind === "jar" || info.kind === "js" || info.kind === "rule") {
      var extRawForCache = rawSite.ext == null ? "" : (typeof rawSite.ext === "string" ? rawSite.ext : JSON.stringify(rawSite.ext));
      info.extRaw = info.extRaw != null ? info.extRaw : extRawForCache;
    }
    if (ov && ov.ruleText) {
      var rr0 = tbParseRuleAny(ov.ruleText);
      if (rr0 && typeof rr0 === "object") {
        if (rr0["分类url"] || rr0["分类"] || rr0["数组"] || rr0["站名"] || rr0["二次截取"] || rr0["首页"] || rr0["起始页"]) {
          info.kind = "hcx"; info.rule = rr0; info.baseUrl = tbRuleBaseUrl(rr0, info.baseUrl || cfg.baseUrl);
        } else if ((rr0.url || rr0.api) && (info.kind === "unsupported" || info.kind === "js" || info.kind === "rule")) {
          info.kind = "cms"; info.apiUrl = tbJoinUrl(cfg.baseUrl, rr0.url || rr0.api); info.searchUrl = rr0.searchUrl ? tbJoinUrl(cfg.baseUrl, rr0.searchUrl) : "";
        } else if (info.kind === "rule") { info.ruleText = ov.ruleText; info.rule = null; }
      } else if (info.kind === "rule") { info.ruleText = ov.ruleText; info.rule = null; }
    }
    if (info.kind === "rule") {
      var rule = info.rule;
      if (!rule && info.ruleText) rule = tbParseRuleAny(info.ruleText);
      if ((!rule || typeof rule !== "object") && info.extUrl) {
        var ruleText = "", ruleBase = cfg.baseUrl;
        try {
          var rc = await __tvboxNativeCall("tvbox.cacheSite", {
            siteKey: progressId + ":rule:" + (info.key || info.api || "rule"),
            extUrl: info.extUrl, progressId: progressId
          });
          if (rc && rc.extText != null) { ruleText = rc.extText; info.localExtFile = rc.extFile; }
        } catch (_) {}
        if (!ruleText) {
          var r = await tbRequest(info.extUrl, { timeoutMs: 12000 });
          ruleText = r.text; ruleBase = r.url || cfg.baseUrl;
        }
        rule = tbParseLooseJson(ruleText);
        if (rule && typeof rule === "object" && !rule["分类url"] && !rule["分类"] && !rule["数组"] && (rule.url || rule.api || rule.searchUrl)) {
          info = { idx: idx, key: info.key, name: info.name, type: info.type, kind: "cms", api: info.api, apiUrl: tbJoinUrl(ruleBase, rule.url || rule.api), searchUrl: rule.searchUrl ? tbJoinUrl(ruleBase, rule.searchUrl) : "", header: info.header || null, searchable: info.searchable, quickSearch: info.quickSearch, indexs: info.indexs, changeable: info.changeable, extRaw: info.extRaw };
          rule = null;
        } else if (rule && typeof rule === "object" && !rule["分类url"] && !rule["分类"] && (rule["首页"] || rule["起始页"] || rule["二次截取"] || rule["站名"])) {
          /* XBPQ / 文才 style JSON rules are compatible with the HCX rule engine subset. */
        }
      }
      if (info.kind === "rule") {
        if (!rule || typeof rule !== "object") throw Error("规则格式无效");
        if (rule["分类url"] || rule["分类"] || rule["数组"] || rule["站名"] || rule["二次截取"]) {
          info.kind = "hcx"; info.rule = rule; info.baseUrl = tbRuleBaseUrl(rule, cfg.baseUrl);
        } else if (rule.url || rule.api) {
          info.kind = "cms"; info.apiUrl = tbJoinUrl(cfg.baseUrl, rule.url || rule.api);
        } else throw Error("暂不支持该 XBPQ 配置");
      }
    }
    if (info.kind === "unsupported") throw Error("该站点暂不支持：" + (info.reason || info.api || "未知类型"));
    // JS 爬虫站点（drpy2 / live2vod）：下载 JS 引擎与 JS 规则到子源本地目录，使用内置 Rhino JS 引擎执行。
    if (info.kind === "js") {
      info.key = String(rawSite.key || info.key || info.api || "");
      var jsApi = String(rawSite.api || info.jsUrl || info.api || "").trim();
      if (/^https?:\/\//i.test(jsApi)) info.jsUrl = jsApi;
      else if (jsApi && !/^(?:token|local|proxy|file):/i.test(jsApi)) info.jsUrl = tbJoinUrl(cfg.baseUrl, jsApi);
      var jsExtRaw = rawSite.ext == null ? "" : (typeof rawSite.ext === "string" ? rawSite.ext : JSON.stringify(rawSite.ext));
      var jsExtStr = String(jsExtRaw || "").trim();
      var jsExtUrl = "";
      if (/^https?:\/\//i.test(jsExtStr)) jsExtUrl = jsExtStr;
      else if (jsExtStr && jsExtStr.charAt(0) !== "{" && !/^(?:token|local|proxy|file|js):/i.test(jsExtStr)) jsExtUrl = tbJoinUrl(cfg.baseUrl, jsExtStr);
      info.extRaw = jsExtRaw; info.extUrl = jsExtUrl;
      try {
        var jc = await __tvboxNativeCall("tvbox.cacheSite", {
          siteKey: progressId + ":" + (info.api || "js") + ":" + info.key,
          jsUrl: info.jsUrl || "", extUrl: jsExtUrl, progressId: progressId
        });
        if (jc) {
          if (jc.jsFile) info.jsFile = jc.jsFile;
          if (jc.coreFile) info.coreFile = jc.coreFile;
          if (jc.extFile) { info.extFile = jc.extFile; info.localExtFile = jc.extFile; }
          if (jc.extText != null) info.extText = jc.extText;
          if (jc.jsError) throw Error("JS 引擎下载失败：" + jc.jsError);
        }
      } catch (e) {
        if (/^https?:\/\//i.test(String(info.jsUrl || ""))) {
          // 下载失败时仍保留原始地址，由原生层直接联网加载兜底。
          info.jsFile = info.jsUrl;
        } else throw e;
      }
    }
    // 带独立插件的 XBPQ 站点优先使用影视仓原生 jar 解析（支持新版页面与本地缓存规则）。
    if (info.kind === "rule" && /xbpq/i.test(info.api || "")) {
      var siteJarHint = String(rawSite.jar || "").trim();
      var rootJarHint = String((cfg.cfg && cfg.cfg.spider) || "").trim();
      if (siteJarHint || /xbpq/i.test(rootJarHint)) { info.kind = "jar"; info.reason = ""; }
    }
    // TVBOX 爬虫插件地址：站点自身 jar 优先，否则使用配置根 spider 字段
    if (info.kind === "jar") {
      var jarRel = String(rawSite.jar || "").trim() || String((cfg.cfg && cfg.cfg.spider) || "").trim();
      info.jarUrl = jarRel ? tbJoinUrl(cfg.baseUrl, jarRel) : "";
      info.rootSpider = (cfg.cfg && cfg.cfg.spider) ? tbJoinUrl(cfg.baseUrl, String(cfg.cfg.spider)) : "";
      info.key = String(rawSite.key || info.api || "");
      info.extRaw = rawSite.ext == null ? "" : (typeof rawSite.ext === "string" ? rawSite.ext : JSON.stringify(rawSite.ext));
      var extStr = String(info.extRaw || "").trim();
      var extUrl = /^https?:\/\//i.test(extStr) ? extStr : (/^\.{0,2}\//.test(extStr) && extStr.charAt(0) !== "{" ? tbJoinUrl(cfg.baseUrl, extStr) : "");
      info.extUrl = extUrl;
      /* jar 本体统一交给原生 JarLoader 按 URL 哈希共享缓存下载一次；这里只读取远程 ext 文本（不重复下载插件包）。 */
      info.localJar = "";
      if (extUrl) {
        TvBox.extTextCache = TvBox.extTextCache || {};
        var ec = TvBox.extTextCache[extUrl];
        if (ec && Date.now() - ec.time < 10 * 60 * 1000) {
          info.extText = ec.text;
        } else {
          try {
            var er = await tbRequest(extUrl, { timeoutMs: 8000 });
            if (er && er.text) { info.extText = er.text; TvBox.extTextCache[extUrl] = { time: Date.now(), text: er.text }; }
          } catch (_) {
            try {
              var cached = await __tvboxNativeCall("tvbox.cacheSite", { siteKey: "ext:" + tbHash(extUrl), extUrl: extUrl, progressId: "extcache" });
              if (cached && cached.extText != null) info.extText = cached.extText;
            } catch (__) {}
          }
        }
      }
    }
    info.linkId = linkId; info.idx = idx;
    info.timeout = Number(rawSite.timeout) || Number(info.timeout) || 0;
    info.header = info.header || rawSite.header || null;
    info.searchable = tbFlagDefault(rawSite.searchable, tbFlagDefault(info.searchable, 1));
    info.quickSearch = tbFlagDefault(rawSite.quickSearch, tbFlagDefault(info.quickSearch, 1));
    info.indexs = Number(rawSite.indexs != null ? rawSite.indexs : (info.indexs || 0)) || 0;
    info.changeable = tbFlagDefault(rawSite.changeable, tbFlagDefault(info.changeable, 1));
    if (info.extRaw == null) info.extRaw = rawSite.ext == null ? "" : (typeof rawSite.ext === "string" ? rawSite.ext : JSON.stringify(rawSite.ext));
    this.resolvedCache[key] = info; return info;
  },
  inspectLink: async function (linkId, force) {
    var cfg = await this.loadConfig(linkId, force);
    var link = this.findLink(linkId) || { id: linkId, name: linkId };
    var d = TvBoxStore.load(), self = this;
    var sites = cfg.sites.map(function (s, i) {
      var ov = d.siteOverrides && d.siteOverrides[linkId + ":" + i];
      var site = ov && ov.site ? Object.assign({}, s, ov.site) : s;
      var q = tbClassifySite(site, i, cfg.baseUrl);
      if (ov && ov.ruleText) {
        var rr = tbParseRuleAny(ov.ruleText);
        if (rr && typeof rr === "object") {
          if (rr["分类url"] || rr["分类"] || rr["数组"] || rr["站名"] || rr["二次截取"] || rr["首页"] || rr["起始页"]) { q.kind = "hcx"; q.rule = rr; }
          else if ((rr.url || rr.api) && (q.kind === "unsupported" || q.kind === "js" || q.kind === "rule")) { q.kind = "cms"; q.api = rr.url || rr.api; }
        }
      }
      q.supported = true;
      q.hasOverride = !!(ov && (ov.site || ov.ruleText));
      return q;
    });
    sites.forEach(function (s) { s.supported = true; });
    try { self.cacheLinkSites(linkId, sites); } catch (_) {}
    return { link: link, sites: sites, cfg: cfg.cfg };
  },
  enableSite: async function (linkId, idx, activate, onlySelected) {
    var sid = this.sourceId(linkId, idx);
    if (onlySelected) {
      var d0 = TvBoxStore.load();
      d0.enabled = d0.enabled.filter(function (id) { var p = TvBox.parseSourceId(id); return !(p && p.linkId === linkId); });
      if (d0.enabled.indexOf(sid) < 0) d0.enabled.unshift(sid);
      d0.initialized = true;
      TvBoxStore.save();
    }
    var info = await this.resolveSite(linkId, idx);
    var link = this.findLink(linkId) || { name: linkId };
    var cfg = await this.loadConfig(linkId);
    var raw = cfg.sites[idx] || {};
    var d = TvBoxStore.load();
    var mid = this.linkModuleId(linkId);
    if (d.enabled.indexOf(sid) < 0) {
      if (onlySelected) d.enabled.unshift(sid); else d.enabled.push(sid);
    }
    d.siteInfo[sid] = { linkId: linkId, idx: idx, siteKey: String(raw.key || ""), siteName: String(raw.name || info.name || ("站点" + (idx + 1))), linkName: String(this.linkDisplayName(linkId)), kind: info.kind };
    d.initialized = true;
    TvBoxStore.save();
    if (activate) { Settings.set("currentSource", sid); }
    Events.fire("tvboxChanged", { fromSwitch: !!onlySelected });
    return sid;
  },
  disableSite: function (sid) {
    var d = TvBoxStore.load();
    d.enabled = d.enabled.filter(function (x) { return x !== sid; });
    delete d.siteInfo[sid];
    if (Settings.get("currentSource", "") === sid) Settings.set("currentSource", "");
    TvBoxStore.save(); Events.fire("tvboxChanged", {});
  },
  enableLink: async function (linkId, activate) {
    var cfg = await this.loadConfig(linkId, true);
    var link = this.findLink(linkId) || { name: linkId };
    var d = TvBoxStore.load();
    var sites = [];
    cfg.sites.forEach(function (s, i) {
      var ov = d.siteOverrides && d.siteOverrides[linkId + ":" + i];
      var raw = ov && ov.site ? Object.assign({}, s, ov.site) : s;
      var q = tbClassifySite(raw, i, cfg.baseUrl);
      if (ov && ov.ruleText) { var rr = tbParseRuleAny(ov.ruleText); if (rr && typeof rr === "object") { if (rr["分类url"] || rr["分类"] || rr["数组"] || rr["站名"] || rr["二次截取"] || rr["首页"] || rr["起始页"]) q.kind = "hcx"; else if ((rr.url || rr.api) && (q.kind === "unsupported" || q.kind === "js" || q.kind === "rule")) q.kind = "cms"; } }
      sites.push(q);
    });
    if (!sites.length) throw Error("该影视仓中没有子源");
    var mid = this.linkModuleId(linkId);
    d.enabled = d.enabled.filter(function (id) { var p = TvBox.parseSourceId(id); return !(p && p.linkId === linkId && !p.link); });
    if (d.enabled.indexOf(mid) < 0) d.enabled.unshift(mid);
    d.siteInfo[mid] = { linkId: linkId, link: true, linkName: this.linkDisplayName(linkId), siteName: "全部子源", kind: "link" };
    this.cacheLinkSites(linkId, sites);
    d.initialized = true;
    TvBoxStore.save();
    if (activate) Settings.set("currentSource", mid);
    Events.fire("tvboxChanged", {});
    return mid;
  },
  disableLink: function (linkId) {
    var d = TvBoxStore.load(), mid = this.linkModuleId(linkId);
    d.enabled = d.enabled.filter(function (id) { if (id === mid) return false; var p = TvBox.parseSourceId(id); return !(p && p.linkId === linkId); });
    delete d.siteInfo[mid];
    d.enabled.forEach(function (id) { var p = TvBox.parseSourceId(id); if (p && !p.link && p.linkId === linkId) delete d.siteInfo[id]; });
    var cur = Settings.get("currentSource", ""), cp = this.parseSourceId(cur);
    if (cur === mid || (cp && cp.linkId === linkId)) { d.initialized = true; Settings.set("currentSource", ""); }
    TvBoxStore.save(); Events.fire("tvboxChanged", {});
  },
  editLink: function (linkId, name, url) {
    var d = TvBoxStore.load();
    var nm = String(name || "").trim(), nu = String(url || "").trim();
    if (nm) { d.linkNames[this.linkModuleId(linkId)] = nm; }
    var l = (d.customLinks || []).find(function (x) { return x.id === linkId; });
    if (l) { if (nm) l.name = nm; if (nu) l.url = nu; }
    delete this.configCache[linkId];
    this.resolvedCache = {};
    TvBoxStore.save(); Events.fire("tvboxChanged", {});
    return true;
  },
  duplicateLink: function (linkId) {
    var d = TvBoxStore.load();
    var src = this.findLink(linkId);
    if (!src) throw Error("视频源不存在");
    var base = this.linkDisplayName(linkId) || src.name || "TVBOX";
    var name = base + " 副本";
    var newId = "l" + tbHash((src.url || linkId) + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    var copy = { id: newId, name: name, url: src.url || "", custom: true, local: !!src.local };
    d.customLinks.push(copy);
    if (src.local && d.localConfigs[linkId]) d.localConfigs[newId] = d.localConfigs[linkId];
    var oldKey = linkId + ":";
    Object.keys(d.siteOverrides || {}).forEach(function (k) { if (k.indexOf(oldKey) === 0) d.siteOverrides[newId + k.slice(oldKey.length)] = JSON.parse(JSON.stringify(d.siteOverrides[k])); });
    if (d.linkSitesCache && d.linkSitesCache[linkId]) d.linkSitesCache[newId] = JSON.parse(JSON.stringify(d.linkSitesCache[linkId]));
    TvBoxStore.save(); Events.fire("tvboxChanged", {});
    return copy;
  },
  renameLink: function (linkId, name) {
    name = String(name || "").trim(); if (!name) return;
    var d = TvBoxStore.load();
    d.linkNames[this.linkModuleId(linkId)] = name;
    var l = (d.customLinks || []).find(function (x) { return x.id === linkId; });
    if (l) l.name = name;
    TvBoxStore.save(); Events.fire("tvboxChanged", {});
  },
  readSiteFiles: async function (moduleId) {
    var p = this.parseSourceId(moduleId);
    if (!p) throw Error("无效的 TVBOX 视频源");
    var cfg = await this.loadConfig(p.linkId);
    var idx = p.idx;
    if (idx < 0) {
      var sup = cfg.sites.map(function (s, i) { var q = tbClassifySite(s, i, cfg.baseUrl); return { i: i, ok: q.kind !== "unsupported" && q.kind !== "js" }; }).filter(function (x) { return x.ok; });
      idx = sup.length ? sup[0].i : 0;
    }
    var ov = TvBoxStore.load().siteOverrides[p.linkId + ":" + idx];
    var raw = cfg.sites[idx] || {};
    var site = ov && ov.site ? Object.assign({}, raw, ov.site) : raw;
    var info = tbClassifySite(site, idx, cfg.baseUrl);
    var ruleText = "";
    if (ov && ov.ruleText != null) ruleText = ov.ruleText;
    else if (info.kind === "hcx" && info.rule) ruleText = JSON.stringify(info.rule, null, 2);
    else if (info.ruleText) ruleText = info.ruleText;
    else if (info.extUrl) { try { var r = await tbRequest(info.extUrl, { timeoutMs: 12000 }); ruleText = r.text; } catch (e) { ruleText = ""; } }
    else if (info.kind === "js" || info.kind === "unsupported") { var ext = site.ext; ruleText = typeof ext === "string" ? ext : (ext ? JSON.stringify(ext, null, 2) : ""); }
    return {
      linkId: p.linkId, idx: idx,
      sites: cfg.sites.map(function (s, i) { return { idx: i, name: String(s.name || s.key || ("站点" + (i + 1))) }; }),
      manifest: JSON.stringify(site, null, 2), rule: ruleText, kind: info.kind
    };
  },
  saveSiteFiles: async function (moduleId, manifestText, ruleText) {
    var p = this.parseSourceId(moduleId);
    if (!p) throw Error("无效的 TVBOX 视频源");
    await this.loadConfig(p.linkId);
    var idx = p.idx;
    if (idx < 0) throw Error("请选择一个具体子源后再保存规则");
    var parsed;
    try { parsed = tbParseLooseJson(String(manifestText || "").trim()); } catch (e) { throw Error("清单 JSON 格式错误：" + e.message); }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("清单必须是 JSON 对象");
    var d = TvBoxStore.load();
    var key = p.linkId + ":" + idx;
    d.siteOverrides[key] = { site: parsed, ruleText: String(ruleText == null ? "" : ruleText).trim() };
    TvBoxStore.save();
    delete this.resolvedCache[key];
    delete this.configCache[p.linkId];
    try { await this.inspectLink(p.linkId, false); } catch (_) {}
    Events.fire("tvboxChanged", {});
    return key;
  },
  moduleListSync: function () {
    var d = TvBoxStore.load(), self = this, out = [];
    var enabledSet = new Set(d.enabled);
    d.enabled.forEach(function (sid) {
      if (self.isLinkSource(sid)) {
        var linkId = self.linkIdOfModule(sid);
        var name = self.linkDisplayName(linkId);
        var link = self.findLink(linkId);
        var host = "";
        try { if (link && link.url) host = new URL(link.url).hostname; } catch (_) {}
        var cached = self.linkSitesSync(linkId);
        out.push({
          id: sid, name: name, displayName: name, version: "TVBOX", enabled: true,
          description: "TVBOX · 影视仓 · " + (cached.length ? cached.length + " 个子源" : "全部子源"),
          hosts: host ? [host] : [], capabilities: ["categories", "catalog", "search", "detail", "resolve"],
          kind: "tvbox-link", isGroup: true, childCount: cached.length, sourceType: "tvbox", badge: "TVBOX", baseUrl: ""
        });
        cached.forEach(function (s) {
          var childId = self.sourceId(linkId, s.idx);
          var cname = d.displayNames[childId] || s.name;
          out.push({
            id: childId, name: cname, displayName: cname, version: "TVBOX", enabled: true,
            description: "TVBOX · " + name + " · " + s.name,
            hosts: host ? [host] : [], capabilities: ["categories", "catalog", "search", "detail", "resolve"],
            kind: "tvbox-site", implicit: true, parentId: sid, parentName: name, siteKind: s.kind, sourceType: "tvbox", badge: "TVBOX", baseUrl: "",
            searchable: s.searchable !== 0 && s.searchable !== false, quickSearch: s.quickSearch !== 0 && s.quickSearch !== false,
            indexs: Number(s.indexs || 0) || 0, changeable: s.changeable !== 0 && s.changeable !== false
          });
        });
        return;
      }
      var p = self.parseSourceId(sid); if (!p || p.link) return;
      if (enabledSet.has(self.linkModuleId(p.linkId))) return;
      var info = d.siteInfo[sid] || {};
      var sname = d.displayNames[sid] || info.siteName || ("TVBOX 站点 " + (p.idx + 1));
      var shost = "";
      try { var l = self.findLink(p.linkId); if (l && l.url) shost = new URL(l.url).hostname; } catch (_) {}
      out.push({
        id: sid, name: sname, displayName: sname, version: "TVBOX", enabled: true,
        description: "TVBOX · " + (info.linkName || self.linkDisplayName(p.linkId)) + " · " + (info.siteName || sname),
        hosts: shost ? [shost] : [], capabilities: ["categories", "catalog", "search", "detail", "resolve"],
        kind: "tvbox", sourceType: "tvbox", badge: "TVBOX", baseUrl: "",
        searchable: TvBox.siteFlagsSync(p.linkId, p.idx).searchable, quickSearch: TvBox.siteFlagsSync(p.linkId, p.idx).quickSearch,
        indexs: TvBox.siteFlagsSync(p.linkId, p.idx).indexs, changeable: TvBox.siteFlagsSync(p.linkId, p.idx).changeable
      });
    });
    return out;
  },
  ensureReady: function () {
    var self = this;
    if (self._readyPromise) return self._readyPromise;
    var work = (async function () {
      var d = TvBoxStore.load();
      if (!d.enabled.length && !d.initialized) {
        if (Date.now() - self._initTriedAt < 5 * 60 * 1000) return self.moduleListSync();
        self._initTriedAt = Date.now();
        var links = [];
        try { links = (await self.ensureLinks(false)).filter(function (l) { return l.builtin; }); } catch (e) {}
        var tries = 0;
        for (var i = 0; i < links.length && tries < 4; i++) {
          try {
            var cfg = await self.loadConfig(links[i].id);
            var usable = 0;
            for (var s = 0; s < cfg.sites.length; s++) { var q = tbClassifySite(cfg.sites[s], s, cfg.baseUrl); if (q.kind !== "unsupported" && q.kind !== "js") { usable++; break; } }
            if (!usable) { tries++; continue; }
            var mid = await self.enableLink(links[i].id, true);
            /* 首次启用 TVBOX 时默认切换到该影视仓视频源。 */
            Settings.set("currentSource", mid);
            break;
          } catch (e) { tries++; }
        }
      }
      try {
        var stale = TvBoxStore.load().enabled.filter(function (id) { return self.isLinkSource(id); }).map(function (id) { return self.linkIdOfModule(id); }).filter(function (lid) {
          var c = TvBoxStore.load().linkSitesCache[lid];
          return lid && (!c || !c.v || c.v < 3 || !Array.isArray(c.sites) || !c.sites.length || Date.now() - Number(c.time || 0) > 12 * 3600 * 1000);
        });
        if (stale.length) {
          /* 后台静默刷新子源索引，绝不阻塞模块列表与首页加载。 */
          stale.forEach(function (lid) { self.inspectLink(lid, false).then(function () { Events.fire("tvboxChanged", {}); }).catch(function () {}); });
        }
      } catch (_) {}
      return self.moduleListSync();
    })();
    self._readyPromise = Promise.race([
      work,
      new Promise(function (resolve) { setTimeout(function () { resolve(TvBox.moduleListSync()); }, 9000); })
    ]).catch(function () { return self.moduleListSync(); }).finally(function () {
      setTimeout(function () { if (self._readyPromise) self._readyPromise = null; }, 300);
    });
    return self._readyPromise;
  }
};
function tbFlagDefault(v, def) {
  if (v === undefined || v === null || v === "") return def;
  if (v === 0 || v === "0" || v === false) return 0;
  return 1;
}
function tbSiteCacheEntry(s) {
  s = s || {};
  return {
    idx: s.idx, name: s.name, kind: s.kind,
    header: s.header || null,
    searchable: tbFlagDefault(s.searchable, 1),
    quickSearch: tbFlagDefault(s.quickSearch, 1),
    indexs: Number(s.indexs || 0) || 0,
    changeable: tbFlagDefault(s.changeable, 1)
  };
}
function tbParseRuleAny(text) {
  var s = String(text == null ? "" : text).trim();
  if (!s) return null;
  if (s[0] === "{") { try { return tbParseLooseJson(s); } catch (_) {} }
  return tbParseRuleText(s);
}

/* ================= site classification ================= */
function tbRuleBaseUrl(rule, fallback) {
  rule = rule || {};
  var home = String(rule["主页url"] || "").trim();
  if (/^https?:\/\//i.test(home)) return home;
  var keys = ["分类url", "搜索url", "播放url", "详情url", "首页"];
  for (var i = 0; i < keys.length; i++) {
    var v = String(rule[keys[i]] || "").trim();
    if (!/^https?:\/\//i.test(v)) continue;
    var m = v.match(/^https?:\/\/[^\/?#]+/i);
    if (m) return m[0] + "/";
  }
  return fallback || "";
}
function tbClassifyExtObject(out, obj, baseUrl) {
  if (!obj || typeof obj !== "object") { out.reason = "无效扩展配置"; return; }
  if (obj["分类url"] || obj["分类"] || obj["数组"] || obj["站名"] || obj["二次截取"]) {
    out.kind = "hcx"; out.rule = obj; out.baseUrl = tbRuleBaseUrl(obj, baseUrl); return;
  }
  var api = obj.url || obj.api || obj.apiUrl;
  if (api) { out.kind = "cms"; out.apiUrl = tbJoinUrl(baseUrl, api); out.searchUrl = obj.searchUrl ? tbJoinUrl(baseUrl, obj.searchUrl) : ""; return; }
  out.reason = "不支持的 XBPQ 扩展";
}
function tbClassifySite(site, idx, baseUrl) {
  site = site || {};
  var api = String(site.api == null ? "" : site.api).trim();
  var type = Number(site.type);
  var ext = site.ext;
  var out = { idx: idx, key: String(site.key || ("site" + idx)), name: String(site.name || site.key || ("站点" + (idx + 1))).trim(), type: type, api: api, ext: ext, kind: "unsupported", reason: "", header: site.header || null, searchable: tbFlagDefault(site.searchable, 1), quickSearch: tbFlagDefault(site.quickSearch, 1), indexs: Number(site.indexs || 0) || 0, changeable: tbFlagDefault(site.changeable, 1) };
  if (type === 1 && /^https?:\/\//i.test(api)) {
    if (/^https?:\/\//i.test(api) && /\.(js|py|txt|jar|php\?.*=js)(\?|#|$)/i.test(api)) { out.kind = "js"; out.jsUrl = api; out.reason = ""; return out; }
    out.kind = "cms"; out.apiUrl = api; return out;
  }
  if (type === 3 && /xbpq/i.test(api)) {
    // 配置里为该站点指定了独立 jar：直接交给原生插件引擎（csp_XBPQ -> XBPQ），
    // 并把 ext 规则与 jar 缓存到该子源本地目录。
    if (String(site.jar || "").trim()) { out.kind = "jar"; out.reason = ""; return out; }
    if (ext && typeof ext === "object") { tbClassifyExtObject(out, ext, baseUrl); return out; }
    var s = String(ext == null ? "" : ext).trim();
    if (!s) { out.reason = "XBPQ 缺少 ext"; return out; }
    if (s[0] === "{") {
      try { tbClassifyExtObject(out, tbParseLooseJson(s), baseUrl); } catch (e) { out.kind = "rule"; out.ruleText = s; }
      return out;
    }
    if (/^https?:\/\//i.test(s) || /^\.{0,2}\//.test(s)) {
      var u = tbJoinUrl(baseUrl, s);
      if (/\.json(\?|#|$)/i.test(u) || /(^|\/)(libs?|json|rule|hccx)\//i.test(u)) { out.kind = "rule"; out.extUrl = u; }
      else { out.kind = "cms"; out.apiUrl = u; }
      return out;
    }
    if (/[=＝]/.test(s) && /[;；]/.test(s)) { out.kind = "rule"; out.ruleText = s; return out; }
    out.kind = "rule"; out.ruleText = s; return out;
  }
  if (/^csp_[A-Za-z0-9_]+$/i.test(api)) { out.kind = "jar"; out.reason = ""; return out; }
  if (/\.js(\?|#|$)/i.test(api)) { out.kind = "js"; out.jsUrl = api; out.reason = ""; return out; }
  if (type === 3 && /^https?:\/\//i.test(api)) { out.kind = "cms"; out.apiUrl = api; return out; }
  if (type === 0 && /^https?:\/\//i.test(api)) { out.kind = "cms"; out.apiUrl = api; return out; }
  out.reason = api ? ("暂不支持 " + api) : "缺少接口";
  return out;
}
/* Flattened "key=value; key2=value2" XBPQ ext strings. */
function tbParseRuleText(text) {
  var obj = {}, s = String(text || "");
  var parts = [], cur = "", depth = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s[i];
    if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth = Math.max(0, depth - 1);
    if ((c === ";" || c === "；") && depth === 0) { parts.push(cur); cur = ""; } else cur += c;
  }
  parts.push(cur);
  parts.forEach(function (p) {
    p = p.trim(); if (!p) return;
    var k = p.indexOf("="); if (k < 0) k = p.indexOf("："); if (k < 0) return;
    obj[p.slice(0, k).trim()] = p.slice(k + 1).trim();
  });
  return obj;
}

/* ================= HCX / XBPQ rule engine ================= */
/* XBPQ 是影视仓/猫影视常用的 JSON 规则格式：字段可以为空，此时依赖内置默认规则自动探测；
   规则支持 + 拼接、* 通配、[替换:a>>b#c>>d]、[包含/不包含:a#b]、[含序号/不含序号/排序] 等指令。 */
var TB_XBPQ_AUTO = {
  "数组": [
    "hl-list-item&&</li>",
    "myui-vodlist__box&&</div",
    'class="stui-vodlist__box"&&</a',
    "module-poster-item&&</div",
    '<a&&</a>[包含:module-item-cover#vodlist_thumb]',
    'oneVideo">&&<div class="col',
    '"video-img-box&&</p',
    "<article&&</article>",
    '<li class="clearfix">&&</li>',
    'module-item"&&</div+1[不包含:module-item-ru]',
    'module-search-item">&&<div+1',
    "<a&&</a>"
  ],
  "图片": ['data-original="&&"', 'data-src="&&"', 'original="&&"', '<img*src="&&"', 'src="&&"'],
  "标题": ['alt="&&"', 'title="&&"', 'name">&&<', 'class="title">&&<'],
  "链接": ['href="&&"', "href='&&'"],
  "副标题": [
    'module-item-text">&&<',
    '"v_note">&&</div',
    'class="pic-text*text-right">&&<',
    '"v-ins"><p>&&</p>',
    'module-item-note">&&<',
    'class="*remarks"&&<',
    'v-item-bottom">&&</span>',
    'class="pic_text*">&&<',
    '<span class="qb">&&</span>',
    "<span*>&&</span>",
    "<span>&&</span>"
  ],
  "线路数组": [
    "module-tab-item &&</small>",
    "module-tab-item&&</div>",
    "module-tab-item &&</a>",
    'tabindex=*"tab">&&<',
    '"tab"*>&&<[不包含:同]',
    '"hl-text-site">&&<[不包含:评分#微信#扫一扫]',
    "playfrom*>&&</div>",
    "channelname*>&&</a>",
    "tabs-play*>&&</span>",
    '="pull-left"*>&&<',
    "pay-url*>&&</a>",
    'myui-panel__head&&</h3>[包含:fa-sort][替换:排序>>]',
    '<a&&</a>[包含:class="wo"]',
    'href="javascript:void(0);&&</a>[包含:alt]',
    '"radius1*>&&</a>',
    'href="javascript:void(0);"&&</a>',
    '"stui-pannel__head*span>&&</div>[包含:线路]',
    'id="playlist">&&</div>',
    '<h3*>&&</h3>[不包含:正片#猜#热#熱#更#介#榜#情#链#表#荐#排#评#留言#讨论#记#同#最新#演#正在#href=#收藏#明星#分享#相关#]',
    '<h4*>&&</h4>[不包含:正片#猜#热#熱#更#介#榜#情#链#表#荐#排#评#留言#讨论#记#同#最新#演#正在#href=#收藏#明星#分享#相关#]',
    '<h2*>&&</h2>[不包含:正片#猜#热#熱#更#介#榜#情#链#表#排#评#留言#讨论#记#同#最新#演#正在#href=#收藏#明星#分享#相关#]'
  ],
  "线路标题": [
    "换线路&&</ul>",
    "选择播放源&&</ul>",
    "节点列表&&</ul>",
    '<ul*tab-title"&&</ul>',
    '<ul class="nav nav-btn&&</ul>[不包含:首页#电影]',
    '"playname"&&</ul>',
    'from*list"&&</ul>',
    "<dt&&</dt>",
    "play_source_tab&&</div>",
    'data-dropdown-value="&&">',
    'alt="&&"'
  ],
  "播放数组": [
    "hl-sort-list&&</ul>",
    "sort-list clearfix&&</ul>",
    'id="hl-plays-list&&</ul>',
    'id="con_playlist&&</ul>',
    '<ul class="stui-play*list&&</ul>',
    '<ul class="myui-play*list&&</ul>',
    '<ul class="stui-content*playlist&&</ul>',
    '<ul class="content*playlist clearfix"&&</ul>',
    '<div class="stui-content*playlist&&</div>',
    '<ul class="myui-content*list&&</ul>',
    '<ul id="playsx"&&</ul>',
    '<div class="module-play-list&&</div>',
    '<ul class="play_list"&&</ul>',
    '<ul class="large_list&&</ul>',
    '"tab_con"&&</ul>',
    '<ul class="playlist&&</ul>',
    'class="scroll-content&&</div></div>',
    '<ul class="anthology-list-play&&</ul'
  ],
  "播放列表": "<a&&</a>[不包含:src=#original=#background#tab-item#节点#线路#福利#推荐#追剧#游客#留言#求片#影视#下载]",
  "播放标题": [
    "span>&&<",
    'title="&&"',
    ">&&</a>[包含:集#清#版#HD#BD#0P#原画#蓝光#字#正片#0p#TC#TS#DVD#CD#期#季#语#话#1#2#3#4#5#6#7#8#9#]"
  ],
  "播放链接": 'href="&&"[不包含:href="/"#search#show#view#detail#juqing#type#script#Script#read#list#/hot/#index.html#/news/#email#/appxz/#/tags/#.xml#.js#url=http#.app]',
  "简介": ['name="description"*content="&&"', "剧情&&</p>[不包含:首页]", 'class="desc*">&&</'],
  "影片状态": '状态：&&</div>',
  "影片类型": '类型：&&</div>',
  "影片地区": '地区：&&</div>',
  "影片年代": '年代：&&</div>',
  "主演": ["主演：&&</div>", "演员:&&</div>", '主演：&&</p>'],
  "导演": ["导演：&&</div>", "导演:&&</div>", '导演：&&</p>'],
  "剧情": "电影--喜剧&爱情&动作&科幻&剧情&战争&警匪&犯罪&动画&奇幻&武侠&冒险&枪战&恐怖&悬疑&青春&古装&历史&运动&儿童||连续剧--古装&神话&战争&偶像&爱情&喜剧&家庭&犯罪&悬疑&恐怖&武侠&动作&奇幻&剧情&历史||综艺--脱口秀&真人秀&情感&旅游&音乐&舞蹈&美食&纪实&生活||动漫--科幻&热血&搞笑&冒险&校园&动作&运动||纪录片--纪录&历史&传记&音乐&歌舞&短片&科幻",
  "地区": "电影--大陆&香港&台湾&美国&法国&英国&日本&韩国&德国&泰国&印度&俄罗斯&意大利&西班牙&加拿大||连续剧--大陆&香港&台湾&美国&法国&英国&日本&韩国&德国&泰国&印度&俄罗斯&意大利&西班牙&加拿大||综艺--大陆&香港&台湾&日本&韩国&美国&英国||动漫--大陆&日本&韩国&美国&英国&法国||纪录片--大陆&香港&台湾&美国&法国&英国&日本&韩国&德国&泰国&印度&俄罗斯&意大利&西班牙&加拿大",
  "排序": "时间$time#人气$hits#评分$score",
  "年份": ""
};

function tbXpUnescape(s) { return String(s == null ? "" : s).replace(/\\([#&+*\]\[])/g, "$1"); }
function tbXpSplitEsc(s, delim) {
  var out = [], cur = "", i = 0;
  s = String(s == null ? "" : s);
  while (i < s.length) {
    if (s[i] === "\\" && i + 1 < s.length) { cur += s[i] + s[i + 1]; i += 2; continue; }
    if (s.substr(i, delim.length) === delim) { out.push(cur); cur = ""; i += delim.length; continue; }
    cur += s[i++];
  }
  out.push(cur);
  return out.map(tbXpUnescape);
}
function tbXpRegexSrc(pat) {
  var out = "";
  for (var i = 0; i < pat.length; i++) {
    var c = pat[i];
    if (c === "*") { out += "[\\s\\S]*?"; continue; }
    if (c === "\\" && i + 1 < pat.length) { out += "\\" + pat[++i]; continue; }
    if (".+?^${}()|[]\\".indexOf(c) >= 0) out += "\\" + c; else out += c;
  }
  return out;
}
function tbXpFind(text, pat, from) {
  from = from || 0;
  if (!pat) return { index: from, len: 0 };
  if (pat.indexOf("*") < 0) { var i = text.indexOf(pat, from); return { index: i, len: pat.length }; }
  var re = new RegExp(tbXpRegexSrc(pat));
  var m = re.exec(text.slice(from));
  if (!m) return { index: -1, len: 0 };
  return { index: from + m.index, len: m[0].length };
}
function tbXpParseRule(rule) {
  var mods = [], core = "", s = String(rule == null ? "" : rule), i = 0;
  while (i < s.length) {
    var c = s[i];
    if (c === "\\" && i + 1 < s.length) { core += c + s[i + 1]; i += 2; continue; }
    if (c === "[") {
      var j = i + 1;
      while (j < s.length) {
        if (s[j] === "\\") { j += 2; continue; }
        if (s[j] === "]") break;
        j++;
      }
      if (j < s.length) { mods.push(tbXpUnescape(s.slice(i + 1, j))); i = j + 1; continue; }
    }
    core += c; i++;
  }
  core = tbXpUnescape(core);
  var bm = core.match(/^Base64\(([\s\S]*)\)$/i);
  if (bm) { core = bm[1]; mods.push("Base64"); }
  return { core: core, mods: mods };
}
function tbXpReplaceAll(v, from, to, idx) {
  if (!from) return v;
  if (to.indexOf("<序号>") >= 0 && idx !== undefined) to = to.replace(/<序号>/g, String(idx));
  if (from.indexOf("*") >= 0) {
    try { return v.replace(new RegExp(tbXpRegexSrc(from), "g"), function () { return to; }); } catch (_) { return v; }
  }
  return v.split(from).join(to);
}
function tbXpTextMods(val, mods, idx) {
  var v = String(val == null ? "" : val);
  for (var i = 0; i < mods.length; i++) {
    var m = String(mods[i] || "");
    if (m === "Base64") { v = tbApplyTransform(v, "base64"); continue; }
    if (/^替换[:：]/.test(m)) {
      var rest = m.replace(/^替换[:：]/, "");
      var pairs = rest.indexOf("#") >= 0 ? tbXpSplitEsc(rest, "#") : rest.split("||");
      for (var p = 0; p < pairs.length; p++) {
        var k = pairs[p].indexOf(">>"); if (k < 0) continue;
        var from = pairs[p].slice(0, k), to = pairs[p].slice(k + 2);
        if (to === "空") to = "";
        v = tbXpReplaceAll(v, from, to, idx);
      }
      continue;
    }
    if (/^(不包含|排除)[:：]/.test(m)) {
      var ex = tbXpSplitEsc(m.replace(/^(不包含|排除)[:：]/, ""), "#");
      for (var a = 0; a < ex.length; a++) { if (ex[a] && v.indexOf(ex[a]) >= 0) return ""; }
      continue;
    }
    if (/^(包含|保留)[:：]/.test(m)) {
      var inc = tbXpSplitEsc(m.replace(/^(包含|保留)[:：]/, ""), "#");
      var hit = false;
      for (var b = 0; b < inc.length; b++) { if (inc[b] && v.indexOf(inc[b]) >= 0) { hit = true; break; } }
      if (!hit) return "";
      continue;
    }
  }
  return v;
}
function tbXpArrayMods(arr, mods) {
  var a = arr.slice();
  for (var i = 0; i < mods.length; i++) {
    var m = String(mods[i] || "");
    if (/^排序[:：]/.test(m)) {
      var order = m.replace(/^排序[:：]/, "").split(">");
      a.sort(function (x, y) {
        for (var k = 0; k < order.length; k++) {
          var ix = x.indexOf(order[k]), iy = y.indexOf(order[k]);
          if (ix >= 0 && iy < 0) return -1;
          if (iy >= 0 && ix < 0) return 1;
          if (ix >= 0 && iy >= 0 && ix !== iy) return ix - iy;
        }
        return 0;
      });
    } else if (/^(不包含|排除)[:：]/.test(m)) {
      var ex = tbXpSplitEsc(m.replace(/^(不包含|排除)[:：]/, ""), "#");
      a = a.filter(function (x) { return !ex.some(function (t) { return t && x.indexOf(t) >= 0; }); });
    } else if (/^(包含|保留)[:：]/.test(m)) {
      var inc = tbXpSplitEsc(m.replace(/^(包含|保留)[:：]/, ""), "#");
      a = a.filter(function (x) { return inc.some(function (t) { return t && x.indexOf(t) >= 0; }); });
    } else if (/^(不含序号|含序号)[:：]/.test(m)) {
      var keep = /^含序号/.test(m);
      var ranges = tbXpSplitEsc(m.replace(/^(不含序号|含序号)[:：]/, ""), "#");
      var ok = function (i) {
        return ranges.some(function (r) {
          if (/^\d+$/.test(r)) return i === Number(r);
          var mm = r.match(/^(\d*)-(\d*)$/);
          if (mm) { var s = mm[1] === "" ? 0 : Number(mm[1]), e = mm[2] === "" ? 1e9 : Number(mm[2]); return i >= s && i <= e; }
          return false;
        });
      };
      a = a.filter(function (_, i) { return keep ? ok(i) : !ok(i); });
    }
  }
  return a;
}
function tbXpSplitPlus(rule) {
  var out = [], cur = "", depth = 0;
  for (var i = 0; i < rule.length; i++) {
    var c = rule[i];
    if (c === "\\" && i + 1 < rule.length) { cur += c + rule[i + 1]; i++; continue; }
    if (c === "[") depth++; else if (c === "]") depth = Math.max(0, depth - 1);
    if (c === "+" && depth === 0) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}
function tbXpRuleText(text, rule, idx) {
  if (rule == null) return "";
  var r = String(rule); if (!r) return "";
  text = String(text == null ? "" : text);
  return tbXpSplitPlus(r).map(function (part) {
    var pr = tbXpParseRule(part), core = pr.core;
    if (!core) return tbXpTextMods("", pr.mods, idx);
    var k = core.indexOf("&&");
    if (k < 0) return tbXpTextMods(core, pr.mods, idx);
    var pre = core.slice(0, k), post = core.slice(k + 2);
    if (/^\d+$/.test(pre) && /^\d+$/.test(post)) return tbXpTextMods(text.slice(Number(pre), Number(post)), pr.mods, idx);
    var start = 0;
    if (pre) { var fs = tbXpFind(text, pre, 0); if (fs.index < 0) return ""; start = fs.index + fs.len; }
    var out;
    if (!post) out = text.slice(start);
    else { var fe = tbXpFind(text, post, start); out = fe.index < 0 ? text.slice(start) : text.slice(start, fe.index); }
    return tbXpTextMods(out, pr.mods, idx);
  }).join("");
}
/* Compatibility alias for other helpers (e.g. 跳转播放链接 extraction). */
function tbRuleText(text, rule) { return tbXpRuleText(text, rule); }
function tbXpExtractArray(text, rule) {
  var pr = tbXpParseRule(rule), core = pr.core;
  if (!core) return [];
  text = String(text == null ? "" : text);
  if (core === "空") return [text];
  var k = core.indexOf("&&");
  if (k < 0) {
    var t = text.trim();
    if (t && (t[0] === "{" || t[0] === "[")) {
      try {
        var j = tbParseLooseJson(t), cur = j, path = core.split(".");
        for (var pi = 0; pi < path.length; pi++) { if (cur == null) break; cur = cur[path[pi]]; }
        if (Array.isArray(cur)) return cur.map(function (x) { return typeof x === "string" ? x : JSON.stringify(x); });
      } catch (_) {}
    }
    return [];
  }
  var pre = core.slice(0, k), post = core.slice(k + 2);
  if (!pre && !post) return [text];
  var out = [], pos = 0, guard = 0, n = text.length;
  while (pos <= n && guard++ < 6000) {
    var fs = pre ? tbXpFind(text, pre, pos) : { index: pos, len: 0 };
    if (fs.index < 0) break;
    var from = fs.index + fs.len;
    if (!post) { out.push(text.slice(from)); break; }
    var fe = tbXpFind(text, post, from);
    if (fe.index < 0) { out.push(text.slice(from)); break; }
    out.push(text.slice(from, fe.index));
    pos = fe.index + Math.max(1, fe.len);
  }
  var items = [];
  for (var i = 0; i < out.length; i++) {
    var v = tbXpTextMods(out[i], pr.mods, i);
    if (v !== "") items.push(v);
  }
  return tbXpArrayMods(items, pr.mods);
}
function tbExtractAll(text, rule) { return tbXpExtractArray(text, rule); }

function tbXpTplVariants(raw, ctype) {
  var parts = tbXpSplitEsc(raw, "||").map(function (x) { return x.trim(); }).filter(Boolean);
  if (!parts.length) return [];
  if (!parts.every(function (x) { return x.indexOf("--") >= 0; })) return parts;
  var alias = { "电视剧": "连续剧", "剧集": "连续剧", "连续剧": "连续剧", "动漫": "动漫", "动画": "动漫", "电影": "电影", "综艺": "综艺", "纪录片": "纪录片", "首页": "首页", "搜索": "搜索" };
  var want = alias[ctype] || ctype || "";
  var pick = [];
  parts.forEach(function (p) {
    var pi = p.indexOf("--"); if (pi < 0) return;
    var n = p.slice(0, pi).trim(), v = p.slice(pi + 2);
    if (n === "默认" || (want && (n === want || alias[n] === want))) pick.push(v);
  });
  if (!pick.length) parts.forEach(function (p) { var pi = p.indexOf("--"); if (pi >= 0) pick.push(p.slice(pi + 2)); });
  return pick;
}
function tbXpRuleList(rule, keys, autoKey, ctype) {
  var raw = "";
  for (var i = 0; i < keys.length; i++) {
    var v = rule[keys[i]];
    if (v != null && String(v).trim() !== "") { raw = String(v); break; }
  }
  var cands = [];
  if (raw) cands = tbXpTplVariants(raw, ctype);
  if (autoKey && TB_XBPQ_AUTO[autoKey]) {
    var d = TB_XBPQ_AUTO[autoKey];
    (Array.isArray(d) ? d : [d]).forEach(function (x) { cands.push(x); });
  }
  return cands;
}
function tbXpText(text, cands) {
  for (var i = 0; i < cands.length; i++) {
    var v = "";
    try { v = tbCleanText(tbXpRuleText(text, cands[i])); } catch (_) { v = ""; }
    if (v) return v;
  }
  return "";
}
function tbXpArrayFrom(text, rule, keys, autoKey, ctype) {
  var cands = tbXpRuleList(rule, keys, autoKey, ctype);
  for (var i = 0; i < cands.length; i++) {
    var arr = [];
    try { arr = tbXpExtractArray(text, cands[i]); } catch (_) { arr = []; }
    if (arr.length) return arr;
  }
  return [];
}

/* ---- category list + filters (影视仓 XBPQ 格式) ---- */
function tbXpParseClassList(rule) {
  var cls = rule["分类"], out = [];
  if (Array.isArray(cls)) {
    cls.forEach(function (c) {
      if (!c) return;
      if (typeof c === "string") { out.push({ id: c, name: c }); return; }
      var n = String(c.name || c.title || c.label || "").trim(), id = c.id != null ? c.id : (c.value != null ? c.value : c.type_id != null ? c.type_id : n);
      if (n) out.push({ id: String(id), name: n });
    });
    return out;
  }
  if (cls && typeof cls === "object") {
    Object.keys(cls).forEach(function (k) { out.push({ id: String(k), name: String(cls[k]) }); });
    return out;
  }
  cls = String(cls == null ? "" : cls).trim();
  function add(name, id) {
    name = String(name || "").trim(); if (!name) return;
    var sid = String(id == null || id === "" ? name : id).trim();
    if (!sid) sid = name;
    out.push({ id: sid, name: name });
  }
  if (cls.indexOf("#") >= 0 || cls.indexOf("$") >= 0) {
    cls.split("#").forEach(function (part, i) {
      part = part.trim(); if (!part) return;
      var name = part, id = String(i + 1), d = part.lastIndexOf("$");
      if (d >= 0) { name = part.slice(0, d).trim(); id = part.slice(d + 1).trim(); }
      add(name, id);
    });
  } else if (cls) {
    var names = cls.split("&"), vals = String(rule["分类值"] == null ? "" : rule["分类值"]).split("&");
    names.forEach(function (name, i) {
      if (!String(name).trim()) return;
      add(name, vals[i] != null && vals[i] !== "" ? vals[i] : String(i + 1));
    });
  }
  return out;
}
function tbXpAliasType(name) {
  var m = { "电视剧": "连续剧", "剧集": "连续剧", "连续剧": "连续剧", "动画": "动漫", "动漫": "动漫" };
  return m[name] || name || "";
}
function tbXpValidList(v) {
  if (v == null) return false;
  v = String(v).trim();
  if (!v) return false;
  if (v.indexOf("&&") >= 0 || v.indexOf("：") >= 0 || v.indexOf("</") >= 0 || v.indexOf("<a") >= 0) return false;
  return true;
}
function tbXpFilterGroups(rule, cateId, idx, tpl, cateName) {
  var groups = [];
  var raw = rule["筛选"] && rule["筛选"][String(cateId)];
  if (Array.isArray(raw)) {
    raw.forEach(function (g) {
      if (!g) return;
      var key = String(g.key || g.name || "filter"), name = String(g.name || g.key || "筛选");
      var opts = [], vals = g.value || g.values || g.options || [];
      if (typeof vals === "string") vals = vals.split("#");
      vals.forEach(function (o) {
        if (o == null) return;
        if (typeof o === "string") {
          var k = o.lastIndexOf("$");
          if (k >= 0) opts.push({ value: o.slice(k + 1).trim(), label: o.slice(0, k).trim() });
          else if (o.trim()) opts.push({ value: o.trim(), label: o.trim() });
          return;
        }
        var v = o.v !== undefined ? o.v : (o.value !== undefined ? o.value : (o.id !== undefined ? o.id : ""));
        var n = o.n || o.name || o.label || o.title || v;
        opts.push({ value: String(v), label: String(n) });
      });
      opts = opts.filter(function (x) { return x.label !== "" || x.value !== ""; });
      if (opts.length && !opts.some(function (x) { return x.value === ""; })) opts.unshift({ value: "", label: "全部" });
      if (opts.length) groups.push({ key: key, name: name, options: opts });
    });
    if (groups.length) return groups;
  }
  function optsFromDollar(s) {
    var o = [];
    String(s || "").split("#").forEach(function (part) {
      part = part.trim(); if (!part) return;
      if (part === "全部" || part === "*") return;
      var loop = part.indexOf("=") >= 0 && part.indexOf("$") < 0 && part.indexOf("&") >= 0 ? part.split("&") : null;
      if (loop) {
        loop.forEach(function (x) { x = x.trim(); if (x && x !== "全部" && x !== "*") o.push({ value: x, label: x }); });
        return;
      }
      var d = part.lastIndexOf("$");
      if (d >= 0) o.push({ value: part.slice(d + 1).trim(), label: part.slice(0, d).trim() });
      else o.push({ value: part, label: part });
    });
    return o;
  }
  function pushGroup(key, label, o) {
    o = (o || []).filter(function (x) { return x && (x.label || x.value); });
    if (!o.length) return;
    if (!o.some(function (x) { return x.value === ""; })) o.unshift({ value: "", label: "全部" });
    groups.push({ key: key, name: label, options: o });
  }
  // 类型：通常是 电影$1#电视剧$2（覆盖分类 id），也可能是 动作&喜剧（class 参数）
  if (tbXpValidList(rule["类型"])) {
    var ts = String(rule["类型"]);
    if (ts.indexOf("||") >= 0) { var tg = ts.split("||"); ts = tg[idx] != null ? tg[idx] : (tg[0] || ""); }
    if (ts.indexOf("&") >= 0 && ts.indexOf("$") < 0) {
      pushGroup("class", "类型", ts.split("&").map(function (x) { x = x.trim(); return x && x !== "全部" && x !== "*" ? { value: x, label: x } : null; }).filter(Boolean));
    } else {
      pushGroup("cateId", "类型", optsFromDollar(ts));
    }
  }
  [["剧情", "class", "类型"], ["地区", "area", "地区"], ["语言", "lang", "语言"], ["字母", "letter", "字母"], ["排序", "by", "排序"]].forEach(function (x) {
    var fk = x[0], key = x[1], label = x[2], field = null, isAuto = false;
    if (tbXpValidList(rule[fk])) { field = rule[fk]; }
    else if (TB_XBPQ_AUTO[fk] && tpl.indexOf("{" + key + "}") >= 0) { field = TB_XBPQ_AUTO[fk]; isAuto = true; }
    if (!field) return;
    var s = String(field);
    if (isAuto) {
      var parts = s.split("||"), want = tbXpAliasType(cateName), chosen = "";
      for (var i = 0; i < parts.length; i++) { var pi = parts[i].indexOf("--"); if (pi >= 0 && parts[i].slice(0, pi).trim() === want) { chosen = parts[i].slice(pi + 2); break; } }
      if (!chosen && parts.length) { var p0 = parts[0].indexOf("--"); chosen = p0 >= 0 ? parts[0].slice(p0 + 2) : parts[0]; }
      s = chosen;
    } else if (s.indexOf("||") >= 0) {
      var sg = s.split("||"); s = sg[idx] != null ? sg[idx] : (sg[0] || "");
    }
    var opts;
    if (fk === "排序") opts = optsFromDollar(s);
    else if (s.indexOf("$") >= 0) opts = optsFromDollar(s);
    else opts = s.split("&").map(function (v) { v = v.trim(); return v && v !== "全部" && v !== "*" ? { value: v, label: v } : null; }).filter(Boolean);
    pushGroup(key, label, opts);
  });
  var yv = rule["年份"];
  if ((tbXpValidList(yv) && yv) || tpl.indexOf("{year}") >= 0) {
    var yo = [];
    if (yv && tbXpValidList(yv) && /^\d{4}\s*-\s*\d{4}$/.test(String(yv).trim())) {
      var pp = String(yv).trim().split("-"), a = Number(pp[0]), b = Number(pp[1]);
      for (var y = Math.max(a, b); y >= Math.min(a, b); y--) yo.push({ value: String(y), label: String(y) });
    } else {
      var cy = new Date().getFullYear();
      for (var yy = cy; yy >= cy - 15; yy--) yo.push({ value: String(yy), label: String(yy) });
    }
    pushGroup("year", "年份", yo);
  }
  return groups;
}
function tbHcxCategories(rule) {
  var cats = tbXpParseClassList(rule), tpl = String(rule["分类url"] || rule["分类链接"] || "");
  return cats.map(function (c, i) {
    return { id: String(c.id), name: c.name, filters: tbXpFilterGroups(rule, c.id, i, tpl, tbXpAliasType(c.name)) };
  });
}

/* ---- headers ---- */
function tbXpHeaders(rule, extraKey) {
  var h = {};
  function parsePairs(raw) {
    if (!raw) return;
    if (typeof raw === "object") {
      Object.keys(raw).forEach(function (k) { if (k) h[k] = String(raw[k]); });
      return;
    }
    String(raw).split("#").forEach(function (pair) {
      var k = pair.indexOf("$"); if (k <= 0) return;
      var name = pair.slice(0, k).trim(), val = pair.slice(k + 1).trim();
      if (!name || /[\r\n]/.test(name + val)) return;
      if (val === "MOBILE_UA" || val === "UA") val = TB_UA;
      else if (val === "PC_UA") val = TB_PC_UA;
      h[name] = val;
    });
  }
  parsePairs(rule["请求头"] || rule["头部集合"] || rule["headers"]);
  if (extraKey && rule[extraKey]) parsePairs(rule[extraKey]);
  ["User-Agent", "Cookie", "Referer", "Origin", "Accept-Language", "X-Requested-With"].forEach(function (k) {
    if (rule[k] != null && String(rule[k]).trim() !== "") h[k] = String(rule[k]).trim();
  });
  var hasUA = Object.keys(h).some(function (k) { return k.toLowerCase() === "user-agent"; });
  if (!hasUA) {
    var ua = rule["ua"] || rule["UA"] || "";
    if (/电脑|pc|desktop|window/i.test(String(ua))) h["User-Agent"] = TB_PC_UA;
    else if (/^Mozilla\//i.test(String(ua))) h["User-Agent"] = String(ua);
    else h["User-Agent"] = TB_UA;
  }
  if (!h["Cookie"] && rule.cookie) h["Cookie"] = String(rule.cookie);
  return h;
}
function tbHcxHeaders(rule, key) { return tbXpHeaders(rule, key); }
function tbDecodeEntities(s) {
  return String(s == null ? "" : s).replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ");
}

/* ---- item mapping from HTML blocks ---- */
function tbXpMapItems(blocks, rule, baseUrl, prefix, ctype) {
  prefix = prefix || "";
  var titleC = tbXpRuleList(rule, [prefix + "标题", "标题"], "标题", ctype);
  var subC = tbXpRuleList(rule, [prefix + "副标题", "副标题"], "副标题", ctype);
  var imgC = tbXpRuleList(rule, [prefix + "图片", "图片"], "图片", ctype);
  var linkC = tbXpRuleList(rule, [prefix + "链接", "链接"], "链接", ctype);
  var out = [];
  blocks.forEach(function (b) {
    var title = tbXpText(b, titleC);
    if (!title) return;
    var sub = tbXpText(b, subC);
    var img = "", iv = "";
    for (var i = 0; i < imgC.length; i++) { try { iv = tbXpRuleText(b, imgC[i]).trim(); } catch (_) { iv = ""; } if (iv) { img = iv; break; } }
    if (img.indexOf("<") >= 0) img = (img.match(/src\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    img = tbJoinUrl(baseUrl, tbDecodeEntities(img));
    var href = "", hv = "";
    for (var j = 0; j < linkC.length; j++) {
      try { hv = tbXpRuleText(b, linkC[j]).trim(); } catch (_) { hv = ""; }
      if (hv && hv.indexOf("<") < 0 && !/^javascript:/i.test(hv)) { href = hv; break; }
    }
    if (!href) { var hm = b.match(/href\s*=\s*["']([^"']+)["']/i); if (hm) href = hm[1]; }
    if (!href) { var dm = b.match(/data-(?:url|href|src)\s*=\s*["']([^"']+)["']/i); if (dm) href = dm[1]; }
    href = tbDecodeEntities(href).trim();
    if (!href) return;
    href = tbJoinUrl(baseUrl, href);
    if (!/^https?:\/\//i.test(href)) return;
    out.push({ title: title, subtitle: sub, cover: img, link: href });
  });
  return out;
}

/* ---- category URL (supports XBPQ {class}/{area}/{year}/{by}/{lang}/{cateId}/{catePg} and [firstPage] variants) ---- */
function tbXpCategoryUrl(rule, cateId, page, filters) {
  var tpl = String(rule["分类url"] || rule["分类链接"] || "").trim();
  if (!tpl) return "";
  var semi = tpl.indexOf(";;"); if (semi >= 0) tpl = tpl.slice(0, semi);
  var bm = tpl.match(/^([\s\S]*?)\[([^\]]+)\]$/);
  if (bm) {
    var inner = bm[2].replace(/^firstPage\s*=\s*/i, "").replace(/^第一页\s*=\s*/i, "");
    if (page <= 1 && inner && (inner.indexOf("{") >= 0 || /^https?:\/\//i.test(inner) || inner[0] === "/")) tpl = inner;
    else tpl = bm[1];
  }
  filters = filters || {};
  var map = {
    cateid: String(filters.cateId || cateId || ""), catepg: String(page || 1), page: String(page || 1),
    by: filters.by || "", class: filters.class || "", area: filters.area || "", lang: filters.lang || "", letter: filters.letter || "", year: filters.year || ""
  };
  Object.keys(filters).forEach(function (k) { var lk = k.toLowerCase(); if (!(lk in map)) map[lk] = filters[k] == null ? "" : String(filters[k]); });
  tpl = tpl.replace(/\{([A-Za-z0-9_]+)\}/g, function (_, k) {
    var lk = k.toLowerCase();
    if (lk in map) return encodeURIComponent(String(map[lk] == null ? "" : map[lk]));
    return "";
  });
  return tpl;
}
function tbHcxCategoryUrl(site, cateId, page, filters) {
  var rule = site.rule || {};
  var tpl = tbXpCategoryUrl(rule, cateId, page, filters);
  if (!tpl) return "";
  return tbJoinUrl(rule["主页url"] || site.baseUrl || site.api || "", tpl);
}

/* ---- category list ---- */
async function tbHcxCatalog(site, source, category, page, filters) {
  var rule = site.rule || {};
  var cid = (filters && filters.cateId) || category;
  var url = tbHcxCategoryUrl(site, cid, page, filters);
  if (!url) throw Error("该站点缺少分类地址规则");
  var r = await tbRequest(url, { timeoutMs: 15000, headers: tbXpHeaders(rule) });
  var html = r.text, base = rule["主页url"] || r.url || site.baseUrl || url;
  var cname = "";
  try {
    var cls = tbXpParseClassList(rule);
    for (var i = 0; i < cls.length; i++) if (String(cls[i].id) === String(cid)) { cname = cls[i].name; break; }
  } catch (_) {}
  var scope = html, cutRule = rule["数组二次截取"] || rule["二次截取"];
  if (cutRule) { var cut = tbXpRuleText(html, cutRule); if (cut && cut.trim()) scope = cut; }
  var blocks = tbXpArrayFrom(scope, rule, ["数组"], "数组", tbXpAliasType(cname) || "搜索结果");
  if (!blocks.length && scope !== html) blocks = tbXpArrayFrom(html, rule, ["数组"], "数组", tbXpAliasType(cname) || "搜索结果");
  if (!blocks.length && scope !== html) blocks = tbXpArrayFrom(scope, rule, ["数组"], "数组", "");
  var rows = tbXpMapItems(blocks, rule, base, "", tbXpAliasType(cname) || "搜索结果");
  var items = rows.map(function (x, i) {
    var rawId = x.link || ("item" + i);
    return { id: source + ":" + rawId, sourceId: rawId, title: x.title, cover: x.cover, remark: x.subtitle, subtitle: x.subtitle, typeName: x.subtitle, channelName: "TVBOX · " + (site.linkName || "影视仓") + " · " + site.name };
  });
  items = tbDedupe(items, function (x) { return x.sourceId; });
  return { items: items, hasMore: items.length > 0 };
}

/* ---- search ---- */
async function tbHcxSearch(site, source, query, page) {
  var rule = site.rule || {};
  var host = rule["主页url"] || site.baseUrl || "";
  var tpl = String(rule["搜索url"] || "").trim();
  var isDefault = false, method = "GET", body = "";
  if (!tpl) { tpl = "/index.php/ajax/suggest?mid=1&wd={wd}&limit=500"; isDefault = true; }
  if (/;post;/i.test(tpl)) {
    var segs = tpl.split(";");
    tpl = segs[0]; method = "POST"; body = segs.slice(2).join(";");
  }
  var semi = tpl.indexOf(";;"); if (semi >= 0) tpl = tpl.slice(0, semi);
  var pgPlace = /\{pg\}|\{page\}|\{catePg\}|\{catepg\}/i.test(tpl) || /\*\*\*?/.test(tpl) && /\{pg\}|\{page\}/i.test(tpl);
  if (page > 1 && !pgPlace && !isDefault) return { items: [], hasMore: false };
  var enc = encodeURIComponent(query);
  function fill(s) {
    return String(s)
      .replace(/\{wd\}|\{key\}|\{query\}/gi, enc)
      .replace(/\*\*\*?/g, enc)
      .replace(/\{pg\}|\{page\}|\{catePg\}/gi, String(page || 1));
  }
  var url = fill(tpl); if (method === "POST") body = fill(body);
  url = tbJoinUrl(host, url);
  var r = await tbRequest(url, { timeoutMs: 15000, headers: tbXpHeaders(rule, "搜索请求头"), method: method, body: body || "" });
  var text = r.text, base = r.url || host || url;
  var trimmed = String(text || "").trim();
  if (trimmed[0] === "{" || trimmed[0] === "[") {
    var j = null;
    try { j = tbParseLooseJson(trimmed); } catch (_) { j = null; }
    if (j) {
      var arr = Array.isArray(j) ? j : (Array.isArray(j.list) ? j.list : (j.data && Array.isArray(j.data.list) ? j.data.list : null));
      if (arr) {
        var jitems = [];
        arr.forEach(function (it) {
          if (!it || typeof it !== "object") return;
          var name = String(it.vod_name || it.name || it.title || "").trim(); if (!name) return;
          var pic = String(it.vod_pic || it.pic || it.cover || it.pic_thumb || it.vod_pic_thumb || "").trim();
          var remark = String(it.vod_remarks || it.note || it.remarks || "").trim();
          var rid = it.vod_id != null ? it.vod_id : (it.id != null ? it.id : "");
          var link = "";
          if (typeof rid === "string" && /^https?:\/\//i.test(rid)) link = rid;
          else if (typeof it.url === "string" && /^https?:\/\//i.test(it.url)) link = it.url;
          else if (rid !== "" && rid != null) {
            var hostOnly = String(host || base || "").replace(/\/+$/, "");
            var tplDetail = String(rule["详情url"] || rule["二级url"] || "").trim();
            if (tplDetail) link = tbJoinUrl(host, tplDetail.replace(/\{id\}|\{vodId\}|\{ids\}|\{vod_id\}/gi, encodeURIComponent(String(rid))));
            else link = hostOnly + "/index.php/vod/detail/id/" + encodeURIComponent(String(rid)) + ".html";
          }
          if (!link) return;
          if (pic && !/^https?:\/\//i.test(pic) && pic.indexOf("//") !== 0) pic = tbJoinUrl(host || base, pic);
          jitems.push({ id: source + ":" + link, sourceId: link, title: name, cover: pic, remark: remark, subtitle: remark, typeName: remark, channelName: "TVBOX · " + (site.linkName || "影视仓") + " · " + site.name });
        });
        return { items: tbDedupe(jitems, function (x) { return x.sourceId; }), hasMore: false };
      }
    }
  }
  var scope = text;
  if (rule["搜索二次截取"]) { var cut = tbXpRuleText(text, rule["搜索二次截取"]); if (cut && cut.trim()) scope = cut; }
  var blocks = tbXpArrayFrom(scope, rule, ["搜索数组"], "数组", "搜索");
  if (!blocks.length) blocks = tbXpArrayFrom(scope, rule, ["搜索数组", "数组"], "数组", "搜索");
  if (!blocks.length) blocks = tbXpArrayFrom(htmlOr(scope), rule, ["搜索数组", "数组"], "数组", "");
  var rows = tbXpMapItems(blocks, rule, base, "搜索", "搜索");
  if (!rows.length && blocks.length) rows = tbXpMapItems(blocks, rule, base, "", "搜索");
  var items2 = rows.map(function (x, i) {
    var rawId = x.link || ("item" + i);
    return { id: source + ":" + rawId, sourceId: rawId, title: x.title, cover: x.cover, remark: x.subtitle, subtitle: x.subtitle, channelName: "TVBOX · " + (site.linkName || "影视仓") + " · " + site.name };
  });
  items2 = tbDedupe(items2, function (x) { return x.sourceId; });
  return { items: items2, hasMore: pgPlace && items2.length > 0 };
}
function htmlOr(s) { return s; }

/* ---- detail ---- */
function tbHcxTabNames(html, want) {
  var out = [], re = /<ul[^>]*class\s*=\s*["'][^"']*(?:nav-tabs|nav-tab|dpplay|play-source|from-list|tab-title|play-tab)[^"']*["'][^>]*>([\s\S]*?)<\/ul>/gi, m;
  while ((m = re.exec(html || ""))) {
    var block = m[1], names = [], ra = /<a\b[^>]*>([\s\S]*?)<\/a>/gi, ma;
    while ((ma = ra.exec(block))) {
      var t = tbCleanText(ma[1]).replace(/\s+/g, " ").trim();
      if (t && t.length <= 24 && !/^(播放|排序|线路|更多|倒序|正序)$/.test(t)) names.push(t);
    }
    if (names.length && (!want || names.length === want || names.length > want)) { out = names.slice(0, want || names.length); break; }
  }
  if (!out.length) {
    var rs = /href\s*=\s*["']#playlist\d+["'][^>]*>([\s\S]*?)<\/a>/gi, ms2;
    while ((ms2 = rs.exec(html || ""))) { var t2 = tbCleanText(ms2[1]).replace(/\s+/g, " ").trim(); if (t2) out.push(t2); }
  }
  return out;
}
async function tbHcxDetail(site, detailUrl) {
  var rule = site.rule || {};
  var r = await tbRequest(detailUrl, { timeoutMs: 15000, headers: tbXpHeaders(rule) });
  var html = r.text, base = r.url || rule["主页url"] || site.baseUrl || detailUrl;
  function scopeOf(src, key) {
    if (!rule[key]) return src;
    var cut = tbXpRuleText(src, rule[key]);
    return cut && cut.trim() ? cut : src;
  }
  function metaOf(keys, autoKey) {
    var cands = [];
    for (var i = 0; i < keys.length; i++) {
      var v = rule[keys[i]];
      if (v != null && String(v).indexOf("&&") >= 0) cands.push(String(v));
    }
    if (autoKey && TB_XBPQ_AUTO[autoKey]) {
      var d = TB_XBPQ_AUTO[autoKey];
      (Array.isArray(d) ? d : [d]).forEach(function (x) { cands.push(x); });
    }
    return tbXpText(html, cands);
  }
  var lineScope = scopeOf(html, "线路二次截取");
  var lineBlocks = tbXpArrayFrom(lineScope, rule, ["线路数组"], "线路数组", "");
  var playScope = scopeOf(html, "播放二次截取");
  var playBlocks = tbXpArrayFrom(playScope, rule, ["播放数组"], "播放数组", "");
  if (!lineBlocks.length && playBlocks.length) lineBlocks = playBlocks.map(function () { return ""; });
  if (lineBlocks.length > 1 && playBlocks.length === 1) {
    var split = lineBlocks.map(function (lb) { var b = tbXpArrayFrom(lb, rule, ["播放数组"], "播放数组", ""); return b.length ? b : null; });
    if (split.every(function (x) { return x && x.length; })) playBlocks = split.map(function (x) { return x[0]; });
  }
  if (!playBlocks.length) playBlocks = tbXpArrayFrom(html, rule, ["播放数组"], "播放数组", "");
  if (!lineBlocks.length) lineBlocks = playBlocks.map(function () { return ""; });
  var lineNameC = tbXpRuleList(rule, ["线路标题"], "线路标题", "");
  var fragC = tbXpRuleList(rule, ["播放列表"], "播放列表", "");
  var epTitleC = tbXpRuleList(rule, ["播放标题"], "播放标题", "");
  var epLinkC = tbXpRuleList(rule, ["播放链接"], "播放链接", "");
  var lines = [], count = Math.min(Math.max(lineBlocks.length, playBlocks.length), 50);
  var tabNames = tbHcxTabNames(html, count);
  for (var i = 0; i < count; i++) {
    var lb = lineBlocks[i] || "", pb = playBlocks[i] || "";
    var lname = "";
    for (var ln = 0; ln < lineNameC.length; ln++) {
      try { lname = tbCleanText(tbXpRuleText(lb, lineNameC[ln])); } catch (_) { lname = ""; }
      if (lname) break;
    }
    lname = lname.replace(/\s+/g, " ").trim();
    if ((!lname || /^线路\d+$/.test(lname)) && tabNames[i]) lname = tabNames[i];
    lname = lname || ("线路" + (i + 1));
    var frags = [];
    for (var fl = 0; fl < fragC.length; fl++) {
      try { var fa = tbXpExtractArray(pb, fragC[fl]); if (fa.length) { frags = fa; break; } } catch (_) {}
    }
    if (!frags.length) {
      // last resort: every anchor inside this playlist block
      var re = /<a\b[\s\S]*?<\/a>/gi, m;
      while ((m = re.exec(pb))) frags.push(m[0]);
    }
    var eps = [];
    for (var fi = 0; fi < frags.length; fi++) {
      var frag = frags[fi];
      var t = "";
      for (var ti = 0; ti < epTitleC.length; ti++) {
        try { t = tbCleanText(tbXpRuleText(frag, epTitleC[ti])); } catch (_) { t = ""; }
        if (t) break;
      }
      if (!t) t = tbCleanText(frag).slice(0, 24);
      var href = "";
      for (var li = 0; li < epLinkC.length; li++) {
        var hh = "";
        try { hh = tbXpRuleText(frag, epLinkC[li]); } catch (_) { hh = ""; }
        hh = tbDecodeEntities(hh).trim();
        if (hh && hh.indexOf("<") < 0 && !/^javascript:/i.test(hh)) { href = hh; break; }
      }
      if (!href) { var hm = frag.match(/href\s*=\s*["']([^"']+)["']/i); if (hm) href = tbDecodeEntities(hm[1]).trim(); }
      if (!href) { var dm = frag.match(/data-(?:url|href|src)\s*=\s*["']([^"']+)["']/i); if (dm) href = tbDecodeEntities(dm[1]).trim(); }
      if (!href) continue;
      if (rule["播放链接前缀"]) href = tbXpRuleText(html, rule["播放链接前缀"]) + href;
      if (rule["播放链接后缀"]) href = href + tbXpRuleText(html, rule["播放链接后缀"]);
      href = tbJoinUrl(base, href);
      if (!/^https?:\/\//i.test(href)) continue;
      if (!t) t = "第" + (eps.length + 1) + "集";
      eps.push({ name: t, url: href });
    }
    if ((rule["倒序"] === "1" || rule["倒序"] === 1 || rule["倒序播放"] === "1" || String(rule.switches || "").indexOf("d0") < 0 && /\bd\b/.test(String(rule.switches || ""))) && eps.length) eps.reverse();
    if (eps.length) lines.push({ name: lname, episodes: eps });
  }
  if (!lines.length) {
    // Fallback: some XBPQ rules (e.g. download-site style spiders) define only 播放标题/播放链接 without any 线路数组/播放数组 container.
    // Collect every anchor in the detail page as a single default line.
    var looseEps = [], looseOther = [], reA = /<a\b[\s\S]*?<\/a>/gi, ma;
    while ((ma = reA.exec(lineScope)) && looseEps.length + looseOther.length < 240) {
      var fragA = ma[0], tA = "";
      for (var ta = 0; ta < epTitleC.length; ta++) { try { tA = tbCleanText(tbXpRuleText(fragA, epTitleC[ta])); } catch (_) { tA = ""; } if (tA) break; }
      var hA = "";
      for (var la = 0; la < epLinkC.length; la++) { var hhA = ""; try { hhA = tbDecodeEntities(tbXpRuleText(fragA, epLinkC[la])).trim(); } catch (_) { hhA = ""; } if (hhA && hhA.indexOf("<") < 0 && !/^javascript:/i.test(hhA)) { hA = hhA; break; } }
      if (!hA) { var hmA = fragA.match(/href\s*=\s*["']([^"']+)["']/i); if (hmA) hA = tbDecodeEntities(hmA[1]).trim(); }
      if (!hA || /^javascript:/i.test(hA) || hA === "#" || hA === "/") continue;
      hA = tbJoinUrl(base, hA);
      if (!/^https?:\/\//i.test(hA)) continue;
      if (!tA) tA = tbCleanText(fragA).slice(0, 24) || ("第" + (looseEps.length + looseOther.length + 1) + "集");
      var bucket = /play|player|down|vodplay|pathid|bf=|\?url=|m3u8|\.mp4/i.test(hA) ? looseEps : looseOther;
      if (bucket.some(function (x) { return x.url === hA; })) continue;
      bucket.push({ name: tA, url: hA });
    }
    if (looseEps.length) {
      var usedNames = {};
      looseEps.forEach(function (ep) { if (usedNames[ep.name]) { ep.name = ep.name + " " + (++usedNames[ep.name]); } else usedNames[ep.name] = 1; });
      lines.push({ name: "默认线路", episodes: looseEps });
    }
  }
  if (!lines.length) throw Error("未解析到播放线路（该站点可能需要 JS 爬虫或页面结构已变化）");
  var h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || "";
  var ogTitle = (html.match(/property\s*=\s*["']og:title["'][^>]*content\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
  var titleMeta = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
  var title = tbCleanText(h1) || tbCleanText(ogTitle) || tbCleanText(titleMeta).split(/[-_|]/)[0].trim() || "影视详情";
  var meta = {
    title: title, desc: metaOf(["简介", "剧情", "剧情介绍", "介绍"], "简介"), director: metaOf(["导演"], "导演"),
    actors: metaOf(["主演", "演员"], "主演"), typeName: metaOf(["影片类型", "类型"], "影片类型"),
    remark: metaOf(["影片状态", "状态", "集数"], "影片状态"), area: metaOf(["影片地区", "地区"], "影片地区"),
    year: metaOf(["年份", "影片年代", "年代"], "影片年代"), lang: metaOf(["语言"], ""), score: metaOf(["评分"], "")
  };
  // 修复：MacCMS / XBPQ 详情页把多个字段写在同一段 <p> 里，旧的自动规则会把整段文本重复填进每个字段。
  (function refineMeta() {
    var plain = tbCleanText(html);
    function pick(re) { var m = plain.match(re); return m ? tbCleanText(m[1]).trim() : ""; }
    function clean(v) { return String(v || "").replace(/^[\s:：\/｜|·-]+|[\s:：\/｜|·-]+$/g, "").replace(/\s+/g, " ").trim(); }
    var LABELS = "(?:影片类型|类型|影片地区|地区|年份|影片年代|年代|语言|导演|主演|演员|豆瓣评分|评分|更新时间|更新|影片状态|状态|集数|简介|剧情|详情)";
    function between(label, stops) {
      var re = new RegExp("(?:^|[\\s｜|/])(?:" + label + ")[：:]\\s*([\\s\\S]*?)(?=\\s*(?:" + stops + ")[：:]|$)");
      var m = plain.match(re); return clean(m ? m[1] : "");
    }
    var stopsRest = "影片类型|类型|影片地区|地区|年份|影片年代|年代|语言|导演|主演|演员|豆瓣评分|评分|更新时间|更新|影片状态|状态|集数|简介|剧情|详情";
    var t = between("影片类型|类型", stopsRest);
    if (t) t = t.split(/\s*[/｜|]\s*/)[0].replace(/,/g, "，");
    if (t) meta.typeName = clean(t);
    var a = between("影片地区|地区", stopsRest); if (a) meta.area = a.split(/\s*[/｜|]\s*/)[0];
    var y = between("年份|影片年代|年代", stopsRest); if (y) { var ym = y.match(/\d{4}/); if (ym) meta.year = ym[0]; }
    var l = between("语言", stopsRest); if (l) meta.lang = l.split(/\s*[/｜|]\s*/)[0];
    var dr = between("导演", "主演|演员|豆瓣评分|评分|更新时间|更新|简介|剧情|详情"); if (dr) meta.director = dr;
    var ac = between("主演|演员", "豆瓣评分|评分|更新时间|更新|简介|剧情|详情"); if (ac) meta.actors = ac;
    var sc = between("豆瓣评分|评分", "更新时间|更新|简介|剧情|详情"); if (sc) { var sm = sc.match(/[\d.]+/); if (sm) meta.score = sm[0]; }
    var rm = html.match(/<p[^>]*class=["'][^"']*data[^"']*["'][^>]*>\s*<span[^>]*>([^<]{1,24})<\/span>/i);
    if (rm) meta.remark = clean(tbCleanText(rm[1]));
    // 简介优先取完整剧情 span，其次取简略 span
    var dc = html.match(/<span[^>]*class=["'][^"']*detail-content[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    if (!dc) dc = html.match(/<span[^>]*class=["'][^"']*detail-sketch[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    var desc = dc ? clean(tbCleanText(dc[1])) : "";
    if (!desc) desc = between("简介|剧情", stopsRest);
    desc = desc.replace(/\s*(?:详情|夸克网盘|立即播放)[\s\S]*$/, "").trim();
    if (desc) meta.desc = desc;
    ["typeName","area","year","lang","director","actors","score","remark","desc"].forEach(function (k) {
      var v = clean(meta[k]);
      if (v.length > 300) v = v.slice(0, 300).trim();
      meta[k] = v;
    });
    if (!meta.desc) meta.desc = "";
  })();
  var ogImg = (html.match(/property\s*=\s*["']og:image["'][^>]*content\s*=\s*["']([^"']+)["']/i) || html.match(/content\s*=\s*["']([^"']+)["'][^>]*property\s*=\s*["']og:image["']/i) || [])[1] || "";
  var img = ogImg;
  if (!img) {
    for (var ii = 0; ii < imgCatch(rule).length; ii++) {
      try { var vv = tbXpRuleText(html, imgCatch(rule)[ii]).trim(); if (vv && vv.indexOf("<") < 0) { img = vv; break; } } catch (_) {}
    }
  }
  return { lines: lines, meta: meta, cover: tbJoinUrl(base, tbDecodeEntities(img)), baseUrl: base };
}
function imgCatch(rule) { return tbXpRuleList(rule, ["图片"], "图片", ""); }

/* ================= CMS JSON/XML engine ================= */
function tbAddParams(api, params) {
  try {
    var u = new URL(api);
    Object.keys(params).forEach(function (k) { var v = params[k]; if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v)); });
    return u.href;
  } catch (_) {
    var q = Object.keys(params).filter(function (k) { return params[k] !== undefined && params[k] !== null && params[k] !== ""; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]); }).join("&");
    return api + (api.indexOf("?") >= 0 ? "&" : "?") + q;
  }
}
function tbParseCmsXml(text) {
  var out = { list: [], class: [], page: 1, pagecount: 1 };
  var cm = text.match(/<class>([\s\S]*?)<\/class>/i);
  if (cm) {
    var re = /<ty\s+id=["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/ty>/gi, m;
    while ((m = re.exec(cm[1]))) out.class.push({ type_id: m[1], type_name: tbCleanText(m[2]), type_pid: 0 });
  }
  var pg = text.match(/<page>(\d+)<\/page>/i); if (pg) out.page = Number(pg[1]) || 1;
  var pc = text.match(/<pagecount>(\d+)<\/pagecount>/i); if (pc) out.pagecount = Number(pc[1]) || 1;
  var vr = /<video>([\s\S]*?)<\/video>/gi, vm;
  function tag(block, name) { var mm = block.match(new RegExp("<" + name + ">([\\s\\S]*?)<\\/" + name + ">", "i")); return mm ? tbDecodeEntities(String(mm[1]).replace(/<!\[CDATA\[|\]\]>/g, "").trim()) : ""; }
  while ((vm = vr.exec(text))) {
    var b = vm[1], id = tag(b, "id"), name = tag(b, "name");
    if (!id || !name) continue;
    var dd = "", dls = [];
    var dl = b.match(/<dl>([\s\S]*?)<\/dl>/i);
    if (dl) {
      var dm = dl[1].match(/<dd[^>]*flag=["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/dd>/i);
      if (dm) { dls.push(dm[1]); dd = dm[2]; }
    }
    out.list.push({ vod_id: id, vod_name: name, vod_pic: tag(b, "pic"), vod_remarks: tag(b, "note"), type_name: tag(b, "type"), vod_year: tag(b, "year"), vod_area: tag(b, "area"), vod_lang: tag(b, "lang"), vod_director: tag(b, "director"), vod_actor: tag(b, "actor"), vod_des: tag(b, "des"), vod_play_from: dls.join("$$$"), vod_play_url: dd });
  }
  return out;
}
function tbParseCmsBody(text) {
  var t = String(text == null ? "" : text).replace(/^\uFEFF/, "").trim();
  if (!t) throw Error("接口返回为空");
  if (t[0] === "<") return tbParseCmsXml(t);
  var j = tbParseLooseJson(t);
  if (Array.isArray(j)) j = { list: j };
  if (j.data && typeof j.data === "object" && !j.list) j = Object.assign({}, j.data, { code: j.code });
  if (j.data && Array.isArray(j.data.list) && !j.list) j.list = j.data.list;
  if (!j.list && Array.isArray(j.urls)) j.list = j.urls;
  j.list = Array.isArray(j.list) ? j.list : [];
  return j;
}
function tbCmsItem(it, source) {
  var rawId = String(it.vod_id != null ? it.vod_id : (it.id != null ? it.id : it.vid || ""));
  var title = String(it.vod_name || it.name || it.title || "").trim();
  var pic = it.vod_pic || it.pic || it.cover || it.vod_pic_thumb || "";
  var remark = it.vod_remarks || it.note || it.remarks || "";
  var year = it.vod_year || it.year || "";
  var tname = it.type_name || it.typeName || "";
  return {
    id: source + ":" + rawId, sourceId: rawId, title: title, cover: String(pic || "").trim(), remark: String(remark || ""), year: String(year || ""),
    typeName: String(tname || ""), subtitle: [tname, year].filter(Boolean).join(" · "),
    action: it.action != null ? String(it.action) : "",
    tag: String(it.tag != null && it.tag !== "" ? it.tag : (it.vod_tag != null && it.vod_tag !== "" ? it.vod_tag : ((it.cate != null && it.cate !== "" && it.cate !== false) ? "folder" : ""))),
    cate: it.cate != null ? it.cate : undefined,
    channelName: "" /* filled by caller */
  };
}
function tbCmsPlayLines(v, allowNonHttp) {
  var froms = String(v.vod_play_from || v.play_from || "").split("$$$");
  var urls = String(v.vod_play_url || v.play_url || "").split("$$$");
  var lines = [];
  for (var i = 0; i < urls.length; i++) {
    var seg = urls[i]; if (!seg.trim()) continue;
    var eps = [];
    seg.split("#").forEach(function (part) {
      part = part.trim(); if (!part) return;
      var k = part.indexOf("$"), name, url;
      if (k >= 0) { name = part.slice(0, k).trim(); url = part.slice(k + 1).trim(); } else { name = ""; url = part; }
      if (!allowNonHttp && !/^https?:\/\//i.test(url)) return;
      if (!name) name = "第" + (eps.length + 1) + "集";
      eps.push({ name: name, url: url });
    });
    if (eps.length) lines.push({ name: String(froms[i] || "").trim() || ("线路" + (i + 1)), episodes: eps });
  }
  return lines;
}
function tbPickPrimaryLine(lines) {
  var best = 0, bestScore = -1;
  lines.forEach(function (l, i) {
    var media = l.episodes.filter(function (e) { return /\.(m3u8|mp4|flv|mkv)(\?|#|$)/i.test(e.url); }).length;
    var score = media * 1000 + l.episodes.length;
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
}
function tbCmsDetailMeta(v, source, site, lines, primaryIdx, imageBase) {
  var title = String(v.vod_name || v.name || v.title || "").trim();
  var cover = String(v.vod_pic || v.pic || v.cover || "").trim();
  var desc = tbStripTags(v.vod_content || v.vod_blurb || v.vod_des || v.des || v.intro || v.description || "");
  var year = String(v.vod_year || v.year || "").trim();
  var area = String(v.vod_area || v.area || "").trim();
  var tname = String(v.type_name || v.typeName || "").trim();
  var score = String(v.vod_score || v.score || "").trim();
  var total = Number(v.vod_total || 0) || (lines[primaryIdx] ? lines[primaryIdx].episodes.length : 0);
  var channelName = "TVBOX · " + (site.linkName || "影视仓") + " · " + site.name;
  var tags = [tname, area, year, v.vod_lang || ""].filter(Boolean);
  return {
    id: source + ":" + String(v.vod_id != null ? v.vod_id : source),
    sourceId: String(v.vod_id != null ? v.vod_id : ""),
    title: title, name: title, cover: cover,
    desc: desc, intro: desc,
    actors: String(v.vod_actor || v.actor || "").replace(/\s*\/\s*/g, " / ").trim(),
    director: String(v.vod_director || v.director || "").trim(),
    year: year, onlineDate: year, area: area, region: area, lang: String(v.vod_lang || "").trim(),
    typeName: tname, categoryName: tname,
    remark: String(v.vod_remarks || "").trim(), releaseStatus: String(v.vod_remarks || "").trim(),
    score: score, totalEpisode: total,
    tags: tags, channelName: channelName, badge: "TVBOX",
    pageUrl: String(v.vod_play_url ? "" : ""), detailUrl: ""
  };
}

/* HCX "跳转播放链接" expressions, e.g. urlDecode(Base64(var player_*url":"&&")) */
var TB_B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function tbBase64Decode(s) {
  s = String(s).replace(/[^A-Za-z0-9+/=]/g, "");
  var out = "", i = 0;
  while (i < s.length) {
    var a = TB_B64_CHARS.indexOf(s[i++]), b = TB_B64_CHARS.indexOf(s[i++]), c = TB_B64_CHARS.indexOf(s[i++]), d = TB_B64_CHARS.indexOf(s[i++]);
    if (a < 0 || b < 0) break;
    out += String.fromCharCode((a << 2) | (b >> 4));
    if (c >= 0) out += String.fromCharCode(((b & 15) << 4) | (c >> 2));
    if (d >= 0) out += String.fromCharCode(((c & 3) << 6) | d);
  }
  return out;
}
function tbApplyTransform(val, fn) {
  var f = fn.toLowerCase();
  try {
    if (f === "urldecode" || f === "decodeuri" || f === "decodeuricomponent") return decodeURIComponent(String(val).replace(/\+/g, " "));
    if (f === "base64" || f === "atob") {
      var s = String(val).trim().replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      var bin = typeof atob === "function" ? atob(s) : tbBase64Decode(s);
      try { return decodeURIComponent(bin.split("").map(function (c) { return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2); }).join("")); }
      catch (_) { return bin; }
    }
    if (f === "urlencode") return encodeURIComponent(String(val));
    if (f === "unescape") return decodeURIComponent(escape(String(val)));
  } catch (_) { return val; }
  return val;
}
function tbParseTransformExpr(expr) {
  var s = String(expr || "").trim(), chain = [];
  while (true) {
    var m = s.match(/^([A-Za-z_][\w.]*)\s*\(([\s\S]*)\)$/);
    if (!m) break;
    var name = m[1].split(".").pop();
    if (!/^(urlDecode|decodeURI|decodeURIComponent|Base64|atob|urlEncode|unescape)$/i.test(name)) break;
    chain.push(name); s = m[2].trim();
  }
  return { chain: chain, inner: s };
}
function tbApplyHcxTransform(val, expr) {
  var p = tbParseTransformExpr(expr);
  var v = val;
  for (var i = p.chain.length - 1; i >= 0; i--) v = tbApplyTransform(v, p.chain[i]);
  return v;
}
function tbHcxJumpUrl(html, expr, pageUrl) {
  var p = tbParseTransformExpr(expr);
  var inner = p.inner;
  var anchor = "", rule = inner;
  var star = inner.indexOf("*");
  if (star >= 0) { anchor = inner.slice(0, star); rule = inner.slice(star + 1); }
  var scope = html;
  if (anchor) { var ai = html.indexOf(anchor); if (ai >= 0) scope = html.slice(ai + anchor.length); }
  var extracted = tbRuleText(scope, rule).trim();
  if (!extracted) {
    var dm = rule.match(/^([\w-]+)["']?\s*[:=]\s*["']?&&["']?$/);
    if (dm) {
      var re = new RegExp('"' + dm[1] + '"\\s*:\\s*"([^"]+)"');
      var mm = html.match(re); if (mm) extracted = mm[1];
    }
  }
  if (!extracted) throw Error("未提取到跳转播放地址");
  var out = tbApplyHcxTransform(extracted, expr);
  if (!/^https?:\/\//i.test(out)) out = tbJoinUrl(pageUrl, out);
  return out;
}
async function tbHcxResolveVariant(site, variant) {
  var expr = site.rule && site.rule["跳转播放链接"];
  if (!expr) return variant;
  var r = await tbRequest(variant.url, { timeoutMs: 15000, headers: tbHcxHeaders(site.rule, "请求头") });
  var finalUrl = tbHcxJumpUrl(r.text, expr, r.url || variant.url);
  return Object.assign({}, variant, { url: finalUrl, playPage: variant.url });
}

/* ================= unified source ops ================= */
function tbWithTimeout(promise, ms, fallback) {
  var done = false;
  return new Promise(function (resolve) {
    var timer = setTimeout(function () { if (!done) { done = true; resolve(fallback); } }, ms);
    Promise.resolve(promise).then(function (v) { if (!done) { done = true; clearTimeout(timer); resolve(v); } }, function () { if (!done) { done = true; clearTimeout(timer); resolve(fallback); } });
  });
}
function tbEncodeAggCategory(members) {
  return "g" + members.map(function (m) { return m.idx + "_" + encodeURIComponent(String(m.cat == null ? "" : m.cat)).replace(/,/g, "%2C"); }).join(",");
}
function tbDecodeAggCategory(id) {
  if (!id || String(id)[0] !== "g") return null;
  var out = [];
  String(id).slice(1).split(",").forEach(function (part) {
    var k = part.indexOf("_"); if (k <= 0) return;
    try { out.push({ idx: Number(part.slice(0, k)), cat: decodeURIComponent(part.slice(k + 1)) }); } catch (_) { out.push({ idx: Number(part.slice(0, k)), cat: part.slice(k + 1) }); }
  });
  return out.length ? out : null;
}
async function tbSiteContext(linkId, idx) {
  var site = await TvBox.resolveSite(linkId, idx);
  site.linkName = TvBox.linkDisplayName(linkId);
  site.linkId = linkId; site.idx = idx; site.source = TvBox.sourceId(linkId, idx);
  return site;
}
function tbSourceContext(source) {
  var p = TvBox.parseSourceId(source);
  if (!p) return Promise.reject(Error("无效的 TVBOX 视频源"));
  if (p.link) return Promise.reject(Error("聚合影视仓需要指定子源"));
  return tbSiteContext(p.linkId, p.idx);
}
async function tbLinkContext(source) {
  var linkId = TvBox.linkIdOfModule(source);
  var cfg = await TvBox.loadConfig(linkId);
  var d = TvBoxStore.load(), sites = [];
  cfg.sites.forEach(function (s, i) {
    var ov = d.siteOverrides && d.siteOverrides[linkId + ":" + i];
    var raw = ov && ov.site ? Object.assign({}, s, ov.site) : s;
    var q = tbClassifySite(raw, i, cfg.baseUrl);
    if (ov && ov.ruleText) {
      var rr = tbParseRuleAny(ov.ruleText);
      if (rr && typeof rr === "object") {
        if (rr["分类url"] || rr["分类"] || rr["数组"] || rr["站名"] || rr["二次截取"] || rr["首页"] || rr["起始页"]) q.kind = "hcx";
        else if ((rr.url || rr.api) && (q.kind === "unsupported" || q.kind === "js" || q.kind === "rule")) q.kind = "cms";
      }
    }
    sites.push(q);
  });
  return { linkId: linkId, linkName: TvBox.linkDisplayName(linkId), sites: sites };
}
async function tbJarCall(site, action, args) {
  var isJs = site.kind === "js";
  if (!isJs && !site.jarUrl && !site.rootSpider) throw Error("该站点缺少爬虫插件 jar 地址");
  var useExt = site.extRaw == null ? "" : site.extRaw;
  var cachedText = String(site.extText == null ? "" : site.extText).trim();
  if (cachedText && (/xbpq/i.test(site.api || "") || cachedText.charAt(0) === "{" || cachedText.charAt(0) === "[")) useExt = cachedText;
  var r = await __tvboxNativeCall("tvbox.call", {
    jarUrl: site.jarUrl || site.rootSpider || "",
    spider: site.rootSpider || "",
    kind: site.kind || "jar",
    type: Number(site.type != null ? site.type : 3),
    api: site.api, ext: useExt, header: site.header || undefined,
    siteKey: String(site.key || site.api), siteName: site.name || "",
    action: action, args: args || [], timeoutMs: Math.max(35000, Math.min(90000, (Number(site.timeout) > 0 ? Number(site.timeout) * 1000 + 12000 : 35000)))
  });
  return r || {};
}
async function tbJsCall(site, action, args) {
  if (!site.jsFile) throw Error("该站点缺少 JS 爬虫文件");
  var r = await __tvboxNativeCall("tvbox.jsCall", {
    jsFile: site.jsFile || "", coreFile: site.coreFile || "", extFile: site.extFile || "",
    extText: site.extText == null ? "" : site.extText, extUrl: site.extUrl || "",
    siteKey: (site.linkId || "") + ":" + (site.idx == null ? "" : site.idx) + ":" + (site.key || site.api || "js"),
    action: action, args: args || []
  });
  return r || {};
}
async function tbSpiderCall(site, action, args) {
  if (site.kind === "js") {
    try { return await tbJarCall(site, action, args); } catch (_) {}
    return tbJsCall(site, action, args);
  }
  return tbJarCall(site, action, args);
}
function tbSiteTimeoutMs(site, minMs, maxMs) {
  var st = Number(site && site.timeout);
  if (!(st > 0)) st = 18;
  var ms = st * 1000 + 8000;
  if (!(ms > 0)) ms = minMs;
  return Math.max(minMs, Math.min(maxMs, ms));
}
function tbCleanSearchTitle(raw) {
  var s = String(raw || "").trim();
  if (!s) return "";
  if (/[:：]/.test(s)) {
    var seg = s.split(/[:：]/)[0].trim();
    if (seg.length >= 1 && (s.length - seg.length > 8 || /已和谐|和谐|关注|仅供测试|补片/.test(s))) s = seg;
  }
  s = s.replace(/[\[（【][^\]）】]*(仅供测试|24\s*小时|删除|测试|关注|群[:：]?|微信|QQ|补片)[^\]）】]*[\]）】]/g, " ")
       .replace(/(已和谐|和谐中|已下架|关注|私信补片|仅供测试|请\s*24\s*小时内删除|24\s*小时内删除|24\s*小时删除|备用号|公众号|永久免费|加群)/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  if (s.length > 28) s = s.slice(0, 28).trim();
  return s;
}
function tbNormTitle(s) {
  return String(s || "").toLowerCase().replace(/[^\w\u4e00-\u9fa5]/g, "");
}
function tbCleanDisplayTitle(raw, hint) {
  var h = String(hint || "").trim();
  if (h && h.length <= 26 && !/已和谐|仅供测试|关注|私信补片/.test(h)) return h;
  return tbCleanSearchTitle(raw) || String(raw || h || "").trim();
}
async function tbSiteHome(site, force) {
  TvBox.homeCache = TvBox.homeCache || {};
  var ck = (site.linkId || "") + ":" + (site.idx != null ? site.idx : site.source);
  var c = TvBox.homeCache[ck];
  var prevData = (c && c.data && typeof c.data === "object" && Object.keys(c.data).length) ? c.data : null;
  if (!force && c) {
    if (c.promise) return c.promise;
    if (Date.now() - c.time < 5 * 60 * 1000) return c.data;
  }
  var p = (async function () {
    var jh = await tbWithTimeout(tbSpiderCall(site, "home", [true]), tbSiteTimeoutMs(site, 28000, 45000), null);
    var home = (jh && jh.home) || jh || {};
    if ((!home || !Array.isArray(home.list) || !home.list.length)) {
      var hvList = (jh && jh.homeVideo && Array.isArray(jh.homeVideo.list)) ? jh.homeVideo.list : ((jh && Array.isArray(jh.list)) ? jh.list : null);
      if (hvList && hvList.length) home = Object.assign({}, home || {}, { list: hvList });
    }
    if (!home || typeof home !== "object") home = {};
    var hasContent = (Array.isArray(home.list) && home.list.length) || (Array.isArray(home.class) && home.class.length);
    if (hasContent) TvBox.homeCache[ck] = { time: Date.now(), data: home };
    else { delete TvBox.homeCache[ck]; if (prevData) return prevData; }
    return home;
  })();
  TvBox.homeCache[ck] = { time: Date.now(), promise: p, data: prevData || undefined };
  try { return await p; } catch (e) { delete TvBox.homeCache[ck]; if (prevData) return prevData; throw e; }
}

function tbHomeClassList(home) {
  var classes = (home && Array.isArray(home.class)) ? home.class : [];
  var ids = new Set(classes.map(function (c) { return String(c && c.type_id); }));
  return classes.filter(function (c) { return c && c.type_id != null && c.type_name; }).map(function (c) {
    var pid = Number(c.type_pid || 0);
    var o = { id: String(c.type_id), name: String(c.type_name).trim() };
    if (pid && ids.has(String(pid)) && String(pid) !== String(c.type_id)) o.parentId = String(pid);
    return o;
  });
}
async function tbSiteCategories(site) {
  if (site.kind === "jar" || site.kind === "js") {
    TvBox.catCache = TvBox.catCache || {};
    var ccKey = (site.linkId || "") + ":" + (site.idx != null ? site.idx : site.source);
    var home = await tbWithTimeout(tbSiteHome(site, false), tbSiteTimeoutMs(site, 10000, 14000), null);
    var cats = home ? tbHomeClassList(home) : [];
    if (!cats.length && home && home.filters && typeof home.filters === "object") {
      Object.keys(home.filters).forEach(function (k) {
        var ks = String(k);
        if (ks && ks !== "-1" && ks !== "0" && !/config|setting/i.test(ks)) cats.push({ id: ks, name: "频道" + ks });
      });
    }
    if (cats.length) { TvBox.catCache[ccKey] = { time: Date.now(), cats: cats }; return cats; }
    var cc = TvBox.catCache[ccKey];
    return (cc && cc.cats) ? cc.cats : [];
  }
  if (site.kind === "hcx") {
    var cats = tbHcxCategories(site.rule);
    if (!cats.length) return [];
    return cats.map(function (c) { return { id: String(c.id), name: c.name, filters: (c.filters || []).map(function (g) { return Object.assign({}, g); }) }; });
  }
  var j = await tbWithTimeout(tbFetchCms(site, { ac: "list", pg: 1 }), 10000, { class: [] });
  var classes = Array.isArray(j.class) ? j.class : [];
  var ids = new Set(classes.map(function (c) { return String(c.type_id); }));
  return classes.filter(function (c) { return c && c.type_id != null && c.type_name; }).map(function (c) {
    var pid = Number(c.type_pid || c.type_pid === 0 ? c.type_pid : 0);
    var o = { id: String(c.type_id), name: String(c.type_name).trim() };
    if (pid && ids.has(String(pid)) && String(pid) !== String(c.type_id)) o.parentId = String(pid);
    return o;
  });
}

function tbBuildAggGroups(results, fallbackPick) {
  var groups = [], byName = {};
  results.forEach(function (r) {
    if (!r) return;
    (r.cats || []).forEach(function (c) {
      var name = String(c.name || "").trim(); if (!name) return;
      var key = name.toLowerCase(), g = byName[key];
      if (!g) { g = byName[key] = { name: name, members: [], filters: c.filters || [] }; groups.push(g); }
      if (g.members.length < 6 && !g.members.some(function (m) { return m.idx === r.idx; })) g.members.push({ idx: r.idx, cat: String(c.id) });
    });
  });
  var out = [];
  out.push({ id: "", name: "推荐" });
  groups.forEach(function (g) { out.push({ id: tbEncodeAggCategory(g.members), name: g.name, filters: g.filters }); });
  if (!out.length) out.push({ id: tbEncodeAggCategory(fallbackPick.slice(0, 8).map(function (s) { return { idx: s.idx, cat: "" }; })), name: "全部影视" });
  return out;
}
async function tbLinkCategories(source) {
  var ctx = await tbLinkContext(source);
  var pick = ctx.sites.filter(function (s) { return s.kind !== "unsupported"; });
  if (!pick.length) pick = ctx.sites.slice();
  if (!pick.length) throw Error("该影视仓中没有可解析的子源");
  var cached = TvBox.aggCats[source];
  if (cached && cached.cats && cached.cats.length && Date.now() - cached.time < 3 * 60 * 1000) return cached.cats;
  var resultsMap = {}, doneCount = 0, notifiedFull = false;
  var fallbackPick = pick.slice(0, 12);
  var work = pick.map(function (s) {
    return (async function () {
      try {
        var site = await tbSiteContext(ctx.linkId, s.idx);
        var cats = await tbWithTimeout(tbSiteCategories(site), 8000, []);
        resultsMap[s.idx] = { idx: s.idx, cats: cats || [] };
      } catch (_) { resultsMap[s.idx] = { idx: s.idx, cats: [] }; }
      doneCount++;
      if (doneCount === pick.length && !notifiedFull) {
        notifiedFull = true;
        var all = pick.map(function (x) { return resultsMap[x.idx] || { idx: x.idx, cats: [] }; });
        var fullCats = tbBuildAggGroups(all, fallbackPick);
        TvBox.aggCats[source] = { time: Date.now(), cats: fullCats };
        Events.fire("tvboxCatsUpdated", { source: source, cats: fullCats });
      }
    })();
  });
  var fastResults = await new Promise(function (resolve) {
    var settled = false;
    function fin() {
      if (settled) return; settled = true;
      var got = pick.filter(function (s) { return resultsMap[s.idx]; }).map(function (s) { return resultsMap[s.idx]; });
      resolve(got);
    }
    setTimeout(fin, 2400);
    Promise.all(work).then(fin, fin);
  });
  var cats = tbBuildAggGroups(fastResults, fallbackPick);
  TvBox.aggCats[source] = { time: Date.now(), cats: cats };
  return cats;
}
async function tbCategories(params) {
  var source = params.source;
  if (TvBox.isLinkSource(source)) return tbLinkCategories(source);
  return tbSiteCategories(await tbSourceContext(source));
}
async function tbFetchCms(site, q) {
  var url = tbAddParams(site.apiUrl, q);
  var r = await tbRequest(url, { timeoutMs: 15000 });
  return tbParseCmsBody(r.text);
}
async function tbCatalogSite(site, source, category, page, filters) {
  var chan = "TVBOX · " + (site.linkName || "影视仓") + " · " + site.name;
  if (site.kind === "hcx") return tbHcxCatalog(site, source, category, page, filters);
  if (site.kind === "jar" || site.kind === "js") {
    var catStr = category == null ? "" : String(category);
    var catTmo = tbSiteTimeoutMs(site, 22000, 32000);
    var hasFilter = filters && Object.keys(filters).some(function (k) { return filters[k] != null && String(filters[k]) !== ""; });
    function mapList(list) {
      return (list || []).map(function (it) { var d = tbCmsItem(it, source); d.channelName = chan; return d; }).filter(function (d) { return d && (d.title || d.action); });
    }
    function fetchCat(tid, timeoutMs) {
      return Promise.resolve().then(function () {
        return tbSpiderCall(site, "category", [tid, String(page), true, filters || {}]);
      }).then(function (jr) {
        jr = jr || {};
        var items = mapList(jr.list);
        var jpc = Number(jr.pagecount || 0);
        return { items: items, hasMore: items.length > 0 && (jpc > 0 ? page < jpc : true), _pagecount: jpc };
      }).catch(function () { return { items: [], hasMore: false }; });
    }
    function fetchHome() {
      return tbSiteHome(site, false).then(function (home) {
        home = home || {};
        var hl = Array.isArray(home.list) ? home.list : [];
        var items = mapList(hl);
        return { items: items, hasMore: false, home: home };
      }).catch(function () { return { items: [], hasMore: false, home: null }; });
    }
    function firstNonEmpty(promises, maxWaitMs) {
      return new Promise(function (resolve) {
        var remaining = promises.length, settled = false;
        var timer = setTimeout(function () { if (!settled) { settled = true; resolve(null); } }, maxWaitMs);
        function finish(v) { if (settled) return; settled = true; clearTimeout(timer); resolve(v); }
        promises.forEach(function (p) {
          Promise.resolve(p).then(function (r) {
            if (settled) return;
            if (r && r.items && r.items.length) { finish(r); return; }
            remaining--;
            if (remaining <= 0) finish(r || { items: [], hasMore: false });
          }, function () { remaining--; if (remaining <= 0 && !settled) finish({ items: [], hasMore: false }); });
        });
        if (!promises.length) finish({ items: [], hasMore: false });
      });
    }

    if (catStr === "" && page === 1 && !hasFilter) {
      /* 推荐 tab：category("") 与 home.list 同时并发，谁先返回非空列表就先用谁，避免 category("") 卡 15s 拖死 home.list */
      var catP = tbWithTimeout(fetchCat(catStr), catTmo, { items: [], hasMore: false });
      var homeP2 = tbWithTimeout(fetchHome(), tbSiteTimeoutMs(site, 30000, 45000), { items: [], hasMore: false, home: null });
      var winRes = await firstNonEmpty([catP, homeP2], tbSiteTimeoutMs(site, 32000, 45000));
      var jitems = (winRes && winRes.items) || [];
      var jhas = !!(winRes && winRes.hasMore && jitems.length);
      var homeObj = (winRes && winRes.home) || null;
      if (!jitems.length) {
        homeObj = homeObj || await tbWithTimeout(tbSiteHome(site, false), 12000, null);
        if (homeObj && Array.isArray(homeObj.list) && homeObj.list.length) {
          jitems = mapList(homeObj.list);
        }
      }
      if (!jitems.length && homeObj && Array.isArray(homeObj.class)) {
        var firstTid = "";
        for (var ci = 0; ci < homeObj.class.length; ci++) {
          var c0 = homeObj.class[ci] || {};
          var tid = String(c0.type_id == null ? "" : c0.type_id);
          var tname = String(c0.type_name || "");
          if (tid && !/^(-1|0)$/.test(tid) && !/config|setting|设置|配置/i.test(tname + " " + tid)) { firstTid = tid; break; }
        }
        if (firstTid) {
          var r2 = await tbWithTimeout(fetchCat(firstTid), 15000, { items: [], hasMore: false });
          if (r2 && r2.items && r2.items.length) { jitems = r2.items; jhas = r2.hasMore; }
        }
      }
      return { items: jitems, hasMore: jhas };
    }

    var jrRes = await tbWithTimeout(fetchCat(catStr), catTmo, { items: [], hasMore: false });
    var outItems = (jrRes && jrRes.items) || [];
    var outHas = !!(jrRes && jrRes.hasMore && outItems.length);
    if (!outItems.length && page === 1 && catStr !== "" && catStr !== "-1" && !hasFilter) {
      var home4 = await tbWithTimeout(tbSiteHome(site, false), 10000, null);
      var hl4 = home4 && Array.isArray(home4.list) ? home4.list : [];
      if (hl4.length) { outItems = mapList(hl4); outHas = false; }
    }
    if (!outItems.length && page === 1 && catStr === "-1") {
      var home3 = await tbWithTimeout(tbSiteHome(site, false), 12000, null);
      var hl3 = home3 && Array.isArray(home3.list) ? home3.list : [];
      if (hl3.length) outItems = mapList(hl3);
    }
    return { items: outItems, hasMore: outHas };
  }
  var q = { ac: "videolist", pg: page };
  if (category !== undefined && category !== null && category !== "") q.t = category;
  var j = await tbFetchCms(site, q);
  var items = j.list.map(function (it) { var d = tbCmsItem(it, source); d.channelName = chan; return d; });
  var pc = Number(j.pagecount || j.page_count || 0);
  var hasMore = pc > 0 ? page < pc : items.length > 0;
  if (j.list.length === 0) hasMore = false;
  return { items: items, hasMore: hasMore };
}


function tbAggRewriteItem(it, site, aggIdx, publicSource, linkName) {
  var raw = it.sourceId != null ? String(it.sourceId) : String(it.id || "");
  if (raw.indexOf(site.source + ":") === 0) raw = raw.slice(site.source.length + 1);
  var prefix = "s" + aggIdx + ":" + raw;
  return Object.assign({}, it, {
    id: publicSource + ":" + prefix, sourceId: prefix,
    channelName: "TVBOX · " + (linkName || "影视仓") + " · " + site.name
  });
}
function tbAggDedupeKey(it) {
  return String(it.title || "").trim().toLowerCase() + "|" + String(it.year || "") + "|" + String(it.action || "");
}
async function tbPool(list, concurrency, worker, stopFn) {
  var arr = list.slice(), pos = 0, active = 0;
  return new Promise(function (resolve) {
    var finished = false;
    function done() { if (!finished) { finished = true; resolve(); } }
    function spawnOne(it) {
      active++;
      Promise.resolve().then(function () { return worker(it); }).catch(function () {}).finally(function () {
        active--;
        pump();
      });
    }
    function pump() {
      if (finished) return;
      if ((stopFn && stopFn()) || pos >= arr.length) { if (active === 0 || (stopFn && stopFn())) done(); }
      while (active < concurrency && pos < arr.length && !(stopFn && stopFn())) {
        spawnOne(arr[pos++]);
      }
      if (active === 0 && (pos >= arr.length || (stopFn && stopFn()))) done();
    }
    pump();
  });
}
async function tbLinkCatalog(params) {
  var source = params.source, page = Math.max(1, Number(params.page) || 1), filters = params.filters || {};
  var ctx = await tbLinkContext(source);
  var members = tbDecodeAggCategory(params.category);
  if (!members) {
    var cap = ctx.sites.filter(function (s) { return s.kind !== "unsupported"; });
    if (!cap.length) cap = ctx.sites;
    if (!cap.length) throw Error("该影视仓中没有可解析的子源");
    members = cap.map(function (s) { return { idx: s.idx, cat: "" }; });
  }
  var usable = members.filter(function (m) { return ctx.sites.some(function (s) { return s.idx === m.idx; }); });
  if (!usable.length) throw Error("该分类下暂无可用的子源");

  async function fetchMember(m) {
    var site = await tbSiteContext(ctx.linkId, m.idx);
    var res = await tbCatalogSite(site, site.source, m.cat, page, filters);
    return { idx: m.idx, site: site, res: res };
  }

  /* 单个源（单源首页 / 单分类成员）直接返回完整结果，不启用流式。 */
  if (usable.length === 1 && !params.__allowStream) {
    var one = await fetchMember(usable[0]).catch(function () { return null; });
    var singleItems = one && one.res ? one.res.items.map(function (it) { return TvBox.isLinkSource(source) ? tbAggRewriteItem(it, one.site, one.idx, source, ctx.linkName) : it; }) : [];
    return { items: singleItems, hasMore: !!(one && one.res && one.res.hasMore && singleItems.length) };
  }

  /* 多子源聚合：按返回先后顺序流式合并——任一源先出非空列表就立刻返回给首页渲染，其余源后台增量推送。 */
  var streamId = (TvBox._streamSeq = (TvBox._streamSeq || 0) + 1);
  var merged = [], seen = new Set(), results = [], resolved = false, finishedAll = false;
  var pushedCount = 0;
  function harvest(r) {
    if (!r || !r.res) return;
    results.push(r);
    (r.res.items || []).forEach(function (it) {
      var rw = TvBox.isLinkSource(source) ? tbAggRewriteItem(it, r.site, r.idx, source, ctx.linkName) : it;
      var k = tbAggDedupeKey(rw);
      if (!rw.title && !rw.action) return;
      if (seen.has(k)) return;
      seen.add(k);
      merged.push(rw);
    });
  }
  function drainNew() {
    var out = merged.slice(pushedCount);
    pushedCount = merged.length;
    return out;
  }
  var allWork = tbPool(usable, 12, function (m) {
    if (finishedAll) return Promise.resolve();
    return tbWithTimeout(fetchMember(m).catch(function () { return null; }), 8000, null).then(function (r) {
      harvest(r);
      if (!resolved && merged.length > 0) { resolved = true; }
      else if (resolved && r && merged.length > pushedCount) {
        Events.fire("tvboxCatalogMore", { streamId: streamId, items: drainNew(), hasMore: true });
      }
    });
  });
  var timeoutP = new Promise(function (r) { setTimeout(r, 6500); });
  await Promise.race([
    new Promise(function (resolve) {
      var iv = setInterval(function () { if (resolved || results.length >= usable.length) { clearInterval(iv); resolve(); } }, 60);
    }),
    timeoutP
  ]);
  var firstItems = drainNew();
  if (firstItems.length) resolved = true;
  if (!results.length) {
    await new Promise(function (resolve) { setTimeout(resolve, Math.max(0, 9000 - 6500)); });
    firstItems = drainNew();
  }
  var totalMore = results.some(function (r) { return r.res && r.res.hasMore; });
  allWork.then(function () {
    if (finishedAll) return;
    finishedAll = true;
    var extra = drainNew();
    if (extra.length) Events.fire("tvboxCatalogMore", { streamId: streamId, items: extra, hasMore: true });
    var anyMore = results.some(function (r) { return r.res && r.res.hasMore; });
    Events.fire("tvboxCatalogDone", { streamId: streamId, hasMore: anyMore && merged.length > 0 });
  });
  return { items: firstItems, hasMore: firstItems.length > 0 || !finishedAll, streaming: true, streamId: streamId, partial: !finishedAll };
}
async function tbCatalog(params) {
  var source = params.source, page = Math.max(1, Number(params.page) || 1), category = params.category, filters = params.filters || {};
  if (TvBox.isLinkSource(source)) return tbLinkCatalog(params);
  var site = await tbSourceContext(source);
  return tbCatalogSite(site, source, category, page, filters);
}
async function tbSearchSite(site, source, query, page) {
  if (site.searchable === 0 || site.searchable === false || site.searchable === "0") return { items: [], hasMore: false };
  if (site.kind === "hcx") return tbHcxSearch(site, source, query, page);
  var chan = "TVBOX · " + (site.linkName || "影视仓") + " · " + site.name;
  if (site.kind === "jar" || site.kind === "js") {
    var quick = site.quickSearch !== 0 && site.quickSearch !== false && site.quickSearch !== "0";
    var sj = {};
    try { sj = await tbSpiderCall(site, "search", [query, quick, String(page)]); } catch (_) { sj = {}; }
    var sl = Array.isArray(sj.list) ? sj.list : [];
    var sitems = sl.map(function (it) { var d = tbCmsItem(it, source); d.channelName = chan; return d; });
    var spc = Number(sj.pagecount || 0);
    return { items: sitems, hasMore: sitems.length > 0 && (spc > 0 ? page < spc : sitems.length >= 10) };
  }
  var j = await tbFetchCms(site, { ac: "videolist", wd: query, pg: page });
  var items = j.list.map(function (it) { var d = tbCmsItem(it, source); d.channelName = chan; return d; });
  var pc = Number(j.pagecount || 0);
  var hasMore = items.length > 0 && (pc > 0 ? page < pc : items.length >= 10);
  return { items: items, hasMore: hasMore };
}
async function tbLinkSearch(params) {
  var source = params.source, query = String(params.query || "").trim(), page = Math.max(1, Number(params.page) || 1);
  if (!query) return { items: [], hasMore: false };
  var ctx = await tbLinkContext(source);
  var pick = ctx.sites.filter(function (s) { return s.searchable !== 0 && s.searchable !== false && s.searchable !== "0"; });
  if (!pick.length) return { items: [], hasMore: false };
  var settledMap = {}, doneCnt = 0;
  var work = pick.map(function (s) {
    return (async function () {
      try {
        var site = await tbSiteContext(ctx.linkId, s.idx);
        var res = await tbWithTimeout(tbSearchSite(site, site.source, query, page), 6500, { items: [] });
        settledMap[s.idx] = { idx: s.idx, site: site, res: res };
      } catch (_) {}
      doneCnt++;
    })();
  });
  await new Promise(function (resolve) {
    var done = false;
    function fin() { if (!done) { done = true; resolve(); } }
    setTimeout(fin, 5500);
    Promise.all(work).then(fin, fin);
  });
  var items = [], anyMore = false;
  pick.forEach(function (s) {
    var r = settledMap[s.idx];
    if (!r || !r.res) return;
    if (r.res.hasMore) anyMore = true;
    (r.res.items || []).forEach(function (it) { items.push(tbAggRewriteItem(it, r.site, r.idx, source, ctx.linkName)); });
  });
  items = tbDedupe(items, function (x) { return String(x.title || "").toLowerCase() + "|" + (x.year || ""); });
  return { items: items, hasMore: anyMore && items.length > 0 };
}
async function tbSearch(params) {
  var source = params.source, query = String(params.query || "").trim(), page = Math.max(1, Number(params.page) || 1);
  if (TvBox.isLinkSource(source)) return tbLinkSearch(params);
  var site = await tbSourceContext(source);
  return tbSearchSite(site, source, query, page);
}
function tbMakeChapters(source, pubId, lines, primaryIdx) {
  if (!lines || !lines.length || !lines[primaryIdx]) return [];
  var lineIdx = Number(primaryIdx || 0);
  var ps = lines[lineIdx].episodes || [];
  return ps.map(function (ep, epIdx) {
    return {
      id: TB_EP_PREFIX + lineIdx + ":" + epIdx + ":" + pubId,
      title: ep.name, currentEpisode: epIdx + 1,
      tvboxLine: lineIdx, tvboxEp: epIdx, tvboxSourceId: pubId
    };
  });
}
async function tbFetchVodDetail(site, rawId) {
  if (site.kind === "jar" || site.kind === "js") {
    var jd = await tbSpiderCall(site, "detail", [rawId]);
    return jd && jd.list && jd.list[0] ? jd.list[0] : null;
  }
  var j = await tbFetchCms(site, { ac: "videolist", ids: rawId });
  var v = j.list && j.list[0];
  if (!v) { var j2 = await tbFetchCms(site, { ac: "detail", ids: rawId }); v = j2.list && j2.list[0]; }
  return v || null;
}
function tbBuildEntryFromV(v, site, pubSource, pubId) {
  var lines = tbCmsPlayLines(v, site.kind === "jar" || site.kind === "js");
  var primary = lines.length ? tbPickPrimaryLine(lines) : 0;
  var orderedLines = lines.length ? [lines[primary]].concat(lines.filter(function (_, i) { return i !== primary; })) : [];
  var meta = tbCmsDetailMeta(v, pubSource, site, orderedLines, 0);
  meta.id = pubSource + ":" + pubId;
  meta.sourceId = pubId;
  meta.pageUrl = ""; meta.detailUrl = "";
  var chapters = tbMakeChapters(pubSource, pubId, orderedLines, 0);
  var entry = { time: Date.now(), lines: orderedLines, drama: meta, danmaku: tbNormalizeDanmaku(v), siteSource: site.source, siteName: site.name };
  return { entry: entry, meta: meta, chapters: chapters, linesCount: orderedLines.length, v: v };
}
async function tbTryDetailOnce(site, rawId) {
  var ms = Math.max(20000, Math.min(38000, (Number(site && site.timeout) > 0 ? Number(site.timeout) * 1000 + 6000 : 24000)));
  try { return await tbWithTimeout(tbFetchVodDetail(site, rawId), ms, null); } catch (_) { return null; }
}
async function tbFallbackDetail(site, title) {
  if (!title) return null;
  var cleanT = tbCleanSearchTitle(title) || String(title).trim().slice(0, 16);
  var normT = tbNormTitle(cleanT);
  if (!cleanT || normT.length < 1) return null;
  var mainWork = (async function () {
    var ctx = await tbLinkContext(TvBox.linkModuleId(site.linkId));
    var candidates = ctx.sites.filter(function (s) {
      return s.idx !== site.idx && (s.kind === "cms" || s.kind === "jar" || s.kind === "js") &&
        s.searchable !== 0 && s.searchable !== false && s.searchable !== "0";
    });
    /* Prefer plain CMS / non-pan jar sources that can play m3u8 without pan cookies first. */
    candidates.sort(function (a, b) {
      function rank(x) {
        if (x.kind === "cms") return 0;
        var nm = String(x.name || "") + String(x.key || "") + String(x.api || "");
        return /CMS|m3u8|半日|SA|哔哩|Bili/i.test(nm) ? 1 : 2;
      }
      return rank(a) - rank(b);
    });
    if (!candidates.length) return null;
    candidates = candidates.slice(0, 32);
    var found = null;
    function matchScore(itTitle) {
      var nt = tbNormTitle(tbCleanSearchTitle(itTitle));
      var nr = tbNormTitle(itTitle);
      if (!nt) return 0;
      if (nt === normT || nr === normT) return 3;
      if (normT.length >= 2 && nt.length <= normT.length + 6 && nt.indexOf(normT) === 0) return 2;
      return 0;
    }
    await tbPool(candidates, 8, function (cand) {
      if (found) return Promise.resolve();
      return (async function () {
        try {
          var cSite = await tbSiteContext(ctx.linkId, cand.idx);
          if (found) return;
          var sr = await tbWithTimeout(tbSearchSite(cSite, cSite.source, cleanT, 1).catch(function () { return { items: [] }; }), 7500, { items: [] });
          if (found || !sr || !sr.items || !sr.items.length) return;
          var scored = sr.items.map(function (it) { return { it: it, sc: matchScore(it.title || it.vod_name) }; }).filter(function (x) { return x.sc > 0 && (x.it.sourceId || x.it.vod_id); });
          scored.sort(function (a, b) { return b.sc - a.sc; });
          var hits = scored.slice(0, 3);
          for (var hi = 0; hi < hits.length && !found; hi++) {
            var cid = String(hits[hi].it.sourceId || hits[hi].it.vod_id);
            var v = await tbWithTimeout(tbTryDetailOnce(cSite, cid), 13000, null);
            if (found || !v) continue;
            var built = tbBuildEntryFromV(v, cSite, cSite.source, cid);
            if (built.linesCount > 0) { found = { built: built, site: cSite, rawId: cid }; break; }
          }
        } catch (_) {}
      })();
    }, function () { return !!found; });
    return found;
  })();
  return await tbWithTimeout(mainWork, 22000, null);
}

async function tbResolvePushDetail(rawId, pubSource, pubId, linkId) {
  var payload = rawId.slice(7);
  try {
    if (payload.indexOf("b64:") === 0) payload = tbBase64Text(payload.slice(4));
    else payload = decodeURIComponent(payload);
  } catch (_) {}
  var ctx = await tbLinkContext(TvBox.linkModuleId(linkId));
  var pushSiteQ = ctx.sites.find(function (s) { return /push/i.test(String(s.api || "") + " " + String(s.name || "")) && s.kind === "jar"; });
  if (!pushSiteQ) return null;
  var pSite = await tbSiteContext(linkId, pushSiteQ.idx);
  var v = await tbTryDetailOnce(pSite, payload);
  if (!v) return null;
  var built = tbBuildEntryFromV(v, pSite, pubSource, pubId);
  return { entry: built.entry, meta: built.meta, chapters: built.chapters, warning: "" };
}
async function tbDetail(params) {
  params = params || {};
  var origSource = String(params.source || "");
  var source = origSource, rawId = String(params.sourceId == null ? "" : params.sourceId);
  var aggIdx = -1;
  if (TvBox.isLinkSource(source)) {
    var am = rawId.match(/^s(\d+):([\s\S]+)$/);
    if (!am) throw Error("无效的影视标识");
    aggIdx = Number(am[1]);
    rawId = am[2];
    source = TvBox.sourceId(TvBox.linkIdOfModule(origSource), aggIdx);
  }
  var pubSource = aggIdx >= 0 ? TvBox.sourceId(TvBox.linkIdOfModule(origSource), aggIdx) : source;
  var pubId = aggIdx >= 0 ? ("s" + aggIdx + ":" + rawId) : rawId;
  if (rawId.indexOf("msearch:") === 0) { var me = Error("该条目需通过搜索进入"); me.msearch = true; throw me; }

  var cacheKey = pubSource + "|" + pubId;
  var wantLine = params.lineIndex != null && params.lineIndex !== "" ? Math.max(0, Number(params.lineIndex) || 0) : null;
  if (!params.force || wantLine !== null) {
    var hit = TvBox.detailCache[cacheKey];
    if (hit && hit.lines && hit.lines.length && Date.now() - hit.time < 15 * 60 * 1000) {
      var liOut = wantLine !== null ? Math.min(hit.lines.length - 1, wantLine) : 0;
      return { drama: hit.drama, chapters: tbMakeChapters(pubSource, pubId, hit.lines, liOut), activeLine: liOut, lines: (hit.lines || []).map(function (l) { return { name: l.name, count: l.episodes.length }; }), warning: hit.warning || "" };
    }
  }
  var site = await tbSourceContext(source);
  var p0 = TvBox.parseSourceId(source);
  var linkId = p0 ? p0.linkId : site.linkId;

  if (site.kind === "hcx") {
    var detailUrl = rawId;
    if (!/^https?:\/\//i.test(detailUrl)) detailUrl = tbJoinUrl(site.baseUrl, detailUrl);
    var hd = await tbHcxDetail(site, detailUrl);
    var hLines = hd.lines, hPrimary = tbPickPrimaryLine(hLines);
    var ordered = hLines.length ? [hLines[hPrimary]].concat(hLines.filter(function (_, i) { return i !== hPrimary; })) : [];
    var chs = ordered.length ? ordered[0].episodes.map(function (ep, epIdx) {
      return { id: TB_EP_PREFIX + "0:" + epIdx + ":" + pubId, title: ep.name, currentEpisode: epIdx + 1, tvboxLine: 0, tvboxEp: epIdx, tvboxSourceId: pubId };
    }) : [];
    var metaD = hd.meta;
    var drama = {
      id: pubSource + ":" + pubId, sourceId: pubId, title: metaD.title, name: metaD.title, cover: hd.cover,
      desc: metaD.desc, intro: metaD.desc, director: metaD.director, actors: metaD.actors,
      typeName: metaD.typeName, categoryName: metaD.typeName, remark: metaD.remark, releaseStatus: metaD.remark,
      area: metaD.area, region: metaD.area, year: metaD.year, onlineDate: metaD.year, lang: metaD.lang, score: metaD.score,
      totalEpisode: ordered.length ? ordered[0].episodes.length : 0, tags: [metaD.typeName, metaD.area, metaD.year].filter(Boolean),
      channelName: "TVBOX · " + (site.linkName || "影视仓") + " · " + site.name, badge: "TVBOX", detailUrl: detailUrl, pageUrl: detailUrl
    };
    TvBox.detailCache[cacheKey] = { time: Date.now(), lines: ordered, drama: drama, danmaku: [], siteSource: source };
    return { drama: drama, chapters: chs, lines: ordered.map(function (l) { return { name: l.name, count: l.episodes.length }; }) };
  }

  if (rawId.indexOf("push://") === 0) {
    var pr = await tbResolvePushDetail(rawId, pubSource, pubId, linkId).catch(function () { return null; });
    if (pr) {
      TvBox.detailCache[cacheKey] = pr.entry;
      return { drama: pr.meta, chapters: pr.chapters, lines: pr.entry.lines.map(function (l) { return { name: l.name, count: l.episodes.length }; }) };
    }
  }

  var v = await tbTryDetailOnce(site, rawId);
  /* AVBox DetailViewModel：空详情重试一次。 */
  if (!v) {
    await new Promise(function (r) { setTimeout(r, 350); });
    v = await tbTryDetailOnce(site, rawId);
  }
  var rawTitleHint = String(params.title || (params.drama && (params.drama.title || params.drama.name)) || (v && (v.vod_name || v.name)) || "").trim();
  var cleanTitle = tbCleanDisplayTitle((v && (v.vod_name || v.name)) || rawTitleHint, rawTitleHint);
  if (v) {
    var built = tbBuildEntryFromV(v, site, pubSource, pubId);
    if (built.linesCount > 0) {
      built.meta.title = tbCleanDisplayTitle(built.meta.title, rawTitleHint); built.meta.name = built.meta.title;
      built.entry.drama = built.meta;
      TvBox.detailCache[cacheKey] = built.entry;
      return { drama: built.meta, chapters: built.chapters, lines: built.entry.lines.map(function (l) { return { name: l.name, count: l.episodes.length }; }) };
    }
  }
  /* 原源无线路（含已和谐片源）：自动同名换源，清洗公告杂质标题并放宽匹配。 */
  var fbTitle = cleanTitle || tbCleanSearchTitle(rawTitleHint);
  var fb = fbTitle ? await tbFallbackDetail(site, fbTitle).catch(function () { return null; }) : null;
  if (fb && fb.built) {
    var b = fb.built;
    var shownTitle = cleanTitle || fbTitle || b.meta.title;
    b.meta.title = shownTitle; b.meta.name = shownTitle;
    b.meta.id = pubSource + ":" + pubId; b.meta.sourceId = pubId;
    b.meta.channelName = "TVBOX · " + (fb.site.linkName || "影视仓") + " · " + fb.site.name + "（已自动换源）";
    var chsFb = tbMakeChapters(pubSource, pubId, b.entry.lines, 0);
    b.entry.chapters = chsFb;
    b.entry.warning = "原源暂无线路，已自动换源到「" + fb.site.name + "」同名影视";
    b.entry.drama = b.meta;
    TvBox.detailCache[cacheKey] = b.entry;
    return { drama: b.meta, chapters: chsFb, lines: b.entry.lines.map(function (l) { return { name: l.name, count: l.episodes.length }; }), warning: b.entry.warning };
  }
  if (!v) {
    var lk = TvBox.listCache[source + "|" + rawId];
    if (lk && lk.vod_id) v = lk;
  }
  if (v) {
    var emptyBuilt = tbBuildEntryFromV(v, site, pubSource, pubId);
    emptyBuilt.meta.title = cleanTitle || emptyBuilt.meta.title; emptyBuilt.meta.name = emptyBuilt.meta.title;
    emptyBuilt.entry.drama = emptyBuilt.meta;
    emptyBuilt.entry.chapters = [];
    /* 空线路绝不写入 10 分钟缓存，避免下次重进永远读到缓存的空详情。 */
    return { drama: emptyBuilt.meta, chapters: [], lines: [], warning: "当前源暂无可用播放线路，可点击「同名换源」或切换其他视频源" };
  }
  throw Error("未获取到影视详情（当前源：" + site.name + "）");
}
function tbCacheDetailChapters(entry, pubId) {
  return entry.chapters || tbMakeChapters("", pubId, entry.lines, 0);
}

function tbNormalizeDanmaku(v) {
  var raw = v && (v.vod_danmaku || v.vod_dm || v.danmaku || v.danmaku_list);
  if (!raw) return [];
  var list = raw;
  if (typeof raw === "string") {
    try { list = tbParseLooseJson(raw); } catch (_) { return []; }
  }
  if (!Array.isArray(list)) return [];
  var out = [];
  list.forEach(function (it) {
    if (!it) return;
    if (typeof it === "string") { var m = it.match(/^([\d.]+)[,，:：]\s*(.+)$/); if (m) out.push({ t: Number(m[1]), text: m[2] }); return; }
    var text = it.text || it.content || it.m || it.msg; if (!text) return;
    var t = Number(it.time != null ? it.time : (it.t != null ? it.t : it.timeMs));
    if (!Number.isFinite(t)) return; if (t > 100000) t /= 1000;
    out.push({ t: t, text: String(text), mode: Number(it.mode) || 1, color: it.color });
  });
  return out;
}
/* ================= play-page resolution: MacCMS player data + native WebView sniff ================= */
var TB_MEDIA_URL_RE = /\.(m3u8|mp4|flv|mkv|avi|mov|webm|ts|m4v|mp3|m4a)(?:[?#&]|$)/i;
function tbIsDirectMediaUrl(u) {
  u = String(u || "");
  if (TB_MEDIA_URL_RE.test(u)) return true;
  if (/[?&](?:type|format|ext|suffix)=(?:m3u8|mp4|flv|mkv)(?:&|$)/i.test(u)) return true;
  if (/mime_type(?:=|%3D)video|video_mp4|filename=[^&]*\.(?:mp4|m3u8|flv|mkv)/i.test(u)) return true;
  return false;
}
function tbUnescapeJsStr(v) {
  v = String(v == null ? "" : v);
  try { return unescape(v); } catch (_) {}
  return v.replace(/\\u([0-9a-fA-F]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
          .replace(/\\x([0-9a-fA-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
          .replace(/\\(.)/g, "$1");
}
function tbBase64Text(v) {
  var b = String(v == null ? "" : v).trim().replace(/-/g, "+").replace(/_/g, "/");
  while (b.length % 4) b += "=";
  var bin = "";
  try { bin = typeof atob === "function" ? atob(b) : tbBase64Decode(b); } catch (_) { return ""; }
  try { return decodeURIComponent(escape(bin)); } catch (_) { return bin; }
}
function tbExtractPlayerAaaa(html) {
  var h = String(html || "");
  var m = h.match(/(?:var\s+|window\.)?player_[a-zA-Z0-9_]+\s*=\s*(\{[\s\S]{20,}?\})\s*;?\s*(?:<\/script>|\r?\n)/);
  if (!m) return null;
  var raw = m[1].replace(/:\s*undefined/g, ":null");
  try { return JSON.parse(raw); } catch (_) {}
  try { return JSON.parse(raw.replace(/,\s*([}\]])/g, "$1")); } catch (_) {}
  return null;
}
function tbPickMediaFromText(html, base) {
  var txt = String(html || "").replace(/\\u002[fF]/g, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
  var re = /(?:https?:)?\/\/[^\s"'<>\\]+?(?:\.m3u8|\.mp4|\.flv|\.mkv|\.m4v)(?:\?[^\s"'<>\\]*)?/gi, m, best = "";
  while ((m = re.exec(txt))) {
    var u = m[0];
    if (/^\/\//.test(u)) u = "https:" + u;
    if (/\.(?:jpg|jpeg|png|gif|webp|js|css|html)(?:[?#]|$)/i.test(u)) continue;
    if (/m3u8/i.test(u)) return u;
    if (!best) best = u;
  }
  return best ? tbJoinUrl(base, best) : "";
}
function tbDecodePlayPage(html, pageUrl) {
  var p = tbExtractPlayerAaaa(html);
  if (p && p.url != null) {
    var raw = String(p.url || ""), enc = Number(p.encrypt || 0), from = String(p.from || "").toLowerCase();
    if (/^https?:\/\//i.test(raw)) {
      if (tbIsDirectMediaUrl(raw)) return { url: raw, kind: "player", from: from };
      if (/pan\.(quark|baidu)|alipan|aliyundrive|lanzou|115\.com/i.test(raw)) return { url: raw, kind: "netdisk", from: from };
    }
    var u = "";
    if (enc === 1) u = tbUnescapeJsStr(raw);
    else if (enc === 2) u = tbUnescapeJsStr(tbBase64Text(raw));
    else if (enc === 0) u = raw;
    if (u && !/^https?:\/\//i.test(u)) u = tbJoinUrl(pageUrl, u);
    if (u && /^https?:\/\//i.test(u)) return { url: u, kind: "player", from: from };
    return { url: "", kind: "webpage", from: from, fromRaw: String(p.from || ""), encrypted: true, raw: raw };
  }
  var cand = tbPickMediaFromText(html, pageUrl);
  if (cand) return { url: cand, kind: "inline" };
  var im = String(html || "").match(/<iframe[^>]+src\s*=\s*["']([^"']+)["']/i);
  if (im && im[1] && !/^(?:about|javascript):/i.test(im[1])) return { url: "", kind: "iframe", iframe: tbJoinUrl(pageUrl, tbDecodeEntities(im[1])) };
  return { url: "", kind: "none" };
}
async function tbNativeSniff(url, headers) {
  try {
    var r = await __tvboxNativeCall("web.sniff", { url: url, headers: headers || {}, timeoutMs: 45000 });
    if (r && r.url && tbIsDirectMediaUrl(r.url)) return String(r.url);
  } catch (_) {}
  return "";
}
async function tbSniffPlayerUrl(pageUrl, d) {
  var origin = (String(pageUrl).match(/^https?:\/\/[^\/]+/i) || [""])[0];
  var from = String(d && d.from || "").toLowerCase();
  var raw = String(d && d.raw || "");
  if (!origin || !raw || !/^[\w+/=%-]+$/.test(raw)) return "";
  var targets = [];
  if (from === "artplayer" || from === "bba" || from === "nby") targets.push(origin + "/static/player/artplayer/?url=" + encodeURIComponent(raw));
  if (!targets.length && from && from !== "artplayer") {
    try {
      var jr = await tbRequest(origin + "/static/player/" + (d.fromRaw || from) + ".js", { timeoutMs: 8000, headers: { "Referer": pageUrl } });
      var pm = String(jr.text || "").match(/player\/([\w-]+)\//);
      if (pm && pm[1] && pm[1] !== from) {
        var candUrl = origin + "/static/player/" + pm[1] + "/?url=" + encodeURIComponent(raw);
        if (targets.indexOf(candUrl) < 0) targets.push(candUrl);
      }
    } catch (_) {}
  }
  for (var i = 0; i < targets.length; i++) {
    var hit = await tbNativeSniff(targets[i], { "Referer": pageUrl });
    if (hit) return hit;
  }
  return "";
}
async function tbResolvePlayTarget(pageUrl, opt) {
  opt = opt || {};
  var original = String(pageUrl || "");
  if (!/^https?:\/\//i.test(original)) return { url: original, kind: "unknown" };
  if (tbIsDirectMediaUrl(original)) return { url: original, kind: "media" };
  if (/pan\.(quark|baidu)|alipan|aliyundrive|lanzou|115\.com/i.test(original)) return { url: original, kind: "netdisk" };
  var cur = original, base = original, depth = 0;
  while (depth < 3) {
    var r;
    try {
      r = await tbRequest(cur, { timeoutMs: 12000, headers: Object.assign({}, opt.headers || {}, { "Referer": opt.referer || base, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" }) });
    } catch (e) { return { url: original, kind: "error", error: String(e && e.message || e) }; }
    if (tbIsDirectMediaUrl(r.url) || /^\s*#EXTM3U/.test(r.text)) return { url: r.url || cur, kind: "media" };
    var d = tbDecodePlayPage(r.text, r.url || cur);
    if (d.url) return d;
    if (d.kind === "iframe") { cur = d.iframe; base = r.url || cur; depth++; continue; }
    if (d.kind === "webpage" || d.kind === "none") {
      var sniffed = d.kind === "webpage" ? await tbSniffPlayerUrl(cur, d) : await tbNativeSniff(cur, opt.headers || {});
      if (sniffed) return { url: sniffed, kind: "sniff", from: d.from };
      return { url: original, kind: d.kind, from: d.from, unresolved: true };
    }
    return { url: original, kind: d.kind };
  }
  return { url: original, kind: "loop" };
}

async function tbResolve(params) {
  var source = params.source, chapter = params.chapter || {};
  var id = String(chapter.id || "");
  var m = id.match(/^tbep:(\d+):(\d+):([\s\S]+)$/);
  var lineIdx = m ? Number(m[1]) : (chapter.tvboxLine != null ? Number(chapter.tvboxLine) : 0);
  var epIdx = m ? Number(m[2]) : (chapter.tvboxEp != null ? Number(chapter.tvboxEp) : Math.max(0, Number(params.index || 1) - 1));
  var sourceId = m ? m[3] : String(chapter.tvboxSourceId || (params.dramaId || "").replace(new RegExp("^" + String(source || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ":"), ""));
  var key = source + "|" + sourceId;
  var cached = TvBox.detailCache[key];
  if (!cached) {
    Object.keys(TvBox.detailCache).some(function (k) {
      var e = TvBox.detailCache[k];
      if (e && e.drama && (e.drama.sourceId === sourceId || e.drama.id === params.dramaId)) { cached = e; key = k; return true; }
      return false;
    });
  }
  if (!cached || Date.now() - cached.time > 20 * 60 * 1000) {
    try { await tbDetail({ source: source, sourceId: sourceId, title: params.dramaTitle || "" }); } catch (_) {}
    cached = TvBox.detailCache[key] || TvBox.detailCache[source + "|" + sourceId];
    if (!cached) {
      Object.keys(TvBox.detailCache).some(function (k) {
        var e = TvBox.detailCache[k];
        if (e && e.drama && (e.drama.sourceId === sourceId || e.drama.id === params.dramaId)) { cached = e; return true; }
        return false;
      });
    }
  }
  if (!cached) throw Error("播放信息已过期，请返回详情重试");
  /* 同名换源后，siteSource 指向真正持有该批线路的源（回退源或原子源）。 */
  var site = await tbSourceContext(cached.siteSource || source);
  var lines = cached.lines || [];
  var variants = [];
  lines.forEach(function (line, li) {
    var ep = line.episodes && line.episodes[epIdx];
    if (!ep || !ep.url) return;
    variants.push({ name: line.name + (li === 0 ? "（默认）" : ""), flag: line.name, url: ep.url, quality: 0, origLine: li });
  });
  if (!variants.length) throw Error("该集在可用线路中没有播放地址");
  if (site.kind === "hcx" && site.rule && site.rule["跳转播放链接"]) {
    var hOnly = (params && Number.isInteger(params.lineIndex)) ? params.lineIndex : 0;
    var hv = variants[hOnly] ? await tbHcxResolveVariant(site, variants[hOnly]).catch(function () { return null; }) : null;
    if (!hv) throw Error("解析播放地址失败，请切换其他线路或站点重试");
    if (hOnly > 0) return { url: hv.url, variant: hv, lineIndex: hOnly };
    variants = [hv].concat(variants.filter(function (_, i) { return i !== hOnly; }).map(function (v) { return Object.assign({}, v, { resolvePending: true }); }));
  }
  var onlyLine = (params && Number.isInteger(params.lineIndex) && params.lineIndex >= 0 && params.lineIndex < variants.length) ? params.lineIndex : -1;
  var single = onlyLine >= 0;
  var playHeaders = site.kind === "hcx" ? tbXpHeaders(site.rule) : {};
  var referer = site.baseUrl || site.apiUrl || "";
  var rootCfg = (TvBox.configCache[site.linkId] && TvBox.configCache[site.linkId].cfg) || {};
  var vipFlags = [];
  if (Array.isArray(rootCfg.flags)) vipFlags = vipFlags.concat(rootCfg.flags);
  if (Array.isArray(rootCfg.parses)) rootCfg.parses.forEach(function (pb) {
    var ex = pb && pb.ext;
    if (typeof ex === "string" && ex.indexOf("flag") >= 0) {
      try { var pe = tbParseLooseJson(ex); if (pe && Array.isArray(pe.flag)) vipFlags = vipFlags.concat(pe.flag); } catch (_) {}
    }
  });
  function mergePlayHeaders(jp, baseH) {
    var out = Object.assign({}, baseH || {});
    function absorb(h) {
      if (!h) return;
      if (typeof h === "string") { try { h = tbParseLooseJson(h); } catch (_) { return; } }
      if (h && typeof h === "object") for (var k in h) {
        if (Object.prototype.hasOwnProperty.call(h, k) && h[k] != null && typeof h[k] !== "object") {
          var key = String(k).trim(); if (key) out[key] = String(h[k]).trim();
        }
      }
    }
    absorb(site.header); absorb(jp && jp.header); absorb(jp && jp.headers);
    return out;
  }
  function rewrite9978(u) {
    u = String(u || "");
    if (App.proxyBase) return u.replace(/^http:\/\/(127\.0\.0\.1|localhost):9978/i, App.proxyBase);
    return u;
  }
  function mediaResult(v, ju, headers, by) {
    var h = headers || {};
    ju = rewrite9978(ju);
    var m = { url: ju, playPage: v.url, resolvedBy: by || "jar", headers: h };
    var ua = h["User-Agent"] || h["user-agent"], rf = h["Referer"] || h["referer"], ck = h["Cookie"] || h["cookie"];
    if (ua) m.userAgent = ua;
    if (rf) m.referer = rf;
    if (ck) m.cookie = ck;
    if (/\.m3u8(?:[?#]|$)/i.test(ju)) m.hls = true;
    return Object.assign({}, v, m);
  }
  function isLocalProxyUrl(u) {
    return /^http:\/\/(127\.0\.0\.1|localhost):\d+\//i.test(u) && (u.indexOf("/proxy?") >= 0 || u.indexOf("/proxy/") >= 0);
  }
  function extractPluginUrl(jp) {
    var raw = jp && (jp.url !== undefined && jp.url !== null && jp.url !== "" ? jp.url : jp.playUrl);
    if (Array.isArray(raw)) {
      /* 如 B 站插件返回 ["清晰 480P", "http://127.0.0.1:9978/proxy?...mpd", ...]，取其中的有效 http 地址 */
      for (var i = 0; i < raw.length; i++) {
        var s = String(raw[i] || "").trim();
        if (/^https?:\/\//i.test(s)) return s;
      }
      return "";
    }
    return String(raw || "").trim();
  }
  var lastPlayMsg = "";
  var lastPlayPan = "";
  function tbGuessPanLocal(text) {
    var s = String(text || "").toLowerCase();
    if (/quark|夸克|夸夸|myquark/.test(s)) return "quark";
    if (/baidu|百度|b度/i.test(s)) return "baidu";
    if (/bili|哔哩/.test(s)) return "bili";
    if (/guangya|光鸭/.test(s)) return "guangya";
    if (/123pan|123云|123网/.test(s)) return "pan123";
    if (/alipan|aliyun|aliyundrive|阿里/.test(s)) return "ali";
    if (/uc.cn|uc网盘|uc云/.test(s)) return "uc";
    return "";
  }
  function makePlayError(msg, hintText) {
    var m = String(msg || "解析播放地址失败，可切换其他线路或同名换源");
    var er = Error(m);
    var pan = lastPlayPan || tbGuessPanLocal(hintText || "");
    if (pan && /登录|扫码|cookie|网盘|配置中心|授权|已失效|初始化异常|插件执行异常/i.test(m)) { er.loginRequired = true; er.panKey = pan; }
    return er;
  }
  async function resolveOne(v) {
    lastPlayMsg = ""; lastPlayPan = "";
    var isSpiderSite = site.kind === "jar" || site.kind === "js";
    if (tbIsDirectMediaUrl(v.url) && !isSpiderSite) return v;
    if (!isSpiderSite && /pan[.](quark|baidu)|alipan|aliyundrive|lanzou|115[.]com/i.test(v.url)) return v;
    try {
      if (isSpiderSite) {
        try {
          var jp = await tbSpiderCall(site, "play", [String(v.flag || v.name), v.url, vipFlags]);
          var ju = extractPluginUrl(jp);
          var jparse = jp ? jp.parse : undefined;
          var isParse0 = jparse === 0 || jparse === "0" || jparse === false;
          var headers = mergePlayHeaders(jp, {});
          if (!ju) {
            var pmsg = jp && (jp.msg || jp.errMsg || jp.tips) ? String(jp.msg || jp.errMsg || jp.tips) : "";
            if (pmsg) lastPlayMsg = pmsg;
            if (pmsg && /登录|扫码|cookie|网盘|配置中心|授权/i.test(pmsg)) {
              lastPlayPan = tbGuessPanLocal(pmsg + " " + (site.name || "") + " " + String(v.flag || "") + " " + String(v.url || "")) || lastPlayPan;
            }
          }
          if (ju) {
            if (isLocalProxyUrl(ju) || tbIsDirectMediaUrl(ju) || isParse0) {
              return mediaResult(v, ju, headers, isParse0 ? "jar-direct" : "jar");
            }
            try {
              var pr = await __tvboxNativeCall("tvbox.parse", {
                webUrl: ju, flag: String(v.flag || v.name || ""), siteKey: site.key || site.api,
                api: site.api, jarUrl: site.jarUrl || site.rootSpider || "", spider: site.rootSpider || "",
                parses: rootCfg.parses || []
              });
              var pu = pr && pr.url ? String(pr.url).trim() : "";
              if (pu && /^https?:\/\//i.test(pu) && !(pr.parse === 1 || pr.parse === "1")) {
                var ph = mergePlayHeaders({ header: pr.header || pr.headers }, headers);
                return mediaResult(v, pu, ph, "avbox-parse");
              }
            } catch (pe) {}
            var jr = await tbResolvePlayTarget(ju, { headers: headers, referer: headers.Referer || headers.referer || referer }).catch(function () { return null; });
            if (jr && jr.url && jr.url !== ju) return mediaResult(v, jr.url, headers, "jar+" + jr.kind);
            if (/pan[.](quark|baidu)|alipan|aliyundrive|lanzou|115[.]com/i.test(ju)) return mediaResult(v, ju, headers, "jar-netdisk");
          } else if (rootCfg.parses && rootCfg.parses.length && /^https?:\/\//i.test(String(v.url || ""))) {
            /* AVBox PlayLoader fallback: when playerContent returns empty, feed episode URL to config parses */
            try {
              var pr0 = await __tvboxNativeCall("tvbox.parse", {
                webUrl: v.url, flag: String(v.flag || v.name || ""), siteKey: site.key || site.api,
                api: site.api, jarUrl: site.jarUrl || site.rootSpider || "", spider: site.rootSpider || "",
                parses: rootCfg.parses
              });
              var pu0 = pr0 && pr0.url ? String(pr0.url).trim() : "";
              if (pu0 && /^https?:\/\//i.test(pu0) && pu0 !== v.url && !(pr0.parse === 1 || pr0.parse === "1")) {
                return mediaResult(v, pu0, mergePlayHeaders({ header: pr0.header || pr0.headers }, headers), "cfg-parse-fallback");
              }
            } catch (_) {}
          }
        } catch (pe2) {
          lastPlayMsg = String(pe2 && pe2.message || pe2 || lastPlayMsg);
          var ctxPan = tbGuessPanLocal(String(v.flag || "") + " " + String(v.name || "") + " " + String(site.name || "") + " " + String(v.url || ""));
          if (/merge\.r\.T|NoClassDefFoundError|ExceptionInInitializerError|AlertDialog|插件类初始化异常|BadTokenException|Looper/i.test(lastPlayMsg)) {
            lastPlayPan = ctxPan || lastPlayPan || "quark";
            var _pt0 = (PanQrMetaUi[lastPlayPan] && PanQrMetaUi[lastPlayPan].title) || "网盘";
            lastPlayMsg = _pt0 + "资源需要在插件环境内登录授权（插件弹窗组件未能在此环境直接弹出），请扫码登录" + _pt0 + "后自动播放";
          }
          if (ctxPan && /超时|timeout/i.test(lastPlayMsg)) {
            lastPlayPan = ctxPan;
            var pTitle = (PanQrMetaUi[ctxPan] && PanQrMetaUi[ctxPan].title) || "网盘";
            lastPlayMsg = pTitle + "解析超时：网盘 Cookie 未配置或已失效，请先扫码登录网盘（登录成功后将自动重新解析播放）";
          }
        }
      }
      /* 若原剧集值本身不是 http 地址（如网盘哈希 id），绝不拿哈希串充当媒体 URL 播放。 */
      if (!/^https?:\/\//i.test(String(v.url || ""))) {
        throw makePlayError(lastPlayMsg || "该线路未解析出播放地址，网盘源可能需先在配置中心设置 Cookie", v.url + " " + (site.name || ""));
      }
      var baseHeaders = mergePlayHeaders(null, {});
      var rr = await tbResolvePlayTarget(v.url, { headers: baseHeaders, referer: baseHeaders.Referer || baseHeaders.referer || referer });
      if (rr && rr.url && rr.url !== v.url) return mediaResult(v, rr.url, baseHeaders, rr.kind);
      if (lastPlayMsg) throw makePlayError(lastPlayMsg, v.flag + ' ' + v.url);
      return mediaResult(v, v.url, baseHeaders, "origin");
    } catch (err) {
      if (err && err.loginRequired) throw err;
      if (lastPlayPan && lastPlayMsg && /未配置|未登录|扫码登录|已失效/.test(lastPlayMsg)) throw makePlayError(lastPlayMsg, v.flag + " " + lastPlayMsg);
      if (isSpiderSite && !/^https?:\/\//i.test(String(v.url || ""))) throw makePlayError(err && err.message || lastPlayMsg, v.url);
      if (lastPlayMsg) throw makePlayError(lastPlayMsg, v.flag + " " + lastPlayMsg);
      throw err;
    }
  }
  async function resolveChecked(v) {
    var r = await resolveOne(v);
    if (site.kind === "jar" || site.kind === "js") {
      var u = String(r && r.url || "");
      var okU = /^https?:\/\//i.test(u) && (isLocalProxyUrl(u) || tbIsDirectMediaUrl(u) || u !== v.url || tbIsDirectMediaUrl(u));
      if (!okU && !/^https?:\/\//i.test(String(v.url || ""))) throw makePlayError(lastPlayMsg || "解析播放地址失败，可切换其他线路或同名换源", v.url);
      if (u === String(v.url) && !tbIsDirectMediaUrl(u) && lastPlayMsg) throw makePlayError(lastPlayMsg, v.url);
    }
    return r;
  }
  variants.forEach(function (vv, vi) { vv.srcLineIndex = vi; });
  function panMatchIdx(panKey) {
    var pk = String(panKey || "").toLowerCase();
    if (!pk) return [];
    var re = pk === "quark" ? /夸|quark|myquark/i : pk === "baidu" ? /百度|b度|baidu/i : pk === "uc" ? /uc网盘|uc盘|uc云|UC/i : pk === "ali" ? /阿里|alipan|aliyun/i : pk === "guangya" ? /光鸭|guangya/i : pk === "pan123" ? /123/i : null;
    if (!re) return [];
    var out = [];
    variants.forEach(function (vv, vi) { if (re.test(String(vv.flag || "") + " " + String(vv.name || ""))) out.push(vi); });
    return out;
  }
  if (single) {
    var chosen = await resolveChecked(variants[onlyLine]);
    chosen.srcLineIndex = onlyLine;
    return { url: chosen.url, variant: chosen, lineIndex: onlyLine, headers: chosen.headers || {}, userAgent: chosen.userAgent || "", referer: chosen.referer || "", cookie: chosen.cookie || "" };
  }
  var prefIdxs = panMatchIdx(params.preferPan);
  var lineIdxs = [];
  variants.forEach(function (vv, vi) { if (Number(vv.origLine) === Number(lineIdx) && lineIdxs.indexOf(vi) < 0) lineIdxs.push(vi); });
  var order = prefIdxs.concat(lineIdxs.filter(function (i) { return prefIdxs.indexOf(i) < 0; }), variants.map(function (_, i) { return i; }).filter(function (i) { return prefIdxs.indexOf(i) < 0 && lineIdxs.indexOf(i) < 0; }));
  var primary = null, primaryIdx = 0, loginErrs = {}, firstLoginErr = null, lastTryErr = null, triedN = 0;
  for (var oi = 0; oi < order.length && triedN < 6; oi++) {
    var candIdx = order[oi];
    triedN++;
    try {
      primary = await resolveChecked(variants[candIdx]);
      primaryIdx = candIdx;
      break;
    } catch (tryErr) {
      lastTryErr = tryErr;
      if (tryErr && tryErr.loginRequired) {
        if (!firstLoginErr) firstLoginErr = tryErr;
        if (!loginErrs[tryErr.panKey || "other"]) loginErrs[tryErr.panKey || "other"] = tryErr;
        continue;
      }
      continue;
    }
  }
  if (!primary) {
    if (params.preferPan && loginErrs[params.preferPan]) throw loginErrs[params.preferPan];
    if (prefIdxs.length && firstLoginErr && params.preferPan) throw firstLoginErr;
    throw (firstLoginErr || lastTryErr || Error("所有线路均解析失败"));
  }
  primary.srcLineIndex = primaryIdx;
  var outVars = [primary];
  variants.forEach(function (vv, vi) { if (vi !== primaryIdx) outVars.push(Object.assign({}, vv, { resolvePending: true })); });
  return { url: primary.url, variants: outVars, headers: primary.headers || {}, userAgent: primary.userAgent || "", referer: primary.referer || "", cookie: primary.cookie || "" };
}
function tbCover(params) {
  var d = params.drama || {};
  var raw = d.cover || d.coverUrl || d.poster || d.pic || "";
  return raw ? { url: String(raw) } : null;
}
function tbDanmakuFetch(params) {
  var source = params.source, dramaId = String(params.dramaId || "");
  var sourceId = dramaId.indexOf(source + ":") === 0 ? dramaId.slice(source.length + 1) : dramaId;
  var cached = TvBox.detailCache[source + "|" + sourceId];
  return cached && Array.isArray(cached.danmaku) ? cached.danmaku : [];
}

/* ================= AVBox VodCardAction 1:1 卡片点击分流 ================= */
async function tbOpenActionWeb(url, cookie, panKey, cookieRules, watchGroups, titleText) {
  url = String(url || "").trim();
  if (App.proxyBase) url = url.replace(/^http:\/\/(127\.0\.0\.1|localhost):9978/i, App.proxyBase);
  if (!/^https?:\/\//i.test(url)) { toast("无法打开的地址：" + url.slice(0, 60)); return false; }
  var pan = panKey || "";
  var watch = [];
  if (watchGroups && Array.isArray(watchGroups)) watch = watchGroups;
  else if (Array.isArray(cookie)) watch = cookie;
  else if (cookieRules && Array.isArray(cookieRules)) watch = cookieRules;
  for (var i = 0; i < watch.length; i++) {
    var wu = watch[i] && watch[i].url;
    if (wu && !pan) {
      if (/quark\.cn/i.test(wu)) pan = "quark";
      else if (/uc\.cn/i.test(wu)) pan = "uc";
      else if (/baidu\.com/i.test(wu)) pan = "baidu";
      else if (/bilibili\.com/i.test(wu)) pan = "bili";
      else if (/alipan|aliyundrive/i.test(wu)) pan = "ali";
      else if (/123pan/i.test(wu)) pan = "pan123";
    }
  }
  if (!pan) {
    if (/quark\.cn/i.test(url)) pan = "quark";
    else if (/uc\.cn/i.test(url)) pan = "uc";
    else if (/baidu\.com/i.test(url)) pan = "baidu";
    else if (/bilibili\.com/i.test(url)) pan = "bili";
    else if (/alipan|aliyundrive/i.test(url)) pan = "ali";
    else if (/123pan/i.test(url)) pan = "pan123";
  }
  var checkUrls = [];
  if (pan === "quark") checkUrls = ["https://pan.quark.cn/", "https://uop.quark.cn/"];
  else if (pan === "uc") checkUrls = ["https://drive.uc.cn/", "https://uop.quark.cn/"];
  else if (pan === "baidu") checkUrls = ["https://pan.baidu.com/", "https://passport.baidu.com/"];
  else if (pan === "bili") checkUrls = ["https://www.bilibili.com/", "https://passport.bilibili.com/"];
  else if (pan === "ali") checkUrls = ["https://www.alipan.com/", "https://www.aliyundrive.com/"];
  else if (pan === "pan123") checkUrls = ["https://www.123pan.com/"];
  else if (pan === "guangya") checkUrls = ["https://www.guangyapan.com/"];
  for (var j = 0; j < watch.length; j++) {
    var wUrl = watch[j] && watch[j].url;
    if (wUrl && checkUrls.indexOf(wUrl) < 0) checkUrls.push(wUrl);
  }
  var cookieStr = typeof cookie === "string" ? cookie : "";
  var res = null;
  try {
    res = await __tvboxNativeCall("device.webDialog", { url: url, title: titleText || "APP 授权登录", pan: pan, cookie: cookieStr, checkUrls: checkUrls, watch: watch });
  } catch (e) {
    try { await __tvboxNativeCall("device.openExternal", { url: url }); toast("已在外部浏览器打开授权页"); } catch (e2) { toast("无法打开网页"); }
    return false;
  }
  if (res && res.cookie && String(res.cookie).length >= 6 && String(res.cookie).indexOf("=") >= 0) {
    var ck = String(res.cookie);
    var savePan = pan;
    if (!savePan) {
      if (/kps=|__kps=/.test(ck)) savePan = "quark";
      else if (/BDUSS=/.test(ck)) savePan = "baidu";
      else if (/SESSDATA=/.test(ck)) savePan = "bili";
    }
    if (savePan) {
      try {
        var sr = await panQrNative({ op: "save", pan: savePan, cookie: ck });
        if (sr && sr.saved) {
          toast(((PanQrMetaUi[savePan] || {}).title || "网盘") + " 登录成功，Cookie 已自动保存！");
          Events.fire("tvboxRefreshList", {});
          Events.fire("accountLoggedIn", { pan: savePan });
          return true;
        }
      } catch (e3) { toast("保存授权 Cookie 失败：" + (e3 && e3.message || e3)); }
    } else if (ck.length >= 6) {
      toast("已获取网页登录 Cookie");
      Events.fire("tvboxRefreshList", {});
      return true;
    }
  }
  return false;
}
function tbPanActionTarget(actionStr, hintText) {
  var a = String(actionStr || "").trim();
  var h = String(hintText || "").trim();
  var both = a + " " + h;
  if (/^del/i.test(a) || /清除|删除/i.test(both) && /Cookie|cookie|登录/i.test(both)) {
    if (/quark|夸克/i.test(both)) return { pan: "quark", clear: true };
    if (/baidu|百度/i.test(both)) return { pan: "baidu", clear: true };
    if (/guangya|光鸭/i.test(both)) return { pan: "guangya", clear: true };
    if (/uc/i.test(a) || /UC网盘|UC云盘/.test(h)) return { pan: "uc", clear: true };
    if (/bili|哔哩|B站/i.test(both)) return { pan: "bili", clear: true };
    if (/ali|阿里/i.test(both)) return { pan: "ali", clear: true };
    if (/123/.test(both)) return { pan: "pan123", clear: true };
  }
  if (/quark|夸克/i.test(both)) return { pan: "quark" };
  if (/baidu|百度/i.test(both)) return { pan: "baidu" };
  if (/guangya|光鸭/i.test(both)) return { pan: "guangya" };
  if (/bili|哔哩|B站/i.test(both)) return { pan: "bili" };
  if (/alidrive|aliyun|alipan|阿里/i.test(both)) return { pan: "ali" };
  if (/123pan|123云|123盘/i.test(both)) return { pan: "pan123" };
  if (/^adduc$/i.test(a) || /(^|[^a-z])uc([^a-z]|$)/i.test(a) || /UC网盘|UC云盘|UC登录/i.test(h)) return { pan: "uc" };
  return null;
}
function tbDecodeWebpage(raw) {
  var s = String(raw || "").trim();
  if (/^https?:\/\//i.test(s)) return s;
  try {
    var b = s.replace(/-/g, "+").replace(/_/g, "/");
    while (b.length % 4) b += "=";
    var dec = decodeURIComponent(escape(atob(b)));
    if (/^https?:\/\//i.test(dec)) return dec;
    var dec2 = atob(b);
    if (/^https?:\/\//i.test(dec2)) return dec2;
  } catch (_) {}
  return s;
}

function tbShowPluginQrModal(panName, msgText, qrSrc) {
  var body = el('<div class="pan-qr-wrap"></div>');
  var sh = sheet({ title: (panName || "扫码登录") + " · 插件授权", body: body, center: true, unanchored: true });
  body.innerHTML = '<div class="pan-qr-card"><div class="pan-qr-status-row"><span class="pan-qr-badge is-waiting">等待扫码</span></div>' +
    '<div class="pan-qr-box"><img class="pan-qr-img" alt="插件登录二维码" src="' + esc(qrSrc) + '" style="display:block;max-width:260px;width:100%"/></div>' +
    '<div class="pan-qr-hint">' + esc(msgText || "请使用对应官方 APP 扫码并在手机上确认登录") + '</div>' +
    '<div class="pan-qr-actions"><button type="button" class="btn" data-f="closeQr">完成</button></div></div>';
  var cb = body.querySelector('[data-f="closeQr"]');
  if (cb) cb.onclick = function () { sh.close(); Events.fire("accountLoggedIn", { pan: "" }); Events.fire("tvboxRefreshList", {}); };
  return sh;
}
async function tbRunSpiderAction(site, actionStr, card) {
  actionStr = String(actionStr || "");
  card = card || {};
  var hint = String(card.title || card.name || card.remark || card.typeName || "") + " " + actionStr;
  if (!actionStr && !hint.trim()) return;
  var panTarget = tbPanActionTarget(actionStr, hint);
  if (panTarget && panTarget.clear) {
    try { await __tvboxNativeCall("tvbox.panLogin", { op: "clear", pan: panTarget.pan }); } catch (_) {}
    try { await tbSpiderCall(site, "action", [actionStr]); } catch (_) {}
    toast("已清除 " + (PanQrMetaUi[panTarget.pan] || {}).title + " Cookie");
    Events.fire("tvboxRefreshList", {});
    return;
  }
  /* 1:1 AVBox: run spider.action first, then handle returned web/msg/qrcode */
  var isPanSettingCard = /设置|Cookie|cookie|登录|授权|网盘/.test(hint);
  if (actionStr.indexOf("webpage:") === 0) {
    var uPage = tbDecodeWebpage(actionStr.slice(8));
    await tbOpenActionWeb(uPage, "", panTarget ? panTarget.pan : "");
    return;
  }
  /* 网盘设置卡也优先走插件 action（AVBox 原生行为），仅 action 无结果时回退面板 */
  var openedWeb = false, showedQr = false;
  try {
    if (panTarget) toast("正在请求插件授权页…", 1800);
    var raw = await tbWithTimeout(tbSpiderCall(site, "action", [actionStr]), 14000, null);
    var res = raw;
    if (typeof res === "string") {
      var st = res.trim();
      if (st.indexOf("http") === 0) res = { web: { url: st } };
      else { try { res = tbParseLooseJson(st); } catch (_) { res = { raw: st }; } }
    }
    if (res && typeof res === "object") {
      var msg = res.msg != null && res.msg !== "" ? res.msg : (res.message != null && res.message !== "" ? res.message : "");
      if (!msg && typeof res.raw === "string" && res.raw.indexOf("http") !== 0) msg = res.raw;
      var qrRaw = res.qrDataUrl || res.qrcode || res.qrCode || res.qr || res.qrUrl || res.qrImage || "";
      if (typeof qrRaw === "string" && qrRaw.trim()) {
        qrRaw = qrRaw.trim();
        var qrSrc = "";
        if (/^data:image\//i.test(qrRaw) || /^https?:\/\//i.test(qrRaw)) qrSrc = qrRaw;
        else if (/^[A-Za-z0-9+/=\r\n]{200,}$/.test(qrRaw) && qrRaw.length < 200000) qrSrc = "data:image/png;base64," + qrRaw.replace(/\s+/g, "");
        if (qrSrc) { tbShowPluginQrModal((panTarget && (PanQrMetaUi[panTarget.pan] || {}).title) || "扫码登录", msg, qrSrc); showedQr = true; }
      }
      if (msg && msg !== res.raw) toast(String(msg), 3500);
      else if (msg && !panTarget) toast(String(msg), 3500);
      var web = res.web && typeof res.web === "object" ? res.web : (typeof res.web === "string" ? { url: res.web } : null);
      if (!web && typeof res.url === "string" && /^https?:\/\//i.test(res.url)) web = { url: res.url };
      if (!web && typeof res.raw === "string" && /^https?:\/\/\S+$/i.test(res.raw.trim())) web = { url: res.raw.trim() };
      if (web && web.url) {
        var u = tbDecodeWebpage(String(web.url));
        openedWeb = true;
        var wRules = Array.isArray(web.cookie) ? web.cookie : [];
        var ckStrArg = typeof web.cookie === "string" ? web.cookie : "";
        var modeTitle = web.mode === "qr" || web.mode === "qrcode" ? "扫码授权登录" : (web.mode ? ("授权登录 - " + web.mode) : "插件网盘授权");
        var savedOk = await tbOpenActionWeb(u, ckStrArg, (web.pan || (panTarget && panTarget.pan) || ""), null, wRules, modeTitle);
        if (savedOk) { Events.fire("tvboxRefreshList", {}); Events.fire("accountLoggedIn", { pan: web.pan || (panTarget && panTarget.pan) || "" }); }
      }
      /* AVBox parity: empty/null action result still refreshes folder list silently */
      var qList = Array.isArray(res.list) ? res.list : (res.data && Array.isArray(res.data.list) ? res.data.list : null);
      if (qList && qList.length) {
        openedWeb = true;
        var qBox = el('<div class="pa2-plugin-cards" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;padding:8px 2px"></div>');
        qList.slice(0, 24).forEach(function (it) {
          var pic = it.pic || it.poster || it.img || "";
          var card = el('<div style="background:var(--surface-1,#fff);border:1px solid rgba(0,0,0,.06);border-radius:14px;padding:10px;text-align:center;cursor:pointer">' +
            (pic ? '<img src="' + esc(pic) + '" style="width:100%;aspect-ratio:1;object-fit:contain;border-radius:10px;background:#fff"/>' : '') +
            '<div style="margin-top:8px;font-size:13px;font-weight:600;color:#222">' + esc(it.name || it.title || hint) + '</div></div>');
          card.onclick = function () { if (it.action) tbRunSpiderAction({ site: site, action: it.action, title: it.name || it.title }); };
          qBox.appendChild(card);
        });
        sheet({ title: hint || "插件扫码授权", body: qBox, center: true, wide: true });
      }
      if (!showedQr && !openedWeb && !msg) {
        if (panTarget && typeof openPanQrLoginModal === "function") openPanQrLoginModal(panTarget.pan, { site: site, action: actionStr });
        else toast("已执行插件操作");
      }
    } else if (panTarget && typeof openPanQrLoginModal === "function") {
      openPanQrLoginModal(panTarget.pan, { site: site, action: actionStr });
    } else if (isPanSettingCard && typeof openPanCenterModal === "function") {
      openPanCenterModal({ site: site });
    }
  } catch (e) {
    if (panTarget && typeof openPanQrLoginModal === "function") {
      openPanQrLoginModal(panTarget.pan, { site: site, action: actionStr });
      return;
    }
    toast("操作未完成：" + (e && e.message || e));
  }
  setTimeout(function () { Events.fire("tvboxRefreshList", {}); }, 1200);
}

function tbCardIdentity(d, source) {
  d = d || {};
  source = String(source || d.source || "");
  var rawId = d.sourceId != null && d.sourceId !== "" ? String(d.sourceId) : String(d.id || "");
  var linkId = "", siteIdx = -1;
  var tp = TvBox.parseSourceId(source);
  if (tp) { linkId = tp.linkId; if (tp.idx >= 0) siteIdx = tp.idx; }
  var aggM = rawId.match(/^s(\d+):([\s\S]+)$/);
  if (aggM) { siteIdx = Number(aggM[1]); rawId = aggM[2]; }
  if (tp && !tp.link) {
    var own = TvBox.sourceId(tp.linkId, tp.idx) + ":";
    if (rawId.indexOf(own) === 0) rawId = rawId.slice(own.length);
  }
  var siteSource = siteIdx >= 0 && linkId ? TvBox.sourceId(linkId, siteIdx) : (tp && !tp.link ? source : "");
  if (siteSource && rawId.indexOf(siteSource + ":") === 0) rawId = rawId.slice(siteSource.length + 1);
  return { source: source, linkId: linkId, siteIdx: siteIdx, siteSource: siteSource, rawId: rawId };
}
async function tbOpenCard(d, source) {
  d = d || {};
  source = String(source || d.source || "");
  if (!source || !(window.TvBox && TvBox.isTvBoxSource(source))) return false;
  var idn = tbCardIdentity(d, source);
  var action = d.action != null ? String(d.action) : "";
  var tag = String(d.tag || "");
  if (!action && (tag === "baseset" || tag === "setting")) action = idn.rawId;
  var titleHint = String(d.title || d.name || "") + " " + String(d.remark || "") + " " + String(d.subtitle || "");
  var cardPan = tbPanActionTarget(action, titleHint);
  if (cardPan && (action || /设置|Cookie|登录|授权/i.test(titleHint))) {
    if (!idn.siteSource) { if (typeof openPanQrLoginModal === "function") openPanQrLoginModal(cardPan.pan, {}); return true; }
    var pCtx = await tbSiteContext(idn.linkId, idn.siteIdx).catch(function () { return null; });
    if (cardPan.clear || !action) {
      if (cardPan.clear) { await tbRunSpiderAction(pCtx || {}, action || idn.rawId, d); return true; }
    }
    if (typeof openPanQrLoginModal === "function" && (cardPan.clear || /设置|Cookie|登录|授权|baseset|0|quark|uc|baidu|ali|123|guangya|bili/i.test(action + titleHint))) {
      if (cardPan.clear) {
        await panQrNative({ op: "clear", pan: cardPan.pan });
        toast("已清除该网盘 Cookie");
        Events.fire("tvboxRefreshList", {});
      }
      openPanQrLoginModal(cardPan.pan, { site: pCtx, action: action });
      return true;
    }
  }
  var tag0 = String(d.tag || ""), act0 = String(d.action || ""), raw0 = String(d.id || d.vod_id || d.sourceId || "");
  if (tag0 === "search" || d.search === true || /^msearch:/i.test(raw0) || /^msearch:/i.test(act0) || /^search[:：]/i.test(act0) || (!act0 && /^(搜索|搜片|查找|search)$/i.test(String(d.title || d.name || "").trim()))) {
    var kw0 = String(d.searchKey || d.keyword || d.query || "").trim() || raw0.replace(/^msearch:/i, "").replace(/^search[:：]/i, "").trim();
    if (kw0 === "搜索") kw0 = "";
    Router.push("search", { query: kw0 || undefined });
    return true;
  }
  /* 1) action 非空 -> 直接执行插件 action（网盘 Cookie/扫码登录等原生弹窗） */
  if (action) {
    if (!idn.siteSource) { toast("该操作卡片缺少所属子源"); return true; }
    var sCtx = await tbSiteContext(idn.linkId, idn.siteIdx).catch(function () { return null; });
    if (!sCtx) { toast("插件站点未就绪，请稍后重试"); return true; }
    await tbRunSpiderAction(sCtx, action, d);
    return true;
  }
  /* 2) tag == "folder" -> 分类下钻列表（不是影视详情页） */
  if (tag === "folder") {
    if (!idn.siteSource) { toast("无法定位该目录所属子源"); return true; }
    Router.push("folder", { source: idn.siteSource, folderId: idn.rawId, title: d.title || d.name || "分类列表" });
    return true;
  }
  /* 3) 非仅搜索源（indexs != 1）且 id 不以 msearch: 开头 -> 影视详情页 */
  var flags = idn.linkId && idn.siteIdx >= 0 ? TvBox.siteFlagsSync(idn.linkId, idn.siteIdx) : { indexs: 0 };
  var isSearchOnly = !idn.siteSource || flags.indexs === 1;
  var hasOpenable = !!idn.rawId && idn.rawId.indexOf("msearch:") !== 0;
  if (!isSearchOnly && hasOpenable) {
    var pubId = idn.siteSource === source ? idn.rawId : idn.rawId;
    if (TvBox.isLinkSource(source) && idn.siteSource) {
      /* 进入详情页统一使用具体子源 id，保证播放解析缓存键一致 */
      Router.push("detail", { source: idn.siteSource, sourceId: idn.rawId, drama: Object.assign({}, d, { id: idn.siteSource + ":" + idn.rawId, sourceId: idn.rawId }), title: d.title || d.name || "" });
    } else {
      var plain = idn.rawId;
      Router.push("detail", { source: idn.siteSource || source, sourceId: plain, drama: Object.assign({}, d, { id: (idn.siteSource || source) + ":" + plain, sourceId: plain }), title: d.title || d.name || "" });
    }
    return true;
  }
  /* 4) 其余（indexs==1 豆瓣推荐、vod_id 以 msearch: 开头等） -> 跳转搜索页并自动搜索片名 */
  var kw = String(d.title || d.name || idn.rawId || "").trim();
  if (!kw) { toast("暂无可搜索的影视名称"); return true; }
  var sSource = idn.siteSource || "";
  if (sSource && flags.searchable === false) sSource = "";
  Router.push("search", { query: kw, source: sSource || undefined });
  return true;
}
TvBox.openCard = tbOpenCard;
window.tbOpenCard = tbOpenCard;


/* ================= Host Liquid-Glass QR Login Modal (never uses plugin AlertDialog) ================= */
var PanQrMetaUi = {
  quark: { title: "夸克网盘", app: "夸克浏览器 / 夸克APP", ph: "kps=...; sign=...（可直接粘贴整段 Cookie）", supportsQr: true },
  uc: { title: "UC网盘", app: "UC浏览器", ph: "kps=...; sign=...", supportsQr: true },
  baidu: { title: "百度网盘", app: "百度网盘APP", ph: "BDUSS=...; STOKEN=...（或只粘贴纯 BDUSS 值）", supportsQr: true },
  bili: { title: "哔哩哔哩", app: "哔哩哔哩APP", ph: "SESSDATA=...; bili_jct=...; DedeUserID=...", supportsQr: true },
  guangya: { title: "光鸭云盘", app: "光鸭云盘APP", ph: "粘贴光鸭云盘 Cookie / Token", supportsQr: false },
  ali: { title: "阿里云盘", app: "阿里云盘APP", ph: "粘贴 refresh_token（可带 token= 前缀）", supportsQr: false },
  pan123: { title: "123云盘", app: "123云盘APP", ph: "粘贴 123云盘 Cookie / Token", supportsQr: false }
};
function panLocalCookie(pan) { try { return localStorage.getItem("umovie_pan_cookie_" + pan) || ""; } catch (_) { return ""; } }
async function panQrNative(body) {
  try {
    return await __tvboxNativeCall("tvbox.panLogin", body);
  } catch (e) {
    var op = String(body && body.op || "");
    var pan = String(body && body.pan || "quark").toLowerCase();
    if (op === "save") {
      var val = String(body.cookie || "").trim();
      if (val.length < 4) throw e;
      try { localStorage.setItem("umovie_pan_cookie_" + pan, val); } catch (_) {}
      try { Settings.set("panCookieLocal:" + pan, val); } catch (_) {}
      return { ok: true, saved: true, local: true };
    }
    if (op === "clear") {
      try { localStorage.removeItem("umovie_pan_cookie_" + pan); } catch (_) {}
      try { Settings.set("panCookieLocal:" + pan, ""); } catch (_) {}
      return { ok: true, cleared: true };
    }
    if (op === "status") {
      var saved = panLocalCookie(pan) || String(Settings.get("panCookieLocal:" + pan, "") || "");
      var obj = { configured: saved.length >= 4, preview: saved ? (saved.slice(0, 10) + "…" + saved.slice(-4)) : "" };
      var pans = {}; pans[pan] = obj;
      return { pans: pans };
    }
    if (op === "cancel" || op === "poll") return { status: "error", message: "当前平台不支持插件扫码会话" };
    throw e;
  }
}
var PAN_AUTH_URLS = {
  quark: "https://pan.quark.cn/",
  uc: "https://drive.uc.cn/",
  baidu: "https://pan.baidu.com/wap/home",
  bili: "https://passport.bilibili.com/login",
  ali: "https://www.alipan.com/drive/home",
  guangya: "https://www.guangyapan.com/",
  pan123: "https://www.123pan.com/"
};

function dismissNoticeModals() {
  try {
    var root = document.getElementById("overlay-root"); if (!root) return;
    Array.prototype.slice.call(root.querySelectorAll(".sheet, .ymv3-panel, [class*='modal'], [class*='dialog']")).forEach(function (pn) {
      var tx = pn.textContent || "";
      if (tx.indexOf("软件公告") >= 0 && tx.indexOf("网盘账号与 Cookie") < 0) {
        var btns = pn.querySelectorAll("button");
        for (var i = 0; i < btns.length; i++) { var bt = (btns[i].textContent || "").trim(); if (/^(我知道了|关闭|×|✕)$/.test(bt)) { btns[i].click(); return; } }
      }
    });
  } catch (_) {}
}
function promotePanSheet(sh) {
  dismissNoticeModals();
  try {
    var ov = document.getElementById("overlay-root");
    if (sh && sh.root && ov) {
      var mask = sh.root.previousElementSibling;
      if (mask && mask !== ov && /mask|backdrop/i.test(String(mask.className || ""))) { mask.style.zIndex = "99990"; ov.appendChild(mask); }
      sh.root.style.zIndex = "99991";
      ov.appendChild(sh.root);
    }
  } catch (_) {}
  var gTimer = setInterval(dismissNoticeModals, 800);
  return function stopGuard() { clearInterval(gTimer); };
}
async function openPanQrLoginModal(panKey, opts) {
  opts = opts || {};
  var curPan = String(panKey || "quark").toLowerCase();
  if (!PanQrMetaUi[curPan]) curPan = "quark";
  var body = el('<div class="pan-auth-v2"></div>');
  var sh = sheet({ title: "网盘账号与 Cookie 登录", body: body, center: true, unanchored: true, wide: true });
  var stopGuard = promotePanSheet(sh);
  var sessionId = "", pollTimer = 0, closed = false, autoExBusy = false, lastAutoExAt = 0;
  var tab = "qr"; /* "qr" or "manual" */

  function cleanup() {
    if (closed) return;
    stopGuard();
    closed = true;
    clearInterval(pollTimer); pollTimer = 0;
    if (sessionId) panQrNative({ op: "cancel", sessionId: sessionId }).catch(function () {});
    sessionId = "";
  }
  var origClose = sh.close;
  sh.close = function () { cleanup(); return origClose.apply(sh, arguments); };
  if (typeof MutationObserver === "function") {
    try {
      var mo = new MutationObserver(function () { if (!body.isConnected) { cleanup(); try { mo.disconnect(); } catch (_) {} } });
      mo.observe(document.getElementById("overlay-root") || document.body, { childList: true, subtree: true });
    } catch (_) {}
  }
  var closedWatch = setInterval(function () { if (!body.isConnected) { clearInterval(closedWatch); cleanup(); } }, 700);

  var panKeys = Object.keys(PanQrMetaUi);
  function statusOfAll() {
    return panQrNative({ op: "status" }).then(function (st) { return (st && st.pans) || {}; }).catch(function () { return {}; });
  }

  async function render() {
    var meta = PanQrMetaUi[curPan];
    clearInterval(pollTimer); pollTimer = 0;
    var html = '<div class="pa2-tabs">' + panKeys.map(function (k) {
      var m = PanQrMetaUi[k];
      return '<button type="button" class="pa2-tab' + (k === curPan ? " active" : "") + '" data-pan="' + k + '"><span class="pa2-dot" data-dot="' + k + '"></span>' + esc(m.title.replace("网盘", "").replace("云盘", "云")) + '</button>';
    }).join("") + '</div>' +
    '<div class="pa2-head-row">' +
      '<div><div class="pa2-title">' + esc(meta.title) + '</div><div class="pa2-sub">推荐 APP：' + esc(meta.app) + ' · 登录成功后自动保存并应用到插件解析</div></div>' +
      '<div class="pa2-cur-state" data-f="saved">查询状态中…</div>' +
    '</div>' +
    '<div class="pa2-switch-bar">' +
      '<button type="button" class="pa2-sw' + (tab === "qr" ? " active" : "") + '" data-sw="qr">扫码登录</button>' +
      '<button type="button" class="pa2-sw' + (tab === "manual" ? " active" : "") + '" data-sw="manual">手动输入</button>' +
      '<button type="button" class="pa2-sw-auth" data-f="quickAuth">APP 授权一键登录</button>' +
    '</div>' +
    '<div class="pa2-stage" data-f="stage"></div>' +
    '<div class="pa2-foot">支持夸克 / UC / 百度 / B站 直接扫码；其他网盘点「APP 授权」或「手动输入 → APP 授权」在网页里扫码即自动获取 Cookie。' +
      ' <a href="javascript:void(0)" data-f="allPans" class="pa2-link">查看全部网盘登录状态 ›</a></div>';

    body.innerHTML = html;
    var $q = function (n) { return body.querySelector('[data-f="' + n + '"]'); };

    body.querySelectorAll(".pa2-tab").forEach(function (btn) {
      btn.onclick = function () { curPan = btn.getAttribute("data-pan"); tab = "qr"; render(); };
    });
    body.querySelectorAll("[data-sw]").forEach(function (btn) {
      btn.onclick = function () { tab = btn.getAttribute("data-sw"); render(); };
    });
    body.querySelectorAll('[data-f="quickAuth"]').forEach(function (b) { b.onclick = function () { launchAppAuth(curPan); }; });
    body.querySelector('[data-f="allPans"]').onclick = function () { openPanCenterModal(opts); };

    statusOfAll().then(function (all) {
      if (closed || !body.isConnected) return;
      for (var k in all) {
        var dot = body.querySelector('[data-dot="' + k + '"]');
        if (dot) dot.className = "pa2-dot " + (all[k].configured ? "is-on" : "is-off");
      }
      var me = all[curPan];
      var sv = $q("saved");
      if (sv && me) { sv.textContent = me.configured ? ("✓ 已登录 · " + me.preview) : "未登录 / 未配置 Cookie"; sv.className = "pa2-cur-state " + (me.configured ? "is-ok" : "is-off"); }
    });

    var stage = $q("stage");
    if (tab === "qr") {
      stage.innerHTML = '<div class="pa2-qr-card">' +
        '<div class="pa2-qr-left">' +
          '<div class="pa2-qr-box"><div class="pa2-qr-loading" data-f="qloading">正在获取官方登录二维码…</div><img class="pa2-qr-img" data-f="qrimg" alt="登录二维码" style="display:none"/><div class="pa2-qr-mask" data-f="qrMask" style="display:none"><div data-f="maskTxt">二维码已失效</div><button type="button" class="btn btn-primary btn-sm" data-f="maskRefresh">点击刷新</button></div></div>' +
          '<div class="pa2-qr-badge is-waiting" data-f="badge">准备中…</div>' +
        '</div>' +
        '<div class="pa2-qr-right">' +
          '<div class="pa2-qr-step-t">扫码步骤</div>' +
          '<div class="pa2-qr-steps">1. 手机打开 <b>' + esc(meta.app) + '</b><br/>2. 扫描左侧二维码并在手机上点击确认登录<br/>3. 显示「登录成功」后将自动返回并继续播放</div>' +
          '<div class="pa2-qr-hint" data-f="hint">' + (meta.supportsQr ? "请使用" + esc(meta.app) + "扫码" : "该网盘推荐点击下方「APP 授权」使用官方网页扫码登录，登录后 Cookie 自动回传保存") + '</div>' +
          '<div class="pa2-qr-btns">' +
            (meta.supportsQr ? '<button type="button" class="btn btn-primary" data-f="refresh">刷新二维码</button>' : '<button type="button" class="btn btn-primary" data-f="webAuthBtn">APP 授权一键登录</button>') +
            '<button type="button" class="btn pa2-manual-link" data-f="toManual">手动输入 Cookie ›</button>' +
          '</div>' +
          '<div style="margin-top:10px"><button type="button" class="btn btn-sm" data-f="webSync" style="width:100%">网页授权同步 Cookie ›（APP 授权后点此自动抓取）</button></div>' +
        '</div></div>';
      $q("toManual").onclick = function () { tab = "manual"; render(); };
      $q("webSync").onclick = function () { runAppAuth(curPan); };
      if ($q("webAuthBtn")) $q("webAuthBtn").onclick = function () { launchAppAuth(curPan); };
      if ($q("refresh")) $q("refresh").onclick = function () { beginQr($q); };
      if ($q("maskRefresh")) $q("maskRefresh").onclick = function () { beginQr($q); };
      if (meta.supportsQr) beginQr($q);
      else {
        $q("qloading").innerHTML = "正在生成官方登录二维码…";
        $q("badge").textContent = "官方网页登录";
        var stageEl = $q("stage");
        if (stageEl && !stageEl.querySelector(".pa2-webauth-top")) {
          var wbtn = document.createElement("button");
          wbtn.type = "button"; wbtn.className = "btn btn-primary btn-block pa2-webauth-top";
          wbtn.style.cssText = "width:100%;margin:0 0 14px 0;height:42px;border-radius:12px;font-weight:700;font-size:14px";
          wbtn.textContent = "网页授权登录（登录后自动同步 Cookie）";
          wbtn.onclick = function () { runAppAuth(curPan); };
          stageEl.insertBefore(wbtn, stageEl.firstChild);
        }
        var fbMap = { quark: "https://pan.quark.cn/", uc: "https://drive.uc.cn/", baidu: "https://pan.baidu.com/", ali: "https://www.alipan.com/", pan123: "https://www.123pan.com/", guangya: "https://www.guangyapan.com/", bili: "https://passport.bilibili.com/login" }; var qrTextUrl = (typeof PAN_AUTH_URLS !== "undefined" && PAN_AUTH_URLS[curPan] ? PAN_AUTH_URLS[curPan] : "") || fbMap[curPan] || meta.authUrl || "https://www.alipan.com/";
        panQrNative({ op: "makeQr", text: qrTextUrl }).then(function (r) {
          if (closed || !r || !r.qrDataUrl) return;
          if ($q("qloading")) $q("qloading").style.display = "none";
          if ($q("qrimg")) { $q("qrimg").src = r.qrDataUrl; $q("qrimg").style.display = "block"; }
          if ($q("hint")) $q("hint").textContent = "可用对应 APP 扫码打开官方登录页，或点上方「网页授权登录」在网页里登录后自动同步 Cookie。";
        }).catch(function () { $q("qloading").innerHTML = "点击右侧 APP 授权一键登录"; });
      }
    } else {
      stage.innerHTML = '<div class="pa2-manual-card">' +
        '<div class="pa2-manual-head"><div class="pa2-manual-title">手动输入 ' + esc(meta.title) + ' Cookie</div><button type="button" class="btn btn-sm pa2-back-qr" data-f="toQr">返回扫码二维码</button></div>' +
        '<textarea class="pa2-textarea" data-f="cookieInput" rows="4" placeholder="' + esc(meta.ph) + '"></textarea>' +
        '<div class="pa2-app-auth-box">' +
          '<div><div class="pa2-auth-box-t">没有 Cookie？用「APP 授权」一键获取</div><div class="pa2-auth-box-s">打开官方登录网页（支持网页内 APP 扫码），登录确认后系统自动抓取 Cookie 并保存</div></div>' +
          '<button type="button" class="btn btn-primary" data-f="appAuth">APP 授权</button>' +
        '</div>' +
        '<div class="pa2-manual-btns">' +
          '<button type="button" class="btn btn-primary btn-lg" data-f="save">保存 Cookie</button>' +
          '<button type="button" class="btn" data-f="clear">清除已存 Cookie</button>' +
        '</div></div>';
      $q("toQr").onclick = function () { tab = "qr"; render(); };
      $q("appAuth").onclick = function () { launchAppAuth(curPan); };
      $q("save").onclick = async function () {
        var val = String($q("cookieInput").value || "").trim();
        if (val.length < 4) { toast("请先粘贴 Cookie 内容"); return; }
        $q("save").disabled = true;
        try {
          var sr = await panQrNative({ op: "save", pan: curPan, cookie: val });
          if (sr && sr.saved) {
            toast("已保存 " + meta.title + " Cookie，正在同步插件配置");
            $q("cookieInput").value = "";
            Events.fire("tvboxRefreshList", {});
            Events.fire("accountLoggedIn", { pan: curPan });
            if (typeof opts.onSuccess === "function") { try { opts.onSuccess(); } catch (_) {} }
            setTimeout(function () { try { sh.close(); } catch (_) {} }, 900);
          } else toast((sr && sr.error) || "保存失败");
        } catch (e) { toast("保存失败：" + (e && e.message || e)); }
        $q("save").disabled = false;
      };
      $q("clear").onclick = async function () {
        try {
          await panQrNative({ op: "clear", pan: curPan });
          toast("已清除 " + meta.title + " Cookie");
          render();
          Events.fire("tvboxRefreshList", {});
        } catch (e) { toast("清除失败：" + (e && e.message || e)); }
      };
    }

      var lastQrContent = "";
      async function launchAppAuth(pKey) {
    var isAndroid = /Android/i.test(navigator.userAgent || "") || (window.App && App.platform === "android");
    if (isAndroid && !(window.App && App.platform === "tv")) {
      try {
        toast("正在打开对应网盘 APP 登录授权页…", 1500);
        var authU = lastQrContent || "";
        var r = await __tvboxNativeCall("device.openPanApp", { pan: pKey, authUrl: authU });
        if (r && r.opened) {
          toast("已打开 " + (r.appName || "网盘") + " APP 授权确认页，确认后将自动完成登录", 3200);
          var hints = document.querySelectorAll(".pa2-qr-hint");
          for (var i = 0; i < hints.length; i++) hints[i].textContent = "已跳转至 " + (r.appName || "网盘") + " APP 授权确认页，请点击确认登录；本窗口会自动完成登录回调。";
          var bEl0 = document.querySelector(".pa2-qr-badge");
          if (bEl0 && (pKey === "quark" || pKey === "uc")) { bEl0.textContent = "等待 APP 确认授权…"; bEl0.className = "pa2-qr-badge is-scanned"; }
          // Keep pollTimer running for Quark/UC so APP confirmation auto-completes QR session
          if (pKey === "quark" || pKey === "uc") {
            if (pKey !== curPan) { await runAppAuth(pKey); }
            return;
          }
          // Other apps cannot write cookie back directly; also offer official web dialog capture on return
          return;
        }
        if (r && r.installed === false) toast("未安装对应网盘 APP，已打开官方网页授权");
        else toast("未找到可拉起的网盘 APP，已打开官方网页授权");
      } catch (_) {}
    }
    await runAppAuth(pKey);
  }
  async function runAppAuth(pKey) {
      toast("正在打开官方 APP 授权登录窗口…", 2200);
      if (sessionId) { panQrNative({ op: "cancel", sessionId: sessionId }).catch(function () {}); sessionId = ""; clearInterval(pollTimer); }
      var okAuth = await tbOpenActionWeb(PAN_AUTH_URLS[pKey] || "https://pan.quark.cn/", "", pKey);
      if (okAuth) {
        Events.fire("accountLoggedIn", { pan: pKey });
        if (typeof opts.onSuccess === "function") { try { opts.onSuccess(); } catch (_) {} }
        setTimeout(function () { try { sh.close(); } catch (_) {} }, 700);
      }
    }

    async function beginQr(q) {
      window.__pa2AutoExCnt = 0;
      clearInterval(pollTimer); pollTimer = 0;
      if (sessionId) { panQrNative({ op: "cancel", sessionId: sessionId }).catch(function () {}); sessionId = ""; }
      var bEl = q("badge"), hEl = q("hint"), lEl = q("qloading"), iEl = q("qrimg"), mEl = q("qrMask");
      function completeLogin(qq, msg) {
        if (closed || !qq("badge")) return;
        clearInterval(pollTimer); pollTimer = 0;
        qq("badge").textContent = "✓ 登录成功"; qq("badge").className = "pa2-qr-badge is-ok";
        if (qq("hint")) qq("hint").textContent = msg || "登录成功，Cookie 已自动保存";
        if (qq("qrMask")) { qq("maskTxt").textContent = "登录成功"; qq("qrMask").className = "pa2-qr-mask is-success"; qq("qrMask").style.display = "flex"; }
        toast(meta.title + " 登录成功！Cookie 已写入插件库");
        Events.fire("tvboxRefreshList", {});
        Events.fire("accountLoggedIn", { pan: curPan });
        if (typeof opts.onSuccess === "function") { try { opts.onSuccess(); } catch (_) {} }
        setTimeout(function () { try { sh.close(); } catch (_) {} }, 900);
      }
      async function autoWebExchange(ticket) {
        if (closed || autoExBusy) return;
        if (Date.now() - lastAutoExAt < 30000 || window.__pa2AutoExCnt >= 2) return;
        window.__pa2AutoExCnt = (window.__pa2AutoExCnt || 0) + 1;
        autoExBusy = true; lastAutoExAt = Date.now();
        try {
          var wr = await __tvboxNativeCall("device.panWebExchange", { pan: curPan, serviceTicket: ticket || "" });
          if (!closed && wr && wr.saved) {
            completeLogin(q, "登录成功，Cookie 已通过官方网页自动同步");
          }
        } catch (_) {} finally { autoExBusy = false; }
      }
      if (!bEl || closed) return;
      bEl.textContent = "生成二维码…"; bEl.className = "pa2-qr-badge is-loading";
      if (mEl) mEl.style.display = "none";
      if (lEl) { lEl.style.display = "flex"; lEl.textContent = "正在获取官方登录二维码…"; }
      if (iEl) iEl.style.display = "none";
      try {
        var r = await panQrNative({ op: "start", pan: curPan });
        if (closed || !q("badge")) return;
        if (!r || !r.ok) throw Error((r && r.error) || "二维码生成失败");
        sessionId = r.sessionId || ""; lastQrContent = r.qrContent || "";
        if (r.qrDataUrl) { q("qrimg").src = r.qrDataUrl; q("qrimg").style.display = "block"; }
        if (q("qloading")) q("qloading").style.display = "none";
        q("badge").textContent = "等待扫码"; q("badge").className = "pa2-qr-badge is-waiting";
        q("hint").textContent = r.message || ("请使用" + meta.app + "扫码");
        var scannedAt = 0;
      pollTimer = setInterval(async function () {
          if (closed || !sessionId || !q("badge")) return;
          try {
            var pr = await panQrNative({ op: "poll", sessionId: sessionId });
            if (closed || !pr || !q("badge")) return;
            if (pr.status === "waiting") { q("badge").textContent = "等待扫码"; q("badge").className = "pa2-qr-badge is-waiting"; }
            else if (pr.status === "scanned") {
              var pm = pr.message || "";
              if (!scannedAt) scannedAt = Date.now();
              q("badge").textContent = "已扫码，待手机确认";
              q("badge").className = "pa2-qr-badge is-scanned";
              q("hint").textContent = pm || "请在手机上确认登录";
              var wsBtn = q("webSync");
              if (false && wsBtn) {
                wsBtn.className = "btn btn-primary btn-sm";
                wsBtn.style.width = "100%";
                wsBtn.textContent = "已确认？点此一键网页同步 Cookie ›";
              }
            }
            else if (pr.status === "syncing" || pr.status === "confirmed_pending") {
              q("badge").textContent = "已确认 · 登录中"; q("badge").className = "pa2-qr-badge is-scanned";
              if (q("hint")) q("hint").textContent = pr.message || "手机已确认，正在自动获取登录 Cookie…";
              if (q("qrMask")) { q("maskTxt").textContent = "登录中，请稍候…"; q("qrMask").className = "pa2-qr-mask"; q("qrMask").style.display = "flex"; }
            }
            else if (pr.status === "success") {
              completeLogin(q, pr.message);
            } else if (pr.status === "expired" || pr.status === "error" || pr.status === "notfound") {
              clearInterval(pollTimer); pollTimer = 0;
              q("badge").textContent = pr.status === "expired" ? "二维码已过期" : "需重新登录";
              q("badge").className = "pa2-qr-badge is-expired";
              q("hint").textContent = pr.message || "请点击刷新二维码重新获取";
              if (q("qrMask")) { q("maskTxt").textContent = pr.status === "expired" ? "二维码已过期" : "同步未完成"; q("qrMask").className = "pa2-qr-mask"; q("qrMask").style.display = "flex"; }
            }
          } catch (_) {}
        }, 1200);
      } catch (e) {
        if (closed || !q("badge")) return;
        if (q("qloading")) q("qloading").style.display = "none";
        q("badge").textContent = "二维码生成失败"; q("badge").className = "pa2-qr-badge is-expired";
        q("hint").textContent = String(e && e.message || e) + "（可切换到「手动输入」使用 APP 授权或粘贴 Cookie）";
      }
    }
  }

  await render();
  return sh;
}

async function openPanCenterModal(opts) {
  opts = opts || {};
  var body = el('<div class="pan-center-v2"></div>');
  var sh = sheet({ title: "网盘账号与 Cookie 设置", body: body, center: true, unanchored: true, wide: true });
  var stopGuard = promotePanSheet(sh);
  sh.root && sh.root.addEventListener("DOMNodeRemoved", function () { stopGuard(); });
  async function draw() {
    var all = {};
    try { var st = await panQrNative({ op: "status" }); all = (st && st.pans) || {}; } catch (_) {}
    var descMap = {
      quark: "影视仓 / 网盘原画主力源常用", uc: "UC 网盘资源线路常用",
      baidu: "百度网盘分享资源常用", bili: "B站番剧 / 影视高码率源常用",
      ali: "阿里云盘资源线路", pan123: "123 云盘直链与分享源", guangya: "光鸭云盘资源线路"
    };
    body.innerHTML = '<div class="pc2-intro">为 TVBox 网盘插件统一配置登录凭证。优幕会自动将 Cookie 同步到插件配置文件（.quark 等）、CookieManager 与插件运行实例，保存后播放立即生效。</div>' +
      '<div class="pc2-grid">' + Object.keys(PanQrMetaUi).map(function (k) {
        var m = PanQrMetaUi[k], st = all[k] || {};
        var okS = !!st.configured;
        return '<div class="pc2-card" data-pan="' + k + '">' +
          '<div class="pc2-card-top"><span class="pc2-name">' + esc(m.title) + '</span><span class="pc2-pill ' + (okS ? "is-on" : "is-off") + '">' + (okS ? "已登录" : "未登录") + '</span></div>' +
          '<div class="pc2-desc">' + esc(descMap[k] || m.app) + '</div>' +
          '<div class="pc2-prev">' + (okS ? esc(st.preview || "Cookie 已就绪") : "支持扫码 / APP 授权 / 手动输入") + '</div>' +
          '<div class="pc2-btns"><button type="button" class="btn btn-primary btn-sm" data-go="' + k + '">' + (okS ? "重新登录 / 管理" : "登录 / 扫码") + '</button>' +
          (okS ? '<button type="button" class="btn btn-sm" data-clear="' + k + '">退出清除</button>' : '') + '</div></div>';
      }).join("") + '</div>';
    body.querySelectorAll("[data-go]").forEach(function (b) {
      b.onclick = function () { sh.close(); openPanQrLoginModal(b.getAttribute("data-go"), opts); };
    });
    body.querySelectorAll("[data-clear]").forEach(function (b) {
      b.onclick = async function () {
        try { await panQrNative({ op: "clear", pan: b.getAttribute("data-clear") }); toast("已清除 Cookie"); draw(); } catch (e) { toast("清除失败"); }
      };
    });
  }
  await draw();
  return sh;
}
window.openPanQrLoginModal = openPanQrLoginModal;
window.openPanCenterModal = openPanCenterModal;
TvBox.openPanQrLogin = openPanQrLoginModal;
TvBox.openPanCenter = openPanCenterModal;

/* ================= bridge interception ================= */
var TvBoxBridge = {
  handles: function (method, params) {
    params = params || {};
    if (method.indexOf("source.") === 0 && TvBox.isTvBoxSource(params.source)) {
      return ["source.categories", "source.catalog", "source.search", "source.detail", "source.resolve", "source.cover"].indexOf(method) >= 0;
    }
    if (method === "danmaku.fetch" && TvBox.isTvBoxSource(params.source)) return true;
    if (["modules.enable", "modules.uninstall", "modules.reorder", "modules.edit", "modules.probe", "modules.readFiles", "modules.replaceFiles", "modules.update"].indexOf(method) >= 0 && params.id && TvBox.isTvBoxSource(params.id)) return true;
    return false;
  },
  call: async function (method, params) {
    params = params || {};
    if (method === "source.categories") return tbCategories(params);
    if (method === "source.catalog") return tbCatalog(params);
    if (method === "source.search") return tbSearch(params);
    if (method === "source.detail") return tbDetail(params);
    if (method === "source.resolve") return tbResolve(params);
    if (method === "source.cover") return tbCover(params);
    if (method === "danmaku.fetch") return tbDanmakuFetch(params);
    if (method === "modules.enable") {
      if (params.enabled) {
        if (TvBox.isLinkSource(params.id)) { await TvBox.enableLink(TvBox.linkIdOfModule(params.id), false); return true; }
        var de = TvBoxStore.load();
        if (de.enabled.indexOf(params.id) < 0) { if (de.siteInfo[params.id]) { de.enabled.push(params.id); TvBoxStore.save(); } }
        return true;
      }
      if (TvBox.isLinkSource(params.id)) { TvBox.disableLink(TvBox.linkIdOfModule(params.id)); return true; }
      TvBox.disableSite(params.id); return true;
    }
    if (method === "modules.uninstall") {
      if (TvBox.isLinkSource(params.id)) TvBox.disableLink(TvBox.linkIdOfModule(params.id)); else TvBox.disableSite(params.id);
      return true;
    }
    if (method === "modules.edit") {
      if (TvBox.isLinkSource(params.id)) { TvBox.renameLink(TvBox.linkIdOfModule(params.id), params.name); return true; }
      var d = TvBoxStore.load(); d.displayNames[params.id] = String(params.name || ""); TvBoxStore.save(); return true;
    }
    if (method === "modules.reorder") {
      var d2 = TvBoxStore.load(), ids = Array.isArray(params.ids) ? params.ids : [];
      var order = ids.filter(function (id) { return TvBox.isTvBoxSource(id); });
      var rest = d2.enabled.filter(function (id) { return order.indexOf(id) < 0; });
      d2.enabled = order.concat(rest); TvBoxStore.save(); return true;
    }
    if (method === "modules.probe") {
      var t0 = Date.now();
      var cats = await tbCategories({ source: params.id, force: true });
      var catId = cats && cats.length ? cats[0].id : "";
      var res = await tbCatalog({ source: params.id, page: 1, category: catId, filters: {} });
      return { catalogOk: true, reachable: true, latencyMs: Date.now() - t0, http: 200, catalogMs: Date.now() - t0, catalogCount: (res.items || []).length };
    }
    if (method === "modules.readFiles" || method === "modules.replaceFiles" || method === "modules.update") throw Error("TVBOX 视频源请在“视频源”页面管理");
    return null;
  }
};
call = function (method, params) {
  if (TvBoxBridge.handles(method, params)) return TvBoxBridge.call(method, params);
  if (method === "modules.list") {
    return __tvboxNativeCall(method, params).then(function (list) {
      return TvBox.ensureReady().catch(function () { return []; }).then(function (extra) {
        var out = (Array.isArray(list) ? list : []).map(function (m) { return Object.assign({}, m, { badge: m.badge || "优幕", sourceType: m.sourceType || "youmu" }); });
        var have = new Set(out.map(function (m) { return m.id; }));
        (extra || []).forEach(function (m) { if (!have.has(m.id)) out.push(m); });
        return out;
      });
    }).catch(function (e) {
      var out = TvBox.moduleListSync();
      return out;
    });
  }
  return __tvboxNativeCall(method, params);
};