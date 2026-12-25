package android.content;
import android.net.Uri;
import android.os.Bundle;
public class Intent {
    public static final String ACTION_VIEW = "android.intent.action.VIEW";
    public static final String ACTION_MAIN = "android.intent.action.MAIN";
    public static final String ACTION_SEND = "android.intent.action.SEND";
    public static final String ACTION_SENDTO = "android.intent.action.SENDTO";
    public static final String ACTION_EDIT = "android.intent.action.EDIT";
    public static final String ACTION_DIAL = "android.intent.action.DIAL";
    public static final String ACTION_WEB_SEARCH = "android.intent.action.WEB_SEARCH";
    public static final String ACTION_OPEN_DOCUMENT = "android.intent.action.OPEN_DOCUMENT";
    public static final String ACTION_GET_CONTENT = "android.intent.action.GET_CONTENT";
    public static final String CATEGORY_LAUNCHER = "android.intent.category.LAUNCHER";
    public static final String CATEGORY_DEFAULT = "android.intent.category.DEFAULT";
    public static final String CATEGORY_BROWSABLE = "android.intent.category.BROWSABLE";
    public static final String EXTRA_TEXT = "android.intent.extra.TEXT";
    public static final String EXTRA_SUBJECT = "android.intent.extra.SUBJECT";
    public static final String EXTRA_STREAM = "android.intent.extra.STREAM";
    public static final String EXTRA_INTENT = "android.intent.extra.INTENT";
    public static final int FLAG_ACTIVITY_NEW_TASK = 0x10000000;
    public static final int FLAG_ACTIVITY_CLEAR_TOP = 0x04000000;
    public static final int FLAG_ACTIVITY_SINGLE_TOP = 0x20000000;
    public static final int FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;

    private String action = "";
    private Uri data;
    private String type;
    private String pkg;
    private ComponentName component;
    private int flags;
    private final Bundle extras = new Bundle();

    public Intent() {}
    public Intent(String action) { this.action = action; }
    public Intent(String action, Uri uri) { this.action = action; this.data = uri; }
    public Intent(Intent o) { this.action = o.action; this.data = o.data; this.type = o.type; this.pkg = o.pkg; this.flags = o.flags; }
    public Intent(Context packageContext, Class<?> cls) { this.component = new ComponentName(packageContext, cls); }
    public Intent(String action, Uri uri, Context packageContext, Class<?> cls) { this.action = action; this.data = uri; this.component = new ComponentName(packageContext, cls); }

    public String getAction() { return action; }
    public Intent setAction(String action) { this.action = action; return this; }
    public Uri getData() { return data; }
    public Intent setData(Uri data) { this.data = data; return this; }
    public Intent setDataAndType(Uri data, String type) { this.data = data; this.type = type; return this; }
    public String getType() { return type; }
    public Intent setType(String type) { this.type = type; return this; }
    public String getPackage() { return pkg; }
    public Intent setPackage(String packageName) { this.pkg = packageName; return this; }
    public ComponentName getComponent() { return component; }
    public Intent setComponent(ComponentName component) { this.component = component; return this; }
    public Intent setClass(Context packageContext, Class<?> cls) { this.component = new ComponentName(packageContext, cls); return this; }
    public Intent setClassName(Context packageContext, String className) { this.component = new ComponentName(packageContext.getPackageName(), className); return this; }
    public Intent setClassName(String packageName, String className) { this.component = new ComponentName(packageName, className); return this; }
    public ComponentName resolveActivity(android.content.pm.PackageManager pm) { return component; }
    public Intent addFlags(int flags) { this.flags |= flags; return this; }
    public Intent setFlags(int flags) { this.flags = flags; return this; }
    public int getFlags() { return flags; }
    public Intent addCategory(String category) { return this; }
    public String getCategory() { return null; }
    public Bundle getExtras() { return extras; }
    public Intent putExtras(Bundle extras) { if (extras != null) this.extras.putAll(extras); return this; }
    public Intent putExtra(String name, String value) { extras.putString(name, value); return this; }
    public Intent putExtra(String name, CharSequence value) { extras.putString(name, value != null ? value.toString() : null); return this; }
    public Intent putExtra(String name, int value) { extras.putInt(name, value); return this; }
    public Intent putExtra(String name, boolean value) { extras.putBoolean(name, value); return this; }
    public Intent putExtra(String name, long value) { extras.putLong(name, value); return this; }
    public String getStringExtra(String name) { return extras.getString(name); }
    public int getIntExtra(String name, int defaultValue) { return extras.getInt(name, defaultValue); }
    public boolean getBooleanExtra(String name, boolean defaultValue) { return extras.getBoolean(name, defaultValue); }
    @Override public String toString() { return "Intent { act=" + action + " dat=" + data + " }"; }
}