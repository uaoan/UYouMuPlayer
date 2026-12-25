// host shim: wraps __native(op, argsJson) into the module host API.
var host = (function () {
    var B64CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var B64LOOKUP = {};
    for (var i = 0; i < B64CHARS.length; i++) B64LOOKUP[B64CHARS.charAt(i)] = i;

    function b64encode(bytes) {
        var out = [];
        var n = bytes.length;
        for (var i = 0; i < n; i += 3) {
            var b0 = bytes[i];
            var b1 = i + 1 < n ? bytes[i + 1] : 0;
            var b2 = i + 2 < n ? bytes[i + 2] : 0;
            out.push(B64CHARS.charAt(b0 >> 2));
            out.push(B64CHARS.charAt(((b0 & 3) << 4) | (b1 >> 4)));
            out.push(i + 1 < n ? B64CHARS.charAt(((b1 & 15) << 2) | (b2 >> 6)) : "=");
            out.push(i + 2 < n ? B64CHARS.charAt(b2 & 63) : "=");
        }
        return out.join("");
    }

    function b64decode(text) {
        var clean = String(text).replace(/[^A-Za-z0-9+/]/g, "");
        var n = clean.length;
        var size = Math.floor(n * 3 / 4);
        var out = new Uint8Array(size);
        var p = 0;
        for (var i = 0; i < n; i += 4) {
            var c0 = B64LOOKUP[clean.charAt(i)] || 0;
            var c1 = B64LOOKUP[clean.charAt(i + 1)] || 0;
            var c2 = B64LOOKUP[clean.charAt(i + 2)] || 0;
            var c3 = B64LOOKUP[clean.charAt(i + 3)] || 0;
            if (p < size) out[p++] = (c0 << 2) | (c1 >> 4);
            if (p < size) out[p++] = ((c1 & 15) << 4) | (c2 >> 2);
            if (p < size) out[p++] = ((c2 & 3) << 6) | c3;
        }
        return out;
    }

    function utf8Bytes(text) {
        var out = [];
        text = String(text);
        for (var i = 0; i < text.length; i++) {
            var code = text.charCodeAt(i);
            if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length) {
                var next = text.charCodeAt(i + 1);
                if (next >= 0xDC00 && next <= 0xDFFF) {
                    code = (code - 0xD800) * 0x400 + (next - 0xDC00) + 0x10000;
                    i++;
                }
            }
            if (code < 0x80) out.push(code);
            else if (code < 0x800) out.push(0xC0 | (code >> 6), 0x80 | (code & 63));
            else if (code < 0x10000) out.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
            else out.push(0xF0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
        }
        return new Uint8Array(out);
    }

    function isBytes(v) {
        return v instanceof Uint8Array || (typeof Uint8Array !== "undefined" && v && v.buffer instanceof ArrayBuffer);
    }

    function byteArg(v) {
        if (v == null) return { __bytes: "" };
        if (typeof v === "string") return { __bytes: b64encode(utf8Bytes(v)) };
        if (isBytes(v)) return { __bytes: b64encode(new Uint8Array(v.buffer || v, v.byteOffset || 0, v.length)) };
        if (Array.isArray(v)) return { __bytes: b64encode(new Uint8Array(v)) };
        return { __bytes: "" };
    }

    function call(op, args) {
        var raw = __native(op, JSON.stringify(args || []));
        var result = JSON.parse(raw);
        if (result && result.__error) {
            var e = new Error(result.message || "宿主调用失败");
            var keys = ["status", "body", "blocked", "backoff", "oversized", "loginRequired"];
            for (var i = 0; i < keys.length; i++) {
                if (result[keys[i]] !== undefined) e[keys[i]] = result[keys[i]];
            }
            throw e;
        }
        return result;
    }

    function byteCall(op, args) {
        var r = call(op, args);
        if (r && r.__bytes !== undefined) return b64decode(r.__bytes);
        return r;
    }

    function prepRequest(req) {
        var out = {};
        for (var k in req) if (Object.prototype.hasOwnProperty.call(req, k)) out[k] = req[k];
        if (out.body != null && (isBytes(out.body) || Array.isArray(out.body))) out.body = byteArg(out.body);
        return out;
    }

    function fixFetchResult(r) {
        if (r && r.body && r.body.__bytes !== undefined) r.body = b64decode(r.body.__bytes);
        return r;
    }

    var api = {
        source: __sourceId,
        dramaId: function (sourceId) { return __sourceId + ":" + sourceId; },
        chapterId: function (sourceId, key) { return __sourceId + ":" + sourceId + ":" + key; },
        fetch: function (req) { return fixFetchResult(call("fetch", [prepRequest(req)])); },
        fetchText: function (req) { return fixFetchResult(call("fetchText", [prepRequest(req)])); },
        fetchPlaylist: function (req) { return call("fetchPlaylist", [prepRequest(req)]); },
        resolveRedirects: function (urls) { return call("resolveRedirects", [urls || []]); },
        reserve: function (req) { return call("reserve", [req || {}]); },
        retries: function () { return call("retries", []); },
        maxPages: function () { return call("maxPages", []); },
        sleep: function (ms) { call("sleep", [ms]); },
        preferredSite: function () { return call("preferredSite", []); },
        prepareWebMedia: function (media, sourceName) { return call("prepareWebMedia", [media || {}, sourceName || ""]); },
        finishMedia: function (media) { call("finishMedia", [media || {}]); },
        catalogContext: function () { return call("catalogContext", []); },
        isKnown: function (id) { return call("isKnown", [id]); },
        reportProgress: function (items) { call("reportProgress", [items || []]); },
        loadState: function (name) { return call("loadState", [name]); },
        saveState: function (name, value) { call("saveState", [name, String(value)]); },
        cacheGet: function (key) { return call("cacheGet", [key]); },
        cacheSet: function (key, value, ttlMs) { call("cacheSet", [key, value === undefined ? null : value, ttlMs || 0]); },
        exclusive: function (fn) {
            call("lock", []);
            try { return fn(); } finally { call("unlock", []); }
        },
        log: function (message) { call("log", [String(message)]); },
        parseUrl: function (raw) { return call("parseUrl", [String(raw)]); },
        resolveUrl: function (base, ref) { return call("resolveUrl", [String(base), String(ref)]); },
        parseHtml: function (text) { return call("parseHtml", [String(text)]); },
        preserveIntegers: function (text) { return call("preserveIntegers", [String(text)]); },
        utf8Encode: function (text) { return byteCall("utf8Encode", [String(text)]); },
        utf8Decode: function (data) { return call("utf8Decode", [byteArg(data)]); },
        hexEncode: function (data) { return call("hexEncode", [byteArg(data)]); },
        hexDecode: function (text) { return byteCall("hexDecode", [String(text)]); },
        base64Encode: function (data) { return call("base64Encode", [byteArg(data)]); },
        base64Decode: function (text) { return byteCall("base64Decode", [String(text)]); },
        md5: function (data) { return byteCall("md5", [byteArg(data)]); },
        sha256: function (data) { return byteCall("sha256", [byteArg(data)]); },
        sha512: function (data) { return byteCall("sha512", [byteArg(data)]); },
        randomBytes: function (n) { return byteCall("randomBytes", [n]); },
        aesCbcEncrypt: function (key, iv, data) { return byteCall("aesCbcEncrypt", [byteArg(key), byteArg(iv), byteArg(data)]); },
        aesCbcDecrypt: function (key, iv, data) { return byteCall("aesCbcDecrypt", [byteArg(key), byteArg(iv), byteArg(data)]); },
        aesGcmSeal: function (key, nonce, plain, aad) { return byteCall("aesGcmSeal", [byteArg(key), byteArg(nonce), byteArg(plain), aad == null ? null : byteArg(aad)]); },
        aesGcmOpen: function (key, nonce, sealed, aad) { return byteCall("aesGcmOpen", [byteArg(key), byteArg(nonce), byteArg(sealed), aad == null ? null : byteArg(aad)]); },
        ecdhP256KeyPair: function () {
            var r = call("ecdhP256KeyPair", []);
            return { privateKey: b64decode(r.privateKey.__bytes), publicKey: b64decode(r.publicKey.__bytes) };
        },
        ecdhP256: function (priv, pub) { return byteCall("ecdhP256", [byteArg(priv), byteArg(pub)]); },
        hkdfSha256: function (secret, salt, info, length) { return byteCall("hkdfSha256", [byteArg(secret), byteArg(salt), byteArg(info), length]); },
        gzip: function (data) { return byteCall("gzip", [byteArg(data)]); },
        gunzip: function (data) { return byteCall("gunzip", [byteArg(data)]); },
        youmuBridgeInfo: function () { return call("youmuBridgeInfo", []); }
    };
    return api;
})();

var console = {
    log: function () { host.log(Array.prototype.join.call(arguments, " ")); },
    warn: function () { host.log(Array.prototype.join.call(arguments, " ")); },
    error: function () { host.log(Array.prototype.join.call(arguments, " ")); }
};