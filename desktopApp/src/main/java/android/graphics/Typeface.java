package android.graphics;
public class Typeface {
    public static final Typeface DEFAULT = new Typeface();
    public static final Typeface DEFAULT_BOLD = new Typeface();
    public static final int NORMAL = 0, BOLD = 1, ITALIC = 2, BOLD_ITALIC = 3;
    public static Typeface create(String familyName, int style) { return DEFAULT; }
    public static Typeface defaultFromStyle(int style) { return DEFAULT; }
}