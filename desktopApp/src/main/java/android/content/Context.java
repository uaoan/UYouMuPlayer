package android.content;

import java.io.File;

/** Windows(JVM) 端最小 Android Context 桩：只用于运行 TVBOX 爬虫 jar。 */
public class Context {
    public static final int MODE_PRIVATE = 0;
    public static final String WIFI_SERVICE = "wifi";
    public static final String HTTP_SERVICE = "http";
    public static final String CONNECTIVITY_SERVICE = "connectivity";

    public Context getApplicationContext() { return this; }
    public String getPackageName() { return "com.umovie.app"; }
    public File getFilesDir() { File f = new File(System.getProperty("java.io.tmpdir"), "umovie-tvbox-files"); f.mkdirs(); return f; }
    public File getCacheDir() { File f = new File(System.getProperty("java.io.tmpdir"), "umovie-tvbox-cache"); f.mkdirs(); return f; }
    public File getExternalFilesDir(String type) { return getFilesDir(); }
    public File getExternalCacheDir() { return getCacheDir(); }
    public File getDir(String name, int mode) { File f = new File(getFilesDir(), name); f.mkdirs(); return f; }
    public SharedPreferences getSharedPreferences(String name, int mode) { return new SharedPreferences(); }
    public Object getSystemService(String name) { return null; }
    public Object getResources() { return null; }
    public String getString(int id) { return ""; }
}
