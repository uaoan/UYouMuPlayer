package android.content.pm;
import android.os.Bundle;
public class ApplicationInfo extends PackageItemInfo {
    public String sourceDir = "";
    public String publicSourceDir = "";
    public String nativeLibraryDir = "";
    public String dataDir = System.getProperty("java.io.tmpdir") + "/umovie-tvbox-files";
    public Bundle metaData = new Bundle();
    public int flags = 0;
    public int targetSdkVersion = 34;
    public String processName = "com.umovie.app";
    @Override public CharSequence loadLabel(PackageManager pm) { return packageName; }
}