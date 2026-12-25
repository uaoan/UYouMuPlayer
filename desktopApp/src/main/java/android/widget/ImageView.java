package android.widget;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.util.AttributeSet;
import android.view.View;
import android.view.SwingBridge;
import javax.swing.JComponent;
import javax.swing.ImageIcon;
import javax.swing.JLabel;
import java.awt.Image;

public class ImageView extends View {
    public enum ScaleType { MATRIX, FIT_XY, FIT_START, FIT_CENTER, FIT_END, CENTER, CENTER_CROP, CENTER_INSIDE }
    private Bitmap bitmap;
    private Drawable drawable;
    private ScaleType scaleType = ScaleType.FIT_CENTER;

    public ImageView(Context context) { super(context); }
    public ImageView(Context context, AttributeSet attrs) { super(context, attrs); }
    public ImageView(Context context, AttributeSet attrs, int defStyleAttr) { super(context); }

    @Override protected javax.swing.JComponent createPeer() {
        JComponent l = new javax.swing.JPanel() {
            @Override protected void paintComponent(java.awt.Graphics g) {
                super.paintComponent(g);
                Image img = null;
                if (bitmap != null) img = bitmap.getBufferedImage();
                if (img == null) return;
                int pw = getWidth() > 0 ? getWidth() : getPreferredSize().width;
                int ph = getHeight() > 0 ? getHeight() : getPreferredSize().height;
                double iw = img.getWidth(null), ih = img.getHeight(null);
                if (iw <= 0 || ih <= 0) return;
                double scale = Math.min(pw / iw, ph / ih);
                if (scaleType == ScaleType.FIT_XY) { scale = 1; }
                int dw = (int) Math.round(iw * Math.min(scale, 2.0));
                int dh = (int) Math.round(ih * Math.min(scale, 2.0));
                if (scaleType == ScaleType.FIT_XY) { dw = pw; dh = ph; }
                if (dw <= 0 || dh <= 0) return;
                int x = (pw - dw) / 2, y = (ph - dh) / 2;
                g.drawImage(img, x, y, dw, dh, null);
            }
        };
        refreshPeer(l);
        return l;
    }

    private void refreshPeer(javax.swing.JComponent c) {
        if (c == null) return;
        int bw = bitmap != null ? bitmap.getWidth() : 0;
        int bh = bitmap != null ? bitmap.getHeight() : 0;
        if (bw > 0 && bh > 0) {
            int maxSide = 380;
            double scale = Math.min(1.0, (double) maxSide / Math.max(bw, bh));
            int dw = Math.max(60, (int) Math.round(bw * scale));
            int dh = Math.max(60, (int) Math.round(bh * scale));
            c.setPreferredSize(new java.awt.Dimension(dw, dh));
            c.setMinimumSize(new java.awt.Dimension(60, 60));
        }
        c.revalidate();
        c.repaint();
    }

    private void update() {
        if (swing() != null) SwingBridge.runOnEdt(() -> {
            refreshPeer(swing());
            android.view.ViewGroup.LayoutParams lp = getLayoutParams();
            if (bitmap != null && lp != null && lp.width >= 0 && lp.height >= 0 && lp.width < 380) {
                swing().setPreferredSize(new java.awt.Dimension(lp.width, lp.height));
            }
        });
    }

    public void setImageBitmap(Bitmap bm) { this.bitmap = bm; this.drawable = null; update(); }
    public void setImageDrawable(Drawable drawable) { this.drawable = drawable; if (drawable instanceof BitmapDrawable) this.bitmap = ((BitmapDrawable) drawable).getBitmap(); update(); }
    public void setImageResource(int resId) {}
    public void setScaleType(ScaleType scaleType) { if (scaleType != null) this.scaleType = scaleType; update(); }
    public ScaleType getScaleType() { return scaleType; }
}
