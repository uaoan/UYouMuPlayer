package android.graphics.drawable;
import java.util.ArrayList;
import java.util.List;
public class StateListDrawable extends Drawable {
    private final List<Drawable> drawables = new ArrayList<>();
    public void addState(int[] stateSet, Drawable drawable) { if (drawable != null) drawables.add(drawable); }
    public Drawable getDefaultDrawable() {
        for (Drawable d : drawables) if (d != null) return d;
        return null;
    }
}
