package android.widget;
import android.content.Context;
import android.view.SwingBridge;
import javax.swing.JWindow;
import java.awt.Color;
import java.awt.Point;

public class Toast {
    public static final int LENGTH_SHORT = 0;
    public static final int LENGTH_LONG = 1;
    private CharSequence text = "";
    private int duration = LENGTH_SHORT;
    private JWindow win;

    public Toast(Context context) {}
    public static Toast makeText(Context context, CharSequence text, int duration) {
        Toast t = new Toast(context); t.text = text == null ? "" : text; t.duration = duration; return t;
    }
    public static Toast makeText(Context context, int resId, int duration) { return makeText(context, String.valueOf(resId), duration); }
    public void show() {
        SwingBridge.runOnEdt(() -> {
            try {
                if (win != null) win.dispose();
                win = new JWindow();
                JLabelEx lbl = new JLabelEx(String.valueOf(text));
                win.getContentPane().add(lbl);
                win.setAlwaysOnTop(true);
                win.pack();
                java.awt.Dimension p = java.awt.Toolkit.getDefaultToolkit().getScreenSize();
                win.setLocation(Math.max(0, (p.width - win.getWidth()) / 2), p.height - win.getHeight() - 110);
                win.setVisible(true);
                javax.swing.Timer timer = new javax.swing.Timer(duration == LENGTH_LONG ? 3500 : 2000, e -> { if (win != null) { win.dispose(); win = null; } });
                timer.setRepeats(false);
                timer.start();
            } catch (Throwable t) { System.err.println("Toast error: " + t); }
        });
    }
    public void cancel() { SwingBridge.runOnEdt(() -> { if (win != null) { win.dispose(); win = null; } }); }
    public void setText(CharSequence s) { text = s == null ? "" : s; }
    public void setGravity(int gravity, int xOffset, int yOffset) {}
    public void setDuration(int duration) { this.duration = duration; }
    public void setMargin(float horizontalMargin, float verticalMargin) {}

    private static class JLabelEx extends javax.swing.JLabel {
        JLabelEx(String s) {
            super(s);
            setOpaque(true);
            setBackground(new Color(0xCC222222, true));
            setForeground(Color.WHITE);
            setBorder(javax.swing.BorderFactory.createEmptyBorder(8, 16, 8, 16));
        }
    }
}
