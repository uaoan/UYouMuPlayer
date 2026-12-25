package android.view;
import android.content.Context;
import android.graphics.drawable.Drawable;
import android.util.AttributeSet;
import javax.swing.JComponent;
import javax.swing.SwingUtilities;
import java.awt.Color;
import java.awt.Component;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;

public class View implements ViewParent {
    public static final int VISIBLE = 0x00000000;
    public static final int INVISIBLE = 0x00000004;
    public static final int GONE = 0x00000008;
    public static final int FOCUS_UP = 33;
    public static final int FOCUS_DOWN = 130;
    public static final int FOCUS_LEFT = 17;
    public static final int FOCUS_RIGHT = 66;

    public interface OnClickListener { void onClick(View v); }
    public interface OnLongClickListener { boolean onLongClick(View v); }
    public interface OnFocusChangeListener { void onFocusChange(View v, boolean hasFocus); }
    public interface OnKeyListener { boolean onKey(View v, int keyCode, KeyEvent event); }
    public interface OnTouchListener { boolean onTouch(View v, android.view.MotionEvent event); }

    protected Context context;
    private ViewTreeObserver observer = new ViewTreeObserver();
    protected ViewGroup.LayoutParams layoutParams = new ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    protected ViewGroup parent;

    private JComponent peer;
    protected Drawable background;
    private int backgroundColor = 0xFFFFFFFF;
    private boolean hasBgColor = false;
    private int visibility = VISIBLE;
    private int id;
    private Object tag;
    private boolean clickable = false, enabled = true, focusable = false, focusableInTouchMode = false, selected = false;
    private int padL, padT, padR, padB;

    protected OnClickListener onClickListener;
    protected OnLongClickListener onLongClickListener;
    protected OnFocusChangeListener onFocusChangeListener;
    protected OnKeyListener onKeyListener;
    protected OnTouchListener onTouchListener;

    public View() { this(android.app.Application._instance); }
    public View(Context context) { this.context = context != null ? context : android.app.Application._instance; }
    public View(Context context, AttributeSet attrs) { this(context); }
    public View(Context context, AttributeSet attrs, int defStyleAttr) { this(context); }

    protected JComponent createPeer() { return new SwingBridge.SwingPanel(); }

    public JComponent peerOrNull() { return peer; }

    public JComponent swing() {
        if (peer == null) {
            peer = createPeer();
            peer.setAlignmentX(Component.LEFT_ALIGNMENT);
            peer.setAlignmentY(Component.CENTER_ALIGNMENT);
            syncPeerProps();
        }
        return peer;
    }

    protected void syncPeerProps() {
        if (peer == null) return;
        peer.setVisible(visibility == VISIBLE);
        peer.setEnabled(enabled);
        peer.setCursor(clickable || onClickListener != null ? new java.awt.Cursor(java.awt.Cursor.HAND_CURSOR) : java.awt.Cursor.getDefaultCursor());
        if (background != null) SwingBridge.applyBackground(peer, background, null);
        else if (hasBgColor) {
            if (peer instanceof javax.swing.JPanel || peer instanceof javax.swing.JLabel || peer instanceof javax.swing.AbstractButton) {
                SwingBridge.applyBackground(peer, new android.graphics.drawable.ColorDrawable(backgroundColor), null);
            }
        }
        if (padL != 0 || padT != 0 || padR != 0 || padB != 0) {
            // Swing padding on containers handled via empty border when no custom drawable
            if (background == null && peer instanceof javax.swing.JPanel) {
                peer.setBorder(javax.swing.BorderFactory.createEmptyBorder(padT, padL, padB, padR));
            }
        }
        peer.addMouseListener(new MouseAdapter() {
            @Override public void mouseClicked(MouseEvent e) {
                if (enabled && (clickable || onClickListener != null)) performClick();
            }
        });
        peer.addComponentListener(new java.awt.event.ComponentAdapter() {
            @Override public void componentResized(java.awt.event.ComponentEvent e) { observer.dispatchOnGlobalLayout(); }
        });
    }

    public Context getContext() { return context; }
    public android.content.res.Resources getResources() { return context != null ? context.getResources() : android.content.res.Resources.getSystem(); }
    public ViewTreeObserver getViewTreeObserver() { return observer; }
    public boolean post(Runnable action) { if (action != null) new android.os.Handler(android.os.Looper.getMainLooper()).post(action); return true; }
    public boolean postDelayed(Runnable action, long delayMillis) { if (action != null) new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(action, delayMillis); return true; }
    public boolean removeCallbacks(Runnable action) { return true; }

    public void setOnClickListener(OnClickListener l) { this.onClickListener = l; this.clickable = true; if (peer != null) syncPeerProps(); }
    public void setOnLongClickListener(OnLongClickListener l) { this.onLongClickListener = l; }
    public void setOnFocusChangeListener(OnFocusChangeListener l) { this.onFocusChangeListener = l; }
    public void setOnKeyListener(OnKeyListener l) { this.onKeyListener = l; }
    public void setOnTouchListener(OnTouchListener l) { this.onTouchListener = l; }

    public boolean performClick() {
        OnClickListener l = onClickListener;
        if (l != null) {
            try { l.onClick(this); } catch (Throwable t) { System.err.println("[View] onClick error (kept alive): " + t); }
            return true;
        }
        return false;
    }

    public void setVisibility(int visibility) {
        this.visibility = visibility;
        if (peer != null) SwingBridge.runOnEdt(() -> { peer.setVisible(visibility == VISIBLE); });
    }
    public int getVisibility() { return visibility; }
    public void setBackground(Drawable background) { this.background = background; if (peer != null) SwingBridge.runOnEdt(() -> SwingBridge.applyBackground(peer, background, null)); }
    public Drawable getBackground() { return background; }
    public void setBackgroundColor(int color) { this.backgroundColor = color; this.hasBgColor = true; this.background = new android.graphics.drawable.ColorDrawable(color); if (peer != null) SwingBridge.runOnEdt(() -> SwingBridge.applyBackground(peer, background, null)); }
    public void setPadding(int left, int top, int right, int bottom) {
        padL = left; padT = top; padR = right; padB = bottom;
        if (peer != null) SwingBridge.runOnEdt(() -> peer.setBorder(javax.swing.BorderFactory.createEmptyBorder(top, left, bottom, right)));
    }
    public void setPaddingRelative(int start, int top, int end, int bottom) { setPadding(start, top, end, bottom); }
    public int getPaddingLeft() { return padL; }
    public int getPaddingTop() { return padT; }
    public int getPaddingRight() { return padR; }
    public int getPaddingBottom() { return padB; }

    public void setId(int id) { this.id = id; }
    public int getId() { return id; }
    public void setTag(Object tag) { this.tag = tag; }
    public Object getTag() { return tag; }
    public void setLayoutParams(ViewGroup.LayoutParams params) { if (params != null) this.layoutParams = params; }
    public ViewGroup.LayoutParams getLayoutParams() { return layoutParams; }

    @Override public void requestLayout() { if (peer != null) SwingBridge.runOnEdt(() -> { peer.revalidate(); peer.repaint(); }); }
    public void invalidate() { if (peer != null) SwingBridge.runOnEdt(() -> peer.repaint()); }
    public boolean requestFocus() { if (peer != null) SwingBridge.runOnEdt(() -> peer.requestFocusInWindow()); return true; }
    public void clearFocus() {}
    public boolean isFocused() { return false; }
    public boolean isClickable() { return clickable; }
    public void setClickable(boolean clickable) { this.clickable = clickable; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; if (peer != null) peer.setEnabled(enabled); }
    public boolean isEnabled() { return enabled; }
    public void setFocusable(boolean f) { this.focusable = f; }
    public void setFocusableInTouchMode(boolean f) { this.focusableInTouchMode = f; }
    public boolean isFocusable() { return focusable || focusableInTouchMode || focusableInTouchModeFlag(); }
    private boolean focusableInTouchModeFlag() { return focusableInTouchMode; }
    public boolean isFocusableInTouchMode() { return focusableInTouchMode; }
    public void setHorizontalScrollBarEnabled(boolean enabled) {}
    public void setSelected(boolean selected) { this.selected = selected; }
    public boolean isSelected() { return selected; }
    public boolean isShown() { return visibility == VISIBLE; }
    public int getWidth() { return peer != null && peer.getWidth() > 0 ? peer.getWidth() : (layoutParams.width > 0 ? layoutParams.width : 100); }
    public int getHeight() { return peer != null && peer.getHeight() > 0 ? peer.getHeight() : (layoutParams.height > 0 ? layoutParams.height : 40); }
    public int getLeft() { return peer != null ? peer.getX() : 0; }
    @Override public ViewParent getParent() { return parent; }
    public void setAlpha(float alpha) {}
    public void setTranslationX(float translationX) {}
    public void setTranslationY(float translationY) {}

    public android.view.View findViewById(int id) { return this.id == id ? this : null; }
    public android.view.View findViewWithTag(Object tag) {
        if (tag == null ? this.tag == null : tag.equals(this.tag)) return this;
        return null;
    }

}
