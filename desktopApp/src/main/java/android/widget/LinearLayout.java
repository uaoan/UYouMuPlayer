package android.widget;
import android.content.Context;
import android.util.AttributeSet;
import android.view.ViewGroup;
public class LinearLayout extends ViewGroup {
    public static final int HORIZONTAL = 0;
    public static final int VERTICAL = 1;
    private int orientation = VERTICAL;
    private int gravity = -1;
    public LinearLayout(Context context) { super(context); }
    public LinearLayout(Context context, AttributeSet attrs) { super(context, attrs); }
    public LinearLayout(Context context, AttributeSet attrs, int defStyleAttr) { super(context, attrs, defStyleAttr); }
    public void setOrientation(int orientation) {
        this.orientation = orientation;
        if (contentPanel != null) {
            contentPanel.removeAll();
            for (int i = 0; i < children.size(); i++) {
                android.view.View c = children.get(i);
                contentPanel.add(c.swing(), buildConstraints(c, i), i);
            }
            contentPanel.revalidate();
            contentPanel.repaint();
        }
    }
    @Override protected int layoutOrientation() { return orientation; }
    public int getOrientation() { return orientation; }
    public void setGravity(int gravity) { this.gravity = gravity; }
    public void setWeightSum(float weightSum) {}
    public void setBaselineAligned(boolean baselineAligned) {}
    public void setDividerPadding(int dividerPadding) {}
    public void setShowDividers(int showDividers) {}
    public void setDividerDrawable(Object divider) {}
    public static class LayoutParams extends ViewGroup.MarginLayoutParams {
        public float weight;
        public int gravity = -1;
        public LayoutParams(int width, int height) { super(width, height); }
        public LayoutParams(int width, int height, float weight) { super(width, height); this.weight = weight; }
        public LayoutParams(Context c, AttributeSet attrs) { super(c, attrs); }
        public LayoutParams(ViewGroup.LayoutParams source) { super(source); }
    }
}
