package android.graphics;
public class Paint {
    public enum Style { FILL, STROKE, FILL_AND_STROKE }
    private int color = 0xFF000000;
    private Style style = Style.FILL;
    private float strokeWidth = 1f;
    private boolean antiAlias = true;
    private float textSize = 14f;
    public Paint() {}
    public Paint(int flags) {}
    public void setColor(int color) { this.color = color; }
    public int getColor() { return color; }
    public void setStyle(Style style) { this.style = style; }
    public Style getStyle() { return style; }
    public void setStrokeWidth(float width) { this.strokeWidth = width; }
    public float getStrokeWidth() { return strokeWidth; }
    public void setAntiAlias(boolean aa) { this.antiAlias = aa; }
    public boolean isAntiAlias() { return antiAlias; }
    public void setTextSize(float textSize) { this.textSize = textSize; }
    public float getTextSize() { return textSize; }
}
