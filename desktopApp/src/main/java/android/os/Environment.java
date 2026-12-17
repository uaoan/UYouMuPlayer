package android.os;

import java.io.File;

public class Environment {
    public static File getExternalStorageDirectory() {
        File f = new File(System.getProperty("java.io.tmpdir"), "umovie-tvbox-sdcard"); f.mkdirs(); return f;
    }
    public static String getExternalStorageState() { return "mounted"; }
}