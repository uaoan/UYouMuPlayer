package android.text;
public class TextUtils {
    public static boolean isEmpty(CharSequence str) { return str == null || str.length() == 0; }
    public static CharSequence trim(CharSequence source) { return source == null ? "" : source.toString().trim(); }
    public static boolean isDigitsOnly(CharSequence str) { if (str == null) return false; for (int i = 0; i < str.length(); i++) if (!Character.isDigit(str.charAt(i))) return false; return true; }
    public static String join(CharSequence delimiter, Object[] tokens) { StringBuilder sb = new StringBuilder(); if (tokens != null) for (int i = 0; i < tokens.length; i++) { if (i > 0) sb.append(delimiter); sb.append(tokens[i]); } return sb.toString(); }
    public static String join(CharSequence delimiter, java.lang.Iterable<?> tokens) { StringBuilder sb = new StringBuilder(); boolean first = true; for (Object o : tokens) { if (!first) sb.append(delimiter); sb.append(o); first = false; } return sb.toString(); }
    public static String substring(CharSequence source, int start, int end) { return source.subSequence(start, end).toString(); }
}