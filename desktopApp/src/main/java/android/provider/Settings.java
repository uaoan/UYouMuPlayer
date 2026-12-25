package android.provider;
import android.content.ContentResolver;
public class Settings {
    public static class Secure {
        public static final String ANDROID_ID = "android_id";
        public static String getString(ContentResolver resolver, String name) { return "9774d56d682e549c"; }
    }
    public static class System {
        public static int getInt(ContentResolver cr, String name, int def) { return def; }
        public static String getString(ContentResolver resolver, String name) { return ""; }
    }
}