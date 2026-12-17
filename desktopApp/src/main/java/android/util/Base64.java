package android.util;

/** 与 android.util.Base64 兼容的 JVM 实现。 */
public class Base64 {
    public static final int DEFAULT = 0;
    public static final int NO_PADDING = 1;
    public static final int NO_WRAP = 2;
    public static final int CRLF = 4;
    public static final int URL_SAFE = 8;

    private static java.util.Base64.Encoder enc(int flags) {
        java.util.Base64.Encoder e;
        if ((flags & URL_SAFE) != 0) e = java.util.Base64.getUrlEncoder(); else e = java.util.Base64.getEncoder();
        if ((flags & NO_PADDING) != 0) e = e.withoutPadding();
        if ((flags & NO_WRAP) != 0) return e;
        return e;
    }
    private static java.util.Base64.Decoder dec(int flags) {
        return (flags & URL_SAFE) != 0 ? java.util.Base64.getUrlDecoder() : java.util.Base64.getDecoder();
    }
    public static byte[] decode(String s, int flags) { return dec(flags).decode(s.replaceAll("\\s", "")); }
    public static byte[] decode(byte[] s, int flags) { return decode(new String(s), flags); }
    public static String encodeToString(byte[] input, int flags) { return enc(flags).encodeToString(input); }
    public static byte[] encode(byte[] input, int flags) { return enc(flags).encode(input); }
    public static byte[] encode(byte[] input, int offset, int len, int flags) { return enc(flags).encode(java.util.Arrays.copyOfRange(input, offset, offset + len)); }
    public static String encodeToString(byte[] input, int offset, int len, int flags) { return enc(flags).encodeToString(java.util.Arrays.copyOfRange(input, offset, offset + len)); }
}