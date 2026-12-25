package android.view;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import javax.swing.*;
import java.awt.*;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

public class SwingBridge {
    public static final List<JDialog> openDialogs = new CopyOnWriteArrayList<>();

    public static Color color(int argb) { return new Color(argb, true); }

    public static Drawable unwrapDrawable(Drawable d) {
        if (d instanceof StateListDrawable) {
            Drawable inner = ((StateListDrawable) d).getDefaultDrawable();
            return inner != null ? inner : d;
        }
        return d;
    }

    public static void paintDrawable(Graphics g, int w, int h, Drawable d) {
        Drawable ud = unwrapDrawable(d);
        Graphics2D g2 = (Graphics2D) g.create();
        g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        if (ud instanceof ColorDrawable) {
            Color c = color(((ColorDrawable) ud).getColor());
            if (c.getAlpha() > 0) {
                g2.setColor(c);
                g2.fillRect(0, 0, w, h);
            }
        } else if (ud instanceof GradientDrawable) {
            GradientDrawable gd = (GradientDrawable) ud;
            Color c = gd.getColor() != -1 ? color(gd.getColor()) : null;
            if (c == null && gd.getColors() != null && gd.getColors().length > 0) c = color(gd.getColors()[0]);
            int r = Math.max(0, (int) Math.round(gd.getCornerRadius()));
            if (c != null && c.getAlpha() > 0) {
                g2.setColor(c);
                if (r > 0) g2.fillRoundRect(0, 0, w - 1, h - 1, r, r); else g2.fillRect(0, 0, w, h);
            }
            if (gd.getStrokeWidth() > 0) {
                g2.setColor(color(gd.getStrokeColor()));
                g2.setStroke(new BasicStroke(gd.getStrokeWidth()));
                if (r > 0) g2.drawRoundRect(0, 0, w - 1, h - 1, r, r); else g2.drawRect(0, 0, w - 1, h - 1);
            }
        } else if (ud instanceof BitmapDrawable && ((BitmapDrawable) ud).getBitmap() != null) {
            g2.drawImage(((BitmapDrawable) ud).getBitmap().getBufferedImage(), 0, 0, w, h, null);
        }
        g2.dispose();
    }

    private static Drawable drawableOf(JComponent c) {
        Object o = c.getClientProperty("umovie.bgDrawable");
        return o instanceof Drawable ? (Drawable) o : null;
    }

    public static void applyBackground(JComponent comp, Drawable drawable, Integer solidColor) {
        if (comp == null) return;
        if (drawable != null) {
            comp.putClientProperty("umovie.bgDrawable", drawable);
            comp.putClientProperty("umovie.solidBg", null);
            comp.setOpaque(false);
        } else if (solidColor != null) {
            comp.putClientProperty("umovie.bgDrawable", new ColorDrawable(solidColor));
            comp.setOpaque(false);
        }
        comp.repaint();
    }

    public abstract static class SwingBase {
        public static void paintIfNeeded(JComponent comp, Graphics g, Runnable superPaint) {
            Drawable d = drawableOf(comp);
            if (d != null) {
                g.setColor(new Color(0, 0, 0, 0));
                // Clear component bounds transparently via parent background first? Just paint drawable over white/none.
                paintDrawable(g, comp.getWidth(), comp.getHeight(), d);
            }
            superPaint.run();
        }
    }

    public static class SwingPanel extends JPanel {
        public SwingPanel() { super(new GridBagLayout()); setOpaque(false); }
        @Override protected void paintComponent(Graphics g) {
            Drawable d = drawableOf(this);
            if (d != null) paintDrawable(g, getWidth(), getHeight(), d);
            else { Color c = getBackground(); if (c != null) { g.setColor(c); g.fillRect(0, 0, getWidth(), getHeight()); } }
            super.paintComponent(g);
        }
    }

    public static class SwingLabel extends JLabel {
        public SwingLabel() { super(); setOpaque(false); }
        public SwingLabel(String text) { super(text); setOpaque(false); }
        @Override protected void paintComponent(Graphics g) {
            Drawable d = drawableOf(this);
            if (d != null) paintDrawable(g, getWidth(), getHeight(), d);
            else { Color c = getBackground(); if (c != null && getBackground() != null) { g.setColor(c); g.fillRect(0, 0, getWidth(), getHeight()); } }
            super.paintComponent(g);
        }
    }

    public static class SwingButton extends JButton {
        public SwingButton() { super(); setContentAreaFilled(false); setFocusPainted(false); }
        public SwingButton(String text) { super(text); setContentAreaFilled(false); setFocusPainted(false); }
        @Override protected void paintComponent(Graphics g) {
            Drawable d = drawableOf(this);
            if (d != null) paintDrawable(g, getWidth(), getHeight(), d);
            else { g.setColor(getModel().isPressed() ? new Color(0xFFE0E0E0, true) : new Color(0xFFF0F0F0, true)); g.fillRoundRect(0, 0, getWidth() - 1, getHeight() - 1, 8, 8); g.setColor(new Color(0xFFCCCCCC, true)); g.drawRoundRect(0, 0, getWidth() - 1, getHeight() - 1, 8, 8); }
            super.paintComponent(g);
        }
    }

    public static void runOnEdtAndWait(Runnable r) {
        if (SwingUtilities.isEventDispatchThread()) { r.run(); return; }
        try { SwingUtilities.invokeAndWait(r); } catch (Exception e) {
            Throwable c = e instanceof java.lang.reflect.InvocationTargetException ? e.getCause() : e;
            System.err.println("[SwingBridge] UI error: " + c);
        }
    }

    public static void runOnEdt(Runnable r) {
        if (SwingUtilities.isEventDispatchThread()) r.run();
        else SwingUtilities.invokeLater(r);
    }
}
