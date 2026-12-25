package android.os;
import java.io.File;
public class Environment {
    public static final String DIRECTORY_DOWNLOADS = "Download";
    public static final String DIRECTORY_DCIM = "DCIM";
    public static final String DIRECTORY_PICTURES = "Pictures";
    public static final String DIRECTORY_MOVIES = "Movies";
    public static final String DIRECTORY_MUSIC = "Music";
    public static final String DIRECTORY_DOCUMENTS = "Documents";
    public static final String MEDIA_MOUNTED = "mounted";
    public static final String MEDIA_REMOVED = "removed";
    public static File getExternalStorageDirectory() {
        File f = new File(System.getProperty("umovie.tvbox.sdcard", System.getProperty("java.io.tmpdir") + "/umovie-tvbox-sdcard")); f.mkdirs(); return f;
    }
    public static File getExternalStoragePublicDirectory(String type) { File f = new File(getExternalStorageDirectory(), type == null ? "" : type); f.mkdirs(); return f; }
    public static String getExternalStorageState() { return MEDIA_MOUNTED; }
    public static String getExternalStorageState(File path) { return MEDIA_MOUNTED; }
    public static boolean isExternalStorageRemovable() { return false; }
}