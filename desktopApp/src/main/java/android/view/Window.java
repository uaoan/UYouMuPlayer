package android.view;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import javax.swing.JDialog;

public class Window {
    private Drawable backgroundDrawable = null;
    private final WindowManager.LayoutParams attributes = new WindowManager.LayoutParams();
    private final JDialog dialog;
    private int gravity = 0;
    private int anims = 0;

    public Window() { this.dialog = null; }
    public Window(JDialog dialog) { this.dialog = dialog; }

    public void addFlags(int flags) { attributes.flags |= flags; }
    public void clearFlags(int flags) { attributes.flags &= ~flags; }
    public void setFlags(int flags, int mask) { attributes.flags = (attributes.flags & ~mask) | (flags & mask); }
    public void setLayout(int width, int height) { attributes.width = width; attributes.height = height; applyLayout(); }
    public void setBackgroundDrawable(Drawable drawable) {
        this.backgroundDrawable = drawable;
        if (dialog == null) return;
        SwingBridge.runOnEdt(() -> {
            Drawable d = SwingBridge.unwrapDrawable(backgroundDrawable);
            java.awt.Color c = java.awt.Color.WHITE;
            if (d instanceof ColorDrawable) {
                int rgb = ((ColorDrawable) d).getColor();
                if (rgb != 0 && ((rgb >>> 24) != 0 || rgb == 0)) c = new java.awt.Color(rgb, true);
            }
            dialog.getContentPane().setBackground(c);
            dialog.getRootPane().setBackground(c);
            dialog.setBackground(c);
            dialog.getContentPane().repaint();
        });
    }
    public Drawable getBackgroundDrawable() { return backgroundDrawable; }
    public void setBackgroundDrawableResource(int resId) {}
    public void setSoftInputMode(int mode) { attributes.softInputMode = mode; }
    public void setAttributes(WindowManager.LayoutParams a) {
        attributes.copyFrom(a);
        applyLayout();
    }
    public WindowManager.LayoutParams getAttributes() { return attributes; }
    public void setGravity(int g) { gravity = g; attributes.gravity = g; applyLayout(); }
    public int getGravity() { return gravity != 0 ? gravity : attributes.gravity; }
    public void setWindowAnimations(int anim) { anims = anim; }
    public WindowManager getWindowManager() { return new WindowManagerImpl(); }

    private void applyLayout() {
        if (dialog == null) return;
        SwingBridge.runOnEdt(this::applyGravityNow);
    }

    private void applyGravityNow() {
        int targetW = dialog.getWidth(), targetH = dialog.getHeight();
        if (targetW <= 0) targetW = dialog.getPreferredSize().width;
        if (targetH <= 0) targetH = dialog.getPreferredSize().height;
        java.awt.Dimension ss = java.awt.Toolkit.getDefaultToolkit().getScreenSize();
        if (attributes.width > 0) targetW = Math.min(Math.min(1280, ss.width - 40), Math.max(260, attributes.width));
        if (attributes.height > 0) targetH = Math.min(Math.min(1280, ss.height - 60), Math.max(100, attributes.height));
        dialog.setSize(targetW, targetH);
        int g = getGravity();
        int x = (ss.width - dialog.getWidth()) / 2;
        int y = (ss.height - dialog.getHeight()) / 2;
        if ((g & 0x70) == 0x50) y = ss.height - dialog.getHeight() - 48 + attributes.y;
        else if ((g & 0x70) == 0x30) y = 40 + attributes.y;
        else y += attributes.y;
        dialog.setLocation(Math.max(0, x), Math.max(0, y));
    }
}
