package android.view;
import android.content.Context;
import android.util.AttributeSet;
import javax.swing.JComponent;
import java.awt.GridBagConstraints;
import java.awt.Insets;
import java.util.ArrayList;
import java.util.List;

public class ViewGroup extends View {
    protected final List<View> children = new ArrayList<>();
    protected javax.swing.JPanel contentPanel;
    private int descendantFocusability = 0;

    public static final int FOCUS_BEFORE_DESCENDANTS = 0x20000;
    public static final int FOCUS_AFTER_DESCENDANTS = 0x40000;
    public static final int FOCUS_BLOCK_DESCENDANTS = 0x60000;

    public ViewGroup() { super(); }
    public ViewGroup(Context context) { super(context); }
    public ViewGroup(Context context, AttributeSet attrs) { super(context); }
    public ViewGroup(Context context, AttributeSet attrs, int defStyleAttr) { super(context); }

    protected int layoutOrientation() { return 1; } // 0 horizontal, 1 vertical

    protected javax.swing.JPanel containerPanel() {
        if (contentPanel == null) contentPanel = new SwingBridge.SwingPanel();
        return contentPanel;
    }

    @Override protected JComponent createPeer() {
        contentPanel = new SwingBridge.SwingPanel();
        contentPanel.setBackground(java.awt.Color.WHITE);
        contentPanel.setOpaque(true);
        return wrapContainer(contentPanel);
    }

    protected JComponent wrapContainer(JComponent inner) { return inner; }

    protected void addChildSwing(View child, int index) {
        if (contentPanel == null) swing();
        final JComponent c = child.swing();
        final int idx = (index < 0 || index >= contentPanel.getComponentCount()) ? contentPanel.getComponentCount() : index;
        GridBagConstraints gc = buildConstraints(child, idx);
        SwingBridge.runOnEdt(() -> {
            contentPanel.add(c, gc, idx);
            contentPanel.revalidate();
            contentPanel.repaint();
            getViewTreeObserver().dispatchOnGlobalLayout();
            child.getViewTreeObserver().dispatchOnGlobalLayout();
        });
    }

    protected GridBagConstraints buildConstraints(View child, int idx) {
        GridBagConstraints gc = new GridBagConstraints();
        ViewGroup.LayoutParams lp = child.getLayoutParams();
        int w = lp != null ? lp.width : ViewGroup.LayoutParams.WRAP_CONTENT;
        int h = lp != null ? lp.height : ViewGroup.LayoutParams.WRAP_CONTENT;
        boolean horiz = layoutOrientation() == 0;
        if (horiz) {
            gc.gridx = idx; gc.gridy = 0;
            gc.weightx = (w == -1 || (lp instanceof android.widget.LinearLayout.LayoutParams && ((android.widget.LinearLayout.LayoutParams) lp).weight > 0)) ? 1.0 : 0.0;
            gc.weighty = h == -1 ? 1.0 : 0.0;
            gc.fill = (w == -1 && h == -1) ? GridBagConstraints.BOTH : (w == -1 ? GridBagConstraints.HORIZONTAL : (h == -1 ? GridBagConstraints.VERTICAL : GridBagConstraints.HORIZONTAL));
            if (w == -2) { gc.fill = GridBagConstraints.HORIZONTAL; gc.weightx = 0.0; }
        } else {
            gc.gridx = 0; gc.gridy = idx;
            gc.weightx = w == -1 ? 1.0 : 0.15;
            gc.weighty = h == -1 ? 1.0 : 0.0;
            gc.fill = (w == -1 || w == -2) ? GridBagConstraints.HORIZONTAL : GridBagConstraints.NONE;
            if (h == -1) gc.fill = GridBagConstraints.BOTH;
        }
        gc.anchor = GridBagConstraints.CENTER;
        int ml = 0, mt = 0, mr = 0, mb = 0;
        if (lp instanceof ViewGroup.MarginLayoutParams) {
            ViewGroup.MarginLayoutParams m = (ViewGroup.MarginLayoutParams) lp;
            ml = m.leftMargin; mt = m.topMargin; mr = m.rightMargin; mb = m.bottomMargin;
        }
        gc.insets = new Insets(mt, ml, mb, mr);
        if (w >= 0 || h >= 0) {
            int pw = w >= 0 ? Math.max(1, w) : Math.max(1, cWidthHint(child));
            int ph = h >= 0 ? Math.max(1, h) : Math.max(24, cHeightHint(child));
            cPreferredSize(child, pw, ph);
        }
        return gc;
    }

    private int cWidthHint(View child) {
        return child instanceof android.widget.ImageView ? 280 : 60;
    }
    private int cHeightHint(View child) {
        return child instanceof android.widget.ImageView ? 280 : 34;
    }
    private void cPreferredSize(View child, int pw, int ph) {
        JComponent comp = child.swing();
        java.awt.Dimension pref = comp.getPreferredSize();
        int fw = pw > 0 ? pw : Math.max(pref.width, 1);
        int fh = ph > 0 ? ph : Math.max(pref.height, 24);
        if (comp instanceof javax.swing.JButton) fw = Math.max(pw > 0 ? pw : 0, Math.max(pref.width, 70));
        java.awt.Dimension d = new java.awt.Dimension(Math.min(1000, fw), Math.min(900, fh));
        comp.setPreferredSize(d);
        comp.setMinimumSize(new java.awt.Dimension(Math.min(100, fw), Math.min(32, fh)));
    }

    public void addView(View child) { addView(child, children.size(), child.getLayoutParams()); }
    public void addView(View child, int index) { addView(child, index, child.getLayoutParams()); }
    public void addView(View child, ViewGroup.LayoutParams params) { addView(child, children.size(), params); }
    public void addView(View child, int index, ViewGroup.LayoutParams params) {
        if (child == null) return;
        if (params != null) child.setLayoutParams(params);
        if (child.parent != null) child.parent.removeView(child);
        child.parent = this;
        int i = (index < 0 || index > children.size()) ? children.size() : index;
        children.add(i, child);
        addChildSwing(child, i);
    }
    public void removeView(View view) {
        int idx = children.indexOf(view);
        if (idx < 0) return;
        children.remove(idx);
        view.parent = null;
        final JComponent c = view.peerOrNull();
        SwingBridge.runOnEdt(() -> {
            if (c != null && contentPanel != null) contentPanel.remove(c);
            if (contentPanel != null) { contentPanel.revalidate(); contentPanel.repaint(); }
        });
    }
    public void removeViewAt(int index) { if (index >= 0 && index < children.size()) removeView(children.get(index)); }
    public void removeAllViews() {
        for (View v : new ArrayList<>(children)) v.parent = null;
        children.clear();
        SwingBridge.runOnEdt(() -> {
            if (contentPanel != null) { contentPanel.removeAll(); contentPanel.revalidate(); contentPanel.repaint(); }
        });
    }
    public int getChildCount() { return children.size(); }
    public View getChildAt(int index) { return index >= 0 && index < children.size() ? children.get(index) : null; }
    public int indexOfChild(View child) { return children.indexOf(child); }
    public void setDescendantFocusability(int focusability) { this.descendantFocusability = focusability; }
    public void setOnHierarchyChangeListener(Object listener) {}

    @Override public android.view.View findViewById(int id) {
        android.view.View r = super.findViewById(id);
        if (r != null) return r;
        for (View c : children) {
            android.view.View f = c.findViewById(id);
            if (f != null) return f;
        }
        return null;
    }
    @Override public android.view.View findViewWithTag(Object tag) {
        android.view.View r = super.findViewWithTag(tag);
        if (r != null) return r;
        for (View c : children) {
            android.view.View f = c.findViewWithTag(tag);
            if (f != null) return f;
        }
        return null;
    }

    public static class LayoutParams {
        public static final int FILL_PARENT = -1;
        public static final int MATCH_PARENT = -1;
        public static final int WRAP_CONTENT = -2;
        public int width;
        public int height;
        public LayoutParams(int width, int height) { this.width = width; this.height = height; }
        public LayoutParams(Context c, AttributeSet attrs) {}
        public LayoutParams(LayoutParams source) { this.width = source.width; this.height = source.height; }
    }
    public static class MarginLayoutParams extends LayoutParams {
        public int leftMargin, topMargin, rightMargin, bottomMargin;
        public MarginLayoutParams(int width, int height) { super(width, height); }
        public MarginLayoutParams(Context c, AttributeSet attrs) { super(c, attrs); }
        public MarginLayoutParams(LayoutParams source) { super(source); }
        public void setMargins(int left, int top, int right, int bottom) { leftMargin = left; topMargin = top; rightMargin = right; bottomMargin = bottom; }
    }
}
