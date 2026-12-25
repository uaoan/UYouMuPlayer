package android.content.pm;
public class PackageInfo {
    public String packageName = "com.umovie.app";
    public String versionName = "1.4.5";
    public int versionCode = 145;
    public long getLongVersionCode() { return versionCode; }
    public ApplicationInfo applicationInfo = new ApplicationInfo();
    public Signature[] signatures;
    public static class Signature { public String toCharsString() { return ""; } public byte[] toByteArray() { return new byte[0]; } }
}