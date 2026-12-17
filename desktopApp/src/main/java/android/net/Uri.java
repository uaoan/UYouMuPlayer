package android.net;

/** Windows(JVM) 端最小 Uri 桩。 */
public class Uri {
    private final String value;
    private Uri(String value) { this.value = value; }
    public static Uri parse(String value) { return new Uri(value); }
    public String getScheme() { int i = value.indexOf(':'); return i > 0 ? value.substring(0, i) : null; }
    public String getHost() { int i = value.indexOf("://"); if (i < 0) return null; String s = value.substring(i + 3); int j = s.indexOf('/'); return j >= 0 ? s.substring(0, j) : s; }
    public String getPath() { int i = value.indexOf("://"); if (i < 0) return value; String s = value.substring(i + 3); int j = s.indexOf('/'); return j >= 0 ? s.substring(j) : ""; }
    public String getQuery() { int i = value.indexOf('?'); return i >= 0 ? value.substring(i + 1) : null; }
    @Override public String toString() { return value; }
}
