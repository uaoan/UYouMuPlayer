package android.content;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.content.res.Resources;
import android.os.Bundle;
import android.os.Looper;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

public class Context {
    public static final int MODE_PRIVATE = 0;
    public static final int MODE_APPEND = 32768;
    public static final int MODE_WORLD_READABLE = 1;
    public static final int MODE_WORLD_WRITEABLE = 2;
    public static final int MODE_ENABLE_WRITE_AHEAD_LOGGING = 8;
    public static final String WIFI_SERVICE = "wifi";
    public static final String HTTP_SERVICE = "http";
    public static final String CONNECTIVITY_SERVICE = "connectivity";
    public static final String ACTIVITY_SERVICE = "activity";
    public static final String WINDOW_SERVICE = "window";
    public static final String LAYOUT_INFLATER_SERVICE = "layout_inflater";
    public static final String NOTIFICATION_SERVICE = "notification";
    public static final String POWER_SERVICE = "power";
    public static final String INPUT_METHOD_SERVICE = "input_method";
    public static final String AUDIO_SERVICE = "audio";
    public static final String SENSOR_SERVICE = "sensor";
    public static final String TELEPHONY_SERVICE = "phone";
    public static final String STORAGE_SERVICE = "storage";
    public static final String PACKAGE_SERVICE = "package";
    public static final String JOB_SCHEDULER_SERVICE = "jobscheduler";
    public static final String USAGE_STATS_SERVICE = "usagestats";
    public static final String DOWNLOAD_SERVICE = "download";
    public static final String CLIPBOARD_SERVICE = "clipboard";

    public Context getApplicationContext() { return ApplicationContextHolder.app != null ? ApplicationContextHolder.app : this; }
    public String getPackageName() { return "com.umovie.app"; }
    public File getFilesDir() { File f = new File(System.getProperty("umovie.tvbox.files", System.getProperty("java.io.tmpdir") + "/umovie-tvbox-files")); f.mkdirs(); return f; }
    public File getNoBackupFilesDir() { return getFilesDir(); }
    public File getCacheDir() { File f = new File(System.getProperty("umovie.tvbox.cache", System.getProperty("java.io.tmpdir") + "/umovie-tvbox-cache")); f.mkdirs(); return f; }
    public File getCodeCacheDir() { return getCacheDir(); }
    public File getDataDir() { return getFilesDir(); }
    public File getExternalFilesDir(String type) { File f = new File(getFilesDir(), "external/" + (type == null ? "" : type)); f.mkdirs(); return f; }
    public File getExternalCacheDir() { return getCacheDir(); }
    public File[] getExternalFilesDirs(String type) { return new File[]{ getExternalFilesDir(type) }; }
    public File getDir(String name, int mode) { File f = new File(getFilesDir(), name); f.mkdirs(); return f; }

    private static final Map<String, android.content.SharedPreferences> PREFS = new HashMap<>();
    public android.content.SharedPreferences getSharedPreferences(String name, int mode) {
        return DiskPrefs.obtain(this, name);
    }
    public Object getSystemService(String name) {
        if (WINDOW_SERVICE.equals(name)) return new android.view.WindowManagerImpl();
        if (CLIPBOARD_SERVICE.equals(name)) return new android.content.ClipboardManager();
        if (WIFI_SERVICE.equals(name)) return new android.net.wifi.WifiManager();
        return null;
    }
    @SuppressWarnings("unchecked")
    public <T> T getSystemService(Class<T> serviceClass) { try { return serviceClass.cast(getSystemService((String) null)); } catch (Throwable t) { return null; } }
    public android.content.res.Resources getResources() { return android.content.res.Resources.getSystem(); }
    public android.content.res.AssetManager getAssets() { return android.content.res.AssetManager.getSystem(); }
    public PackageManager getPackageManager() { return new PackageManager(); }
    public ApplicationInfo getApplicationInfo() { return new ApplicationInfo(); }
    public ContentResolver getContentResolver() { return new ContentResolver(); }
    public Looper getMainLooper() { return Looper.getMainLooper(); }
    public ClassLoader getClassLoader() { return Context.class.getClassLoader(); }
    public String getString(int id) { return ""; }
    public String getString(int id, Object... formatArgs) { return ""; }
    public CharSequence getText(int id) { return ""; }
    public int getColor(int id) { return 0; }
    public int checkPermission(String permission, int pid, int uid) { return 0; }
    public int checkSelfPermission(String permission) { return 0; }
    public void startActivity(Intent intent) {}
    public void startActivityForResult(Intent intent, int requestCode) {}
    public void sendBroadcast(Intent intent) {}
    public ComponentName startService(Intent service) { return null; }
    public ComponentName bindService(Intent service, ServiceConnection conn, int flags) { return null; }
    public boolean unbindService(ServiceConnection conn) { return false; }
    public Intent registerReceiver(BroadcastReceiver receiver, IntentFilter filter) { return null; }
    public Intent registerReceiver(BroadcastReceiver receiver, IntentFilter filter, int flags) { return null; }
    public void unregisterReceiver(BroadcastReceiver receiver) {}
    public OutputStream openFileOutput(String name, int mode) {
        try { return new FileOutputStream(new File(getFilesDir(), name)); } catch (Exception e) { throw new RuntimeException(e); }
    }
    public InputStream openFileInput(String name) {
        try { return new FileInputStream(new File(getFilesDir(), name)); } catch (Exception e) { throw new RuntimeException(e); }
    }
    public boolean deleteFile(String name) { return new File(getFilesDir(), name).delete(); }
    public String[] fileList() { String[] l = getFilesDir().list(); return l == null ? new String[0] : l; }

    public static void openExternalIntent(Intent intent) {
        try {
            if (intent == null) return;
            android.net.Uri data = intent.getData();
            String s = data != null ? data.toString() : "";
            if (s.startsWith("http://") || s.startsWith("https://")) {
                if (java.awt.Desktop.isDesktopSupported() && java.awt.Desktop.getDesktop().isSupported(java.awt.Desktop.Action.BROWSE)) {
                    java.awt.Desktop.getDesktop().browse(new java.net.URI(s));
                }
            }
        } catch (Throwable t) { System.err.println("openExternalIntent error: " + t); }
    }
    public static class ApplicationContextHolder { public static android.app.Application _ref; public static android.app.Application app; }

    static final class DiskPrefs implements SharedPreferences {
        private static final Map<String, DiskPrefs> CACHE = new java.util.concurrent.ConcurrentHashMap<>();
        private final Context ctx;
        private final String name;
        private final Map<String, Object> m = new HashMap<>();
        private final List<OnSharedPreferenceChangeListener> listeners = new ArrayList<>();

        private DiskPrefs(Context ctx, String name) { this.ctx = ctx; this.name = name; loadFromDisk(); }

        static DiskPrefs obtain(Context ctx, String name) {
            String safe = (name == null || name.isEmpty()) ? "default" : name.replaceAll("[^a-zA-Z0-9._-]", "_");
            String key = new File(ctx.getFilesDir(), "shared_prefs/" + safe + ".json").getAbsolutePath();
            return CACHE.computeIfAbsent(key, k -> new DiskPrefs(ctx, safe));
        }

        private File file() { return new File(ctx.getFilesDir(), "shared_prefs/" + name + ".json"); }

        private synchronized void loadFromDisk() {
            try {
                File f = file();
                if (!f.isFile()) return;
                String txt = new String(java.nio.file.Files.readAllBytes(f.toPath()), java.nio.charset.StandardCharsets.UTF_8);
                org.json.JSONObject root = new org.json.JSONObject(txt);
                synchronized (m) {
                    m.clear();
                    java.util.Iterator<String> it = root.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        org.json.JSONObject item = root.optJSONObject(k);
                        if (item == null) continue;
                        String t = item.optString("t", "s");
                        if ("i".equals(t)) m.put(k, item.optInt("v"));
                        else if ("l".equals(t)) m.put(k, item.optLong("v"));
                        else if ("f".equals(t)) m.put(k, (float) item.optDouble("v"));
                        else if ("b".equals(t)) m.put(k, item.optBoolean("v"));
                        else if ("set".equals(t)) {
                            Set<String> st = new HashSet<String>();
                            org.json.JSONArray arr = item.optJSONArray("v");
                            if (arr != null) for (int i = 0; i < arr.length(); i++) st.add(arr.optString(i));
                            m.put(k, st);
                        } else {
                            Object v = item.opt("v");
                            if (v != null) m.put(k, String.valueOf(v));
                        }
                    }
                }
            } catch (Throwable ignored) {}
        }

        private synchronized void saveToDisk() {
            try {
                File f = file();
                if (f.getParentFile() != null) f.getParentFile().mkdirs();
                org.json.JSONObject root = new org.json.JSONObject();
                synchronized (m) {
                    for (Map.Entry<String, Object> e : m.entrySet()) {
                        Object v = e.getValue();
                        org.json.JSONObject item = new org.json.JSONObject();
                        if (v instanceof Integer) item.put("t", "i").put("v", v);
                        else if (v instanceof Long) item.put("t", "l").put("v", v);
                        else if (v instanceof Float) item.put("t", "f").put("v", v);
                        else if (v instanceof Boolean) item.put("t", "b").put("v", v);
                        else if (v instanceof Set) item.put("t", "set").put("v", new org.json.JSONArray((java.util.Collection<?>) v));
                        else item.put("t", "s").put("v", v == null ? "" : String.valueOf(v));
                        root.put(e.getKey(), item);
                    }
                }
                File tmp = new File(f.getPath() + ".tmp");
                java.nio.file.Files.write(tmp.toPath(), root.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
                try {
                    java.nio.file.Files.move(tmp.toPath(), f.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
                } catch (Throwable t) {
                    try { java.nio.file.Files.move(tmp.toPath(), f.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); } catch (Throwable ignored) {}
                }
            } catch (Throwable ignored) {}
        }

        public Map<String, ?> getAll() { loadFromDisk(); synchronized (m) { return new HashMap<String, Object>(m); } }
        public String getString(String key, String defValue) { loadFromDisk(); synchronized (m) { Object v = m.get(key); return v instanceof String ? (String) v : defValue; } }
        public Set<String> getStringSet(String key, Set<String> defValues) { loadFromDisk(); synchronized (m) { Object v = m.get(key); return v instanceof Set ? new HashSet<String>((Set<String>) v) : defValues; } }
        public int getInt(String key, int defValue) { loadFromDisk(); synchronized (m) { Object v = m.get(key); return v instanceof Integer ? (Integer) v : defValue; } }
        public long getLong(String key, long defValue) { loadFromDisk(); synchronized (m) { Object v = m.get(key); return v instanceof Long ? (Long) v : defValue; } }
        public float getFloat(String key, float defValue) { loadFromDisk(); synchronized (m) { Object v = m.get(key); return v instanceof Float ? (Float) v : defValue; } }
        public boolean getBoolean(String key, boolean defValue) { loadFromDisk(); synchronized (m) { Object v = m.get(key); return v instanceof Boolean ? (Boolean) v : defValue; } }
        public boolean contains(String key) { loadFromDisk(); synchronized (m) { return m.containsKey(key); } }
        public void registerOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener l) { if (l != null) listeners.add(l); }
        public void unregisterOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener l) { listeners.remove(l); }
        public Editor edit() { return new E(); }

        class E implements Editor {
            private final Map<String, Object> updates = new HashMap<>();
            private final Set<String> removals = new HashSet<>();
            private boolean clear = false;
            public Editor putString(String key, String value) { updates.put(key, value); return this; }
            public Editor putStringSet(String key, Set<String> values) { updates.put(key, values == null ? null : new HashSet<String>(values)); return this; }
            public Editor putInt(String key, int value) { updates.put(key, value); return this; }
            public Editor putLong(String key, long value) { updates.put(key, value); return this; }
            public Editor putFloat(String key, float value) { updates.put(key, value); return this; }
            public Editor putBoolean(String key, boolean value) { updates.put(key, value); return this; }
            public Editor remove(String key) { removals.add(key); return this; }
            public Editor clear() { clear = true; return this; }
            public boolean commit() {
                final Set<String> changed = new HashSet<>();
                if (clear) { synchronized (m) { m.clear(); } }
                synchronized (m) {
                    for (String r : removals) { m.remove(r); changed.add(r); }
                    for (Map.Entry<String, Object> e : updates.entrySet()) {
                        if (e.getValue() == null) m.remove(e.getKey()); else m.put(e.getKey(), e.getValue());
                        changed.add(e.getKey());
                    }
                }
                saveToDisk();
                for (OnSharedPreferenceChangeListener l : listeners) {
                    for (String k : changed) try { l.onSharedPreferenceChanged(DiskPrefs.this, k); } catch (Throwable ignored) {}
                }
                return true;
            }
            public void apply() { commit(); }
        }
    }
}

