package android.content.res;
import java.util.Locale;
public class Configuration {
    public static final int ORIENTATION_UNDEFINED = 0;
    public static final int ORIENTATION_PORTRAIT = 1;
    public static final int ORIENTATION_LANDSCAPE = 2;
    public int orientation = ORIENTATION_LANDSCAPE;
    public Locale locale = Locale.getDefault();
    public String localeLanguage() { return locale.getLanguage(); }
    public int screenLayout = 0;
    public int densityDpi = 160;
    public int uiMode = 1;
    public static final int UI_MODE_NIGHT_MASK = 0x30;
    public static final int UI_MODE_NIGHT_NO = 0x10;
    public static final int UI_MODE_NIGHT_YES = 0x20;
    public static final int UI_MODE_TYPE_MASK = 0x0f;
}
