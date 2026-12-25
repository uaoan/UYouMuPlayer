package android.net;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
public class Uri {
    private final String value;
    private final String query;
    private Uri(String value) {
        this.value = value;
        int i = value.indexOf('?');
        String q = i >= 0 ? value.substring(i + 1) : "";
        int hash = q.indexOf('#');
        this.query = hash >= 0 ? q.substring(0, hash) : q;
    }
    public static Uri fromFile(java.io.File file) { return parse("file://" + (file != null ? file.getAbsolutePath() : "")); }
    public static Uri parse(String uriString) { return new Uri(uriString == null ? "" : uriString); }
    public String getScheme() { int i = value.indexOf(':'); return i > 0 ? value.substring(0, i) : null; }
    public String getHost() {
        try { java.net.URI u = java.net.URI.create(value); return u.getHost(); } catch (Exception e) {
            int i = value.indexOf("://"); if (i < 0) return null; String s = value.substring(i + 3); int j = s.indexOf('/'); if (j < 0) j = s.length(); int at = s.lastIndexOf('@'); if (at >= 0 && at < j) s = s.substring(at + 1); return s.substring(0, j).split(":")[0];
        }
    }
    public int getPort() { try { return java.net.URI.create(value).getPort(); } catch (Exception e) { return -1; } }
    public String getPath() {
        try { String p = java.net.URI.create(value).getRawPath(); return p != null ? p : ""; } catch (Exception e) {
            int i = value.indexOf("://"); if (i < 0) return value; String s = value.substring(i + 3); int j = s.indexOf('/'); return j >= 0 ? s.substring(j).split("\\?")[0] : "";
        }
    }
    public String getQuery() { return query.isEmpty() ? null : query; }
    public String getLastPathSegment() { String p = getPath(); if (p == null || p.isEmpty()) return null; String[] seg = p.split("/"); return seg.length > 0 ? seg[seg.length - 1] : null; }
    public String getQueryParameter(String key) {
        if (query.isEmpty()) return null;
        for (String part : query.split("&")) {
            int eq = part.indexOf('=');
            String k = eq >= 0 ? part.substring(0, eq) : part;
            try { k = URLDecoder.decode(k, "UTF-8"); } catch (Exception ignored) {}
            if (k.equals(key)) { String v = eq >= 0 ? part.substring(eq + 1) : ""; try { return URLDecoder.decode(v, "UTF-8"); } catch (Exception e) { return v; } }
        }
        return null;
    }
    public String getEncodedQuery() { return getQuery(); }
    public String getAuthority() { try { return java.net.URI.create(value).getAuthority(); } catch (Exception e) { return null; } }
    public static String encode(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20"); }
    public static String decode(String s) { try { return URLDecoder.decode(s, "UTF-8"); } catch (Exception e) { return s; } }
    public static String encode(String s, String allow) { return encode(s); }
    public static Builder builder() { return new Builder(); }
    public Builder buildUpon() { return new Builder().path(value.substring(0, value.indexOf('?') >= 0 ? value.indexOf('?') : value.length())); }
    @Override public String toString() { return value; }
    public static class Builder {
        private final StringBuilder sb = new StringBuilder(); private String scheme, authority; private boolean hasQ = false;
        public Builder scheme(String s) { scheme = s; return this; }
        public Builder authority(String a) { authority = a; return this; }
        public Builder encodedPath(String p) { sb.setLength(0); sb.append(p); return this; }
        public Builder path(String p) { sb.setLength(0); sb.append(p); return this; }
        public Builder appendPath(String p) { if (sb.length() == 0 || sb.charAt(sb.length()-1) != '/') sb.append('/'); sb.append(p); return this; }
        public Builder appendQueryParameter(String key, String value) { sb.append(hasQ ? '&' : '?').append(encode(key)).append('=').append(value == null ? "" : encode(value)); hasQ = true; return this; }
        public Builder clearQuery() { int i = sb.indexOf("?"); if (i >= 0) sb.setLength(i); hasQ = false; return this; }
        public Builder fragment(String f) { return this; }
        public Uri build() { String prefix = (scheme != null ? scheme + "://" : "") + (authority != null ? authority : ""); return Uri.parse(prefix + sb); }
    }
}