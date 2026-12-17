package android.content;

import java.util.Map;

/** 最小 SharedPreferences 桩。 */
public class SharedPreferences {
    public String getString(String key, String defValue) { return defValue; }
    public boolean getBoolean(String key, boolean defValue) { return defValue; }
    public int getInt(String key, int defValue) { return defValue; }
    public long getLong(String key, long defValue) { return defValue; }
    public float getFloat(String key, float defValue) { return defValue; }
    public Map<String, ?> getAll() { return java.util.Collections.emptyMap(); }
    public boolean contains(String key) { return false; }
    public Editor edit() { return new Editor(); }
    public static class Editor {
        public Editor putString(String k, String v) { return this; }
        public Editor putBoolean(String k, boolean v) { return this; }
        public Editor putInt(String k, int v) { return this; }
        public Editor putLong(String k, long v) { return this; }
        public Editor putFloat(String k, float v) { return this; }
        public Editor remove(String k) { return this; }
        public Editor clear() { return this; }
        public void apply() {}
        public boolean commit() { return true; }
    }
}