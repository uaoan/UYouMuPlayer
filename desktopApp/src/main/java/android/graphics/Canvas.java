package android.graphics;
import java.awt.BasicStroke;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;

public class Canvas {
    private final BufferedImage target;
    public Canvas() { this.target = null; }
    public Canvas(Bitmap bitmap) { this.target = bitmap != null ? bitmap.getBufferedImage() : null; }

    public void drawColor(int color) {
        if (target == null) return;
        java.awt.Graphics2D g = target.createGraphics();
        g.setComposite(java.awt.AlphaComposite.Src);
        g.setColor(new java.awt.Color(color, true));
        g.fillRect(0, 0, target.getWidth(), target.getHeight());
        g.dispose();
    }
    public void drawBitmap(Bitmap bitmap, float left, float top, Paint paint) {
        if (target == null || bitmap == null) return;
        java.awt.Graphics2D g = target.createGraphics();
        g.drawImage(bitmap.getBufferedImage(), (int) left, (int) top, null);
        g.dispose();
    }
    public void drawCircle(float cx, float cy, float radius, Paint paint) {
        if (target == null || paint == null) return;
        java.awt.Graphics2D g = target.createGraphics();
        configure(g, paint);
        g.fillOval((int) (cx - radius), (int) (cy - radius), (int) (radius * 2), (int) (radius * 2));
        g.dispose();
    }
    public void drawPath(Path path, Paint paint) {
        if (target == null || path == null || paint == null) return;
        java.awt.Graphics2D g = target.createGraphics();
        configure(g, paint);
        if (paint.getStyle() == Paint.Style.STROKE) g.draw(path.path);
        else g.fill(path.path);
        g.dispose();
    }
    private void configure(java.awt.Graphics2D g, Paint paint) {
        g.setColor(new java.awt.Color(paint.getColor(), true));
        if (paint.isAntiAlias()) g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setStroke(new BasicStroke(Math.max(1f, paint.getStrokeWidth())));
    }
}
