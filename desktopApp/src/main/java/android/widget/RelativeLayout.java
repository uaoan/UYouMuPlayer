package android.widget;
import android.content.Context;
import android.util.AttributeSet;
import android.view.ViewGroup;
public class RelativeLayout extends ViewGroup {
    public static final String ALIGN_PARENT_LEFT = "layout_alignParentLeft";
    public static final String ALIGN_PARENT_TOP = "layout_alignParentTop";
    public static final String CENTER_HORIZONTAL = "layout_centerHorizontal";
    public static final String CENTER_VERTICAL = "layout_centerVertical";
    public RelativeLayout(Context context) { super(context); }
    public RelativeLayout(Context context, AttributeSet attrs) { super(context, attrs); }
    public void setGravity(int gravity) {}
    public static class LayoutParams extends ViewGroup.MarginLayoutParams {
        public LayoutParams(int width, int height) { super(width, height); }
        public LayoutParams(Context c, AttributeSet attrs) { super(c, attrs); }
        public void addRule(String verb) {}
        public void addRule(String verb, int anchor) {}
        public void removeRule(String verb) {}
    }
}
