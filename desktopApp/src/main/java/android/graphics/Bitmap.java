package android.graphics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;

public class Bitmap {
    public enum Config { ALPHA_8, RGB_565, ARGB_4444, ARGB_8888, RGBA_F16 }
    public final BufferedImage image;
    private boolean recycled = false;

    public Bitmap() { this.image = new BufferedImage(1, 1, BufferedImage.TYPE_INT_ARGB); }
    public Bitmap(BufferedImage image) { this.image = image; }

    public BufferedImage getBufferedImage() { return image; }
    public int getWidth() { return image.getWidth(); }
    public int getHeight() { return image.getHeight(); }
    public void recycle() { recycled = true; }
    public boolean isRecycled() { return recycled; }

    public void setPixels(int[] pixels, int offset, int stride, int x, int y, int width, int height) {
        if (pixels == null) return;
        try { image.setRGB(x, y, width, height, pixels, offset, stride); } catch (Throwable ignored) {}
    }

    public int[] getPixels(int x, int y, int width, int height) {
        int[] out = new int[width * height];
        image.getRGB(x, y, width, height, out, 0, width);
        return out;
    }

    public static Bitmap createBitmap(int width, int height, Config config) {
        int w = Math.max(1, width), h = Math.max(1, height);
        int type = (config == Config.ARGB_4444 || config == Config.RGB_565) ? BufferedImage.TYPE_INT_RGB : BufferedImage.TYPE_INT_ARGB;
        return new Bitmap(new BufferedImage(w, h, type));
    }

    public static Bitmap createScaledBitmap(Bitmap src, int dstWidth, int dstHeight, boolean filter) {
        if (src == null) return new Bitmap();
        int w = Math.max(1, dstWidth), h = Math.max(1, dstHeight);
        BufferedImage dst = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = dst.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, filter ? RenderingHints.VALUE_INTERPOLATION_BILINEAR : RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);
        g.drawImage(src.image, 0, 0, w, h, null);
        g.dispose();
        return new Bitmap(dst);
    }
}
