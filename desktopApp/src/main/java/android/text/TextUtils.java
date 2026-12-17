package android.text;

public class TextUtils {
    public static boolean isEmpty(CharSequence s) { return s == null || s.length() == 0; }
    public static boolean equals(CharSequence a, CharSequence b) {
        if (a == b) return true;
        if (a == null || b == null) return false;
        return a.toString().equals(b.toString());
    }
    public static String join(CharSequence delimiter, Iterable<?> tokens) {
        StringBuilder sb = new StringBuilder(); boolean first = true;
        for (Object o : tokens) { if (!first) sb.append(delimiter); sb.append(o); first = false; }
        return sb.toString();
    }
    public static String join(CharSequence delimiter, Object[] tokens) {
        StringBuilder sb = new StringBuilder(); boolean first = true;
        for (Object o : tokens) { if (!first) sb.append(delimiter); sb.append(o); first = false; }
        return sb.toString();
    }
    public static boolean isDigitsOnly(CharSequence str) {
        for (int i = 0; i < str.length(); i++) if (!Character.isDigit(str.charAt(i))) return false;
        return true;
    }
    public static String substring(CharSequence source, int start, int end) { return source.subSequence(start, end).toString(); }
}