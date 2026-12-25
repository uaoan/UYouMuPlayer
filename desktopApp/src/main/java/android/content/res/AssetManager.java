package android.content.res;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
public class AssetManager {
    private static final AssetManager SYS = new AssetManager();
    public static AssetManager getSystem() { return SYS; }
    public InputStream open(String fileName)  { return open(fileName, 0); }
    public InputStream open(String fileName, int accessMode) {
        try {
            File f = new File(fileName);
            if (f.isFile()) return new FileInputStream(f);
            java.io.InputStream r = AssetManager.class.getClassLoader().getResourceAsStream(fileName);
            if (r != null) return r;
            r = AssetManager.class.getClassLoader().getResourceAsStream("assets/" + fileName);
            if (r != null) return r;
            File assetsDir = new File(System.getProperty("umovie.tvbox.assets", ""), fileName);
            if (assetsDir.isFile()) return new FileInputStream(assetsDir);
        } catch (Exception ignored) {}
        return new ByteArrayInputStream(new byte[0]);
    }
    public String[] list(String path) { return new String[0]; }
    public void close() {}
    public static class IOExceptionWrapper extends java.io.IOException { public IOExceptionWrapper() {} }
}