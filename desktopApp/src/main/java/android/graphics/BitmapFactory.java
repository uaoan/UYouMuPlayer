package android.graphics;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.InputStream;
import javax.imageio.ImageIO;

public class BitmapFactory {
    public static class Options {
        public int inSampleSize = 1;
        public boolean inJustDecodeBounds = false;
        public Bitmap.Config inPreferredConfig = Bitmap.Config.ARGB_8888;
        public int outWidth;
        public int outHeight;
    }
    private static Bitmap wrap(java.awt.image.BufferedImage bi, Options opts) {
        if (bi == null) return new Bitmap();
        if (opts != null) { opts.outWidth = bi.getWidth(); opts.outHeight = bi.getHeight(); }
        return new Bitmap(bi);
    }
    public static Bitmap decodeByteArray(byte[] data, int offset, int length, Options opts) {
        try { return wrap(ImageIO.read(new ByteArrayInputStream(data, offset, length)), opts); } catch (Exception e) { return new Bitmap(); }
    }
    public static Bitmap decodeByteArray(byte[] data, int offset, int length) { return decodeByteArray(data, offset, length, null); }
    public static Bitmap decodeStream(InputStream is) { try { return wrap(ImageIO.read(is), null); } catch (Exception e) { return new Bitmap(); } }
    public static Bitmap decodeStream(InputStream is, android.graphics.Rect outPadding, Options opts) { try { return wrap(ImageIO.read(is), opts); } catch (Exception e) { return new Bitmap(); } }
    public static Bitmap decodeFile(String pathName, Options opts) { try { return wrap(ImageIO.read(new File(pathName)), opts); } catch (Exception e) { return new Bitmap(); } }
    public static Bitmap decodeFile(String pathName) { return decodeFile(pathName, null); }
    public static Bitmap decodeResource(Object res, int id, Options opts) { return new Bitmap(); }
    public static Bitmap decodeResource(Object res, int id) { return new Bitmap(); }
}
