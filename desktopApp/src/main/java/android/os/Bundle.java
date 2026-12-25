package android.os;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
public class Bundle {
    private final Map<String, Object> map = new HashMap<>();
    public Bundle() {}
    public Bundle(Bundle b) { if (b != null) map.putAll(b.map); }
    public void putAll(Bundle b) { if (b != null) map.putAll(b.map); }
    public boolean isEmpty() { return map.isEmpty(); }
    public int size() { return map.size(); }
    public Set<String> keySet() { return map.keySet(); }
    public boolean containsKey(String key) { return map.containsKey(key); }
    public void remove(String key) { map.remove(key); }
    public void clear() { map.clear(); }
    public void putString(String key, String value) { map.put(key, value); }
    public String getString(String key) { Object v = map.get(key); return v == null ? null : v.toString(); }
    public String getString(String key, String defaultValue) { String v = getString(key); return v != null ? v : defaultValue; }
    public void putCharSequence(String key, CharSequence value) { map.put(key, value); }
    public CharSequence getCharSequence(String key) { Object v = map.get(key); return v == null ? null : v.toString(); }
    public void putInt(String key, int value) { map.put(key, value); }
    public int getInt(String key) { return getInt(key, 0); }
    public int getInt(String key, int defaultValue) { Object v = map.get(key); return v instanceof Number ? ((Number) v).intValue() : defaultValue; }
    public void putLong(String key, long value) { map.put(key, value); }
    public long getLong(String key) { return getLong(key, 0L); }
    public long getLong(String key, long defaultValue) { Object v = map.get(key); return v instanceof Number ? ((Number) v).longValue() : defaultValue; }
    public void putBoolean(String key, boolean value) { map.put(key, value); }
    public boolean getBoolean(String key) { return getBoolean(key, false); }
    public boolean getBoolean(String key, boolean defaultValue) { Object v = map.get(key); return v instanceof Boolean ? (Boolean) v : defaultValue; }
    public void putStringArrayList(String key, ArrayList<String> value) { map.put(key, value); }
    @SuppressWarnings("unchecked") public ArrayList<String> getStringArrayList(String key) { Object v = map.get(key); return v instanceof ArrayList ? (ArrayList<String>) v : null; }
    @Override public String toString() { return map.toString(); }
}