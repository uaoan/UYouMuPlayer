package android.webkit;

import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.text.SimpleDateFormat;
import java.util.*;
import org.json.JSONObject;

public class CookieManager {
    private static CookieManager sInstance;
    private final Map<String, JSONObject> store = new HashMap<>();
    private boolean loaded = false;

    public interface ValueCallback<T> { void onReceiveValue(T value); }

    private File cookieFile() {
        String base = System.getProperty("umovie.tvbox.files");
        if (base == null || base.isEmpty()) {
            base = System.getProperty("java.io.tmpdir") + File.separator + "umovie-tvbox-files";
        }
        return new File(base, "cookies.json");
    }

    private synchronized void ensureLoaded() {
        if (loaded) return;
        loaded = true;
        File f = cookieFile();
        if (f.isFile()) {
            try {
                String s = new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
                JSONObject root = new JSONObject(s);
                Iterator<String> it = root.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    JSONObject o = root.optJSONObject(k);
                    if (o != null) store.put(k, o);
                }
            } catch (Throwable ignored) {}
        }
    }

    private synchronized void persist() {
        try {
            File f = cookieFile();
            if (f.getParentFile() != null) f.getParentFile().mkdirs();
            JSONObject root = new JSONObject();
            synchronized (store) { for (Map.Entry<String, JSONObject> e : store.entrySet()) root.put(e.getKey(), e.getValue()); }
            File tmp = new File(f.getPath() + ".tmp");
            Files.write(tmp.toPath(), root.toString().getBytes(StandardCharsets.UTF_8));
            try {
                Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (Throwable t) {
                try { Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING); } catch (Throwable ignored) {}
            }
        } catch (Throwable ignored) {}
    }

    private static String normDomain(String d) {
        if (d == null) return "";
        d = d.trim().toLowerCase(Locale.ROOT);
        while (d.startsWith(".")) d = d.substring(1);
        return d;
    }

    private static long parseExpires(String s) {
        if (s == null || s.isEmpty()) return -1L;
        String[] fmts = {"EEE, dd MMM yyyy HH:mm:ss zzz", "EEE, dd-MMM-yyyy HH:mm:ss zzz", "EEE MMM dd HH:mm:ss zzz yyyy"};
        for (String fmt : fmts) {
            try { return new SimpleDateFormat(fmt, Locale.US).parse(s).getTime(); } catch (Throwable ignored) {}
        }
        return -1L;
    }

    public static synchronized CookieManager getInstance() {
        if (sInstance == null) sInstance = new CookieManager();
        return sInstance;
    }

    public boolean acceptCookie() { return true; }
    public void setAcceptCookie(boolean accept) {}
    public void setAcceptFileSchemeCookies(boolean accept) {}
    public boolean acceptFileSchemeCookies() { return true; }

    public void setCookie(String url, String value) {
        if (url == null || value == null) return;
        String host = "";
        try { host = new URL(url.startsWith("http") ? url : "https://" + url).getHost(); } catch (Throwable t) { return; }
        if (host.isEmpty()) return;
        String[] parts = value.split(";");
        String first = parts[0].trim();
        int eq = first.indexOf('=');
        if (eq <= 0) return;
        String name = first.substring(0, eq).trim();
        String val = first.substring(eq + 1).trim();
        if (name.isEmpty()) return;
        String domain = host.toLowerCase(Locale.ROOT);
        String path = "/";
        long expires = -1L;
        for (int i = 1; i < parts.length; i++) {
            String attr = parts[i].trim();
            int aeq = attr.indexOf('=');
            String k = (aeq > 0 ? attr.substring(0, aeq) : attr).trim().toLowerCase(Locale.ROOT);
            String v = aeq > 0 ? attr.substring(aeq + 1).trim() : "";
            if (k.equals("domain") && !v.isEmpty()) domain = v;
            else if (k.equals("path") && !v.isEmpty()) path = v;
            else if (k.equals("max-age")) {
                try { expires = System.currentTimeMillis() + Long.parseLong(v) * 1000L; } catch (Throwable ignored) {}
            } else if (k.equals("expires")) {
                long ex = parseExpires(v);
                if (ex > 0) expires = ex;
            }
        }
        String nd = normDomain(domain);
        String key = nd + "|" + path + "|" + name;
        JSONObject o = new JSONObject();
        o.put("name", name).put("value", val).put("domain", domain.toLowerCase(Locale.ROOT)).put("path", path).put("expires", expires);
        o.put("hostOnly", !domain.trim().startsWith("."));
        synchronized (this) {
            ensureLoaded();
            if (val.isEmpty() && (expires == 0L || (expires > 0 && expires < System.currentTimeMillis()))) {
                store.remove(key);
            } else {
                store.put(key, o);
            }
            persist();
        }
    }

    public void setCookie(String url, String value, ValueCallback<Boolean> callback) {
        setCookie(url, value);
        if (callback != null) callback.onReceiveValue(true);
    }

    public String getCookie(String url) { return getCookie(url, true); }

    public synchronized String getCookie(String url, boolean includeHttpOnly) {
        ensureLoaded();
        if (url == null) return null;
        String host, path;
        try {
            URL u = new URL(url.startsWith("http") ? url : "https://" + url);
            host = u.getHost().toLowerCase(Locale.ROOT);
            path = u.getPath() == null || u.getPath().isEmpty() ? "/" : u.getPath();
        } catch (Throwable t) { return null; }
        long now = System.currentTimeMillis();
        List<String> out = new ArrayList<>();
        boolean changed = false;
        for (Iterator<Map.Entry<String, JSONObject>> it = store.entrySet().iterator(); it.hasNext();) {
            Map.Entry<String, JSONObject> en = it.next();
            JSONObject o = en.getValue();
            long exp = o.optLong("expires", -1L);
            if (exp > 0 && exp < now) { it.remove(); changed = true; continue; }
            String cd = normDomain(o.optString("domain"));
            if (cd.isEmpty()) continue;
            boolean domMatch = host.equals(cd) || (!o.optBoolean("hostOnly", false) && host.endsWith("." + cd));
            String cp = o.optString("path", "/");
            if (!path.startsWith(cp)) domMatch = false;
            if (domMatch) out.add(o.optString("name") + "=" + o.optString("value"));
        }
        if (changed) persist();
        return out.isEmpty() ? null : String.join("; ", out);
    }

    public String getAllCookiePairs(String domainSuffix) {
        ensureLoaded();
        String nd = normDomain(domainSuffix);
        Map<String, String> byName = new LinkedHashMap<>();
        long now = System.currentTimeMillis();
        synchronized (this) {
            for (JSONObject o : store.values()) {
                String cd = normDomain(o.optString("domain"));
                long exp = o.optLong("expires", -1L);
                if (exp > 0 && exp < now) continue;
                if (cd.equals(nd) || cd.endsWith("." + nd) || nd.endsWith("." + cd)) {
                    byName.put(o.optString("name"), o.optString("value"));
                }
            }
        }
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : byName.entrySet()) {
            if (sb.length() > 0) sb.append("; ");
            sb.append(e.getKey()).append("=").append(e.getValue());
        }
        return sb.toString();
    }

    public void removeCookie(String url, String name) {
        if (name == null) return;
        String host = "";
        try { host = new URL(url.startsWith("http") ? url : "https://" + url).getHost(); } catch (Throwable ignored) {}
        synchronized (this) {
            ensureLoaded();
            Iterator<Map.Entry<String, JSONObject>> it = store.entrySet().iterator();
            while (it.hasNext()) {
                Map.Entry<String, JSONObject> e = it.next();
                JSONObject o = e.getValue();
                String cd = normDomain(o.optString("domain"));
                if (o.optString("name").equals(name) && (host.isEmpty() || host.equals(cd) || host.endsWith("." + cd))) it.remove();
            }
            persist();
        }
    }

    public void removeDomainCookies(String domainSuffix) {
        String nd = normDomain(domainSuffix);
        synchronized (this) {
            ensureLoaded();
            Iterator<Map.Entry<String, JSONObject>> it = store.entrySet().iterator();
            while (it.hasNext()) {
                String cd = normDomain(it.next().getValue().optString("domain"));
                if (cd.equals(nd) || cd.endsWith("." + nd) || nd.endsWith("." + cd)) it.remove();
            }
            persist();
        }
    }

    public void flush() { synchronized (this) { persist(); } }

    public boolean hasCookies() { synchronized (this) { ensureLoaded(); return !store.isEmpty(); } }

    public void removeAllCookies() {
        synchronized (this) { ensureLoaded(); store.clear(); persist(); }
    }

    public void removeAllCookies(ValueCallback<Boolean> callback) {
        removeAllCookies();
        if (callback != null) callback.onReceiveValue(true);
    }

    public void removeSessionCookies(ValueCallback<Boolean> callback) {
        synchronized (this) {
            ensureLoaded();
            Iterator<Map.Entry<String, JSONObject>> it = store.entrySet().iterator();
            while (it.hasNext()) if (it.next().getValue().optLong("expires", -1L) < 0) it.remove();
            persist();
        }
        if (callback != null) callback.onReceiveValue(true);
    }
}
