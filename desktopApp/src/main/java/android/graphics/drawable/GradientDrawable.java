package android.graphics.drawable;
public class GradientDrawable extends Drawable {
    public static final int RECTANGLE = 0, OVAL = 1, LINE = 2, RING = 3;
    public static final int LINEAR_GRADIENT = 0, RADIAL_GRADIENT = 1, SWEEP_GRADIENT = 2;
    private int color = -1;
    private int[] colors = null;
    private float cornerRadius = 0f;
    private int strokeWidth = 0, strokeColor = 0;
    private int shape = RECTANGLE;
    public GradientDrawable() {}
    public GradientDrawable(int orientation, int[] colors) { this.colors = colors; }
    public void setColor(int color) { this.color = color; }
    public int getColor() { return color; }
    public void setColors(int[] colors) { this.colors = colors; }
    public int[] getColors() { return colors; }
    public void setCornerRadius(float radius) { this.cornerRadius = radius; }
    public float getCornerRadius() { return cornerRadius; }
    public void setStroke(int width, int color) { this.strokeWidth = width; this.strokeColor = color; }
    public int getStrokeWidth() { return strokeWidth; }
    public int getStrokeColor() { return strokeColor; }
    public void setShape(int shape) { this.shape = shape; }
    public int getShape() { return shape; }
    public void setGradientType(int gradient) {}
}
