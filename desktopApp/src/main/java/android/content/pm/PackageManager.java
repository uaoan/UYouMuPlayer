package android.content.pm;
import android.content.Intent;
import java.util.List;
public class PackageManager {
    public static final int GET_META_DATA = 128;
    public static final int GET_ACTIVITIES = 1;
    public static final int GET_SERVICES = 4;
    public static final int GET_PERMISSIONS = 4096;
    public static final int GET_SIGNING_CERTIFICATES = 134217728;
    public static final int GET_SIGNATURES = 64;
    public static final int COMPONENT_ENABLED_STATE_DEFAULT = 0;
    public static final int COMPONENT_ENABLED_STATE_ENABLED = 1;
    public static final int PERMISSION_GRANTED = 0;
    public static final int PERMISSION_DENIED = -1;

    public boolean hasSystemFeature(String feature) { return false; }
    public ProviderInfo resolveContentProvider(String authority, int flags) { return null; }
    public Intent getLaunchIntentForPackage(String packageName) { return new Intent(Intent.ACTION_MAIN); }
    public PackageInfo getPackageInfo(String packageName, int flags) throws NameNotFoundException { return new PackageInfo(); }
    public ApplicationInfo getApplicationInfo(String packageName, int flags) throws NameNotFoundException { return new ApplicationInfo(); }
    public PackageInfo getPackageArchiveInfo(String archiveFilePath, int flags) { return new PackageInfo(); }
    public List<ResolveInfo> queryIntentActivities(Intent intent, int flags) { return new java.util.ArrayList<ResolveInfo>(); }
    public ResolveInfo resolveActivity(Intent intent, int flags) { return null; }
    public String getInstallerPackageName(String packageName) { return null; }
    public int checkPermission(String permName, String pkgName) { return PackageManager.PERMISSION_GRANTED; }
    public static class NameNotFoundException extends Exception { public NameNotFoundException() {} public NameNotFoundException(String name) { super(name); } }
}