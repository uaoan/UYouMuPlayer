package android.graphics.drawable;
public class Drawable {
    public static class ConstantState { public Drawable newDrawable() { return new Drawable(); } }
    private int alpha = 255;
    public void setBounds(int left, int top, int right, int bottom) {}
    public void setAlpha(int alpha) { this.alpha = alpha; }
    public int getAlpha() { return alpha; }
    public void setColorFilter(int color, Object mode) {}
    public void clearColorFilter() {}
    public ConstantState getConstantState() { return new ConstantState() { @Override public Drawable newDrawable() { return Drawable.this; } }; }
}
