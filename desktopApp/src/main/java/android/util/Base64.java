package android.util;
import java.nio.charset.StandardCharsets;
public class Base64 {
    public static final int DEFAULT = 0;
    public static final int NO_PADDING = 1;
    public static final int NO_WRAP = 2;
    public static final int CRLF = 4;
    public static final int URL_SAFE = 8;
    public static final int NO_CLOSE = 16;
    private static java.util.Base64.Encoder enc(int flags) {
        java.util.Base64.Encoder e = (flags & URL_SAFE) != 0 ? java.util.Base64.getUrlEncoder() : java.util.Base64.getEncoder();
        if ((flags & NO_PADDING) != 0) e = e.withoutPadding();
        return e;
    }
    private static java.util.Base64.Decoder dec(int flags) { return (flags & URL_SAFE) != 0 ? java.util.Base64.getUrlDecoder() : java.util.Base64.getMimeDecoder(); }
    public static byte[] decode(String str, int flags) { return dec(flags).decode(str.replace("\r","").replace("\n","")); }
    public static byte[] decode(byte[] input, int flags) { return decode(new String(input, StandardCharsets.ISO_8859_1), flags); }
    public static byte[] decode(byte[] input, int offset, int len, int flags) { return dec(flags).decode(new String(input, offset, len, StandardCharsets.ISO_8859_1)); }
    public static String encodeToString(byte[] input, int flags) { return enc(flags).encodeToString(input); }
    public static String encodeToString(byte[] input, int offset, int length, int flags) { return enc(flags).encodeToString(java.util.Arrays.copyOfRange(input, offset, offset + length)); }
    public static byte[] encode(byte[] input, int flags) { return enc(flags).encode(input); }
    public static byte[] encode(byte[] input, int offset, int length, int flags) { return enc(flags).encode(java.util.Arrays.copyOfRange(input, offset, offset + length)); }
}