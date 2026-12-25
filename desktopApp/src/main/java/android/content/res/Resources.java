package android.content.res;
import android.util.DisplayMetrics;
import java.io.InputStream;
public class Resources {
    private static final Resources SYS = new Resources();
    private final AssetManager assets = AssetManager.getSystem();
    public static Resources getSystem() { return SYS; }
    public Configuration getConfiguration() { return new Configuration(); }
    public DisplayMetrics getDisplayMetrics() { return new DisplayMetrics(); }
    public AssetManager getAssets() { return assets; }
    public String getString(int id) { return ""; }
    public String getString(int id, Object... formatArgs) { return ""; }
    public CharSequence getText(int id) { return ""; }
    public int getIdentifier(String name, String defType, String defPackage) { return 0; }
    public InputStream openRawResource(int id) { return new java.io.ByteArrayInputStream(new byte[0]); }
    public static class NotFoundException extends RuntimeException { public NotFoundException() {} public NotFoundException(String name) { super(name); } }
    public static class Theme { public int obtainStyledAttributes(int[] attrs) { return 0; } }
    public Theme newTheme() { return new Theme(); }
}