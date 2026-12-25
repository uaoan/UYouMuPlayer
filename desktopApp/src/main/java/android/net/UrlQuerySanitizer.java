package android.net;
import java.util.HashMap;
import java.util.Map;
public class UrlQuerySanitizer {
    private final Map<String, String> params = new HashMap<>();
    public UrlQuerySanitizer() {}
    public UrlQuerySanitizer(String url) { parseUrl(url); }
    public void parseUrl(String url) {
        if (url == null) return;
        int q = url.indexOf('?');
        String s = q >= 0 ? url.substring(q + 1) : url;
        for (String part : s.split("&")) { int i = part.indexOf('='); String k = i >= 0 ? part.substring(0, i) : part; String v = i >= 0 ? part.substring(i + 1) : ""; try { k = java.net.URLDecoder.decode(k, "UTF-8"); v = java.net.URLDecoder.decode(v, "UTF-8"); } catch (Exception ignored) {} params.put(k, v); }
    }
    public void registerUnknownParameter(String key) {}
    public String getParameter(String param) { return params.get(param); }
    public Map<String, String> getParameterMap() { return params; }
}