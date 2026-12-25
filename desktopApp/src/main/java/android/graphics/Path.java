package android.graphics;
import java.awt.geom.Path2D;

public class Path {
    public enum FillType { WINDING, EVEN_ODD, INVERSE_WINDING, INVERSE_EVEN_ODD }
    public final Path2D.Float path = new Path2D.Float();
    private float curX, curY;
    public Path() { path.setWindingRule(Path2D.WIND_NON_ZERO); }
    public void moveTo(float x, float y) { path.moveTo(x, y); curX = x; curY = y; }
    public void lineTo(float x, float y) { path.lineTo(x, y); curX = x; curY = y; }
    public void cubicTo(float x1, float y1, float x2, float y2, float x3, float y3) {
        path.curveTo(x1, y1, x2, y2, x3, y3); curX = x3; curY = y3;
    }
    public void rLineTo(float dx, float dy) { path.lineTo(curX + dx, curY + dy); curX += dx; curY += dy; }
    public void close() { path.closePath(); }
    public void setFillType(FillType ft) { path.setWindingRule(ft == FillType.EVEN_ODD || ft == FillType.INVERSE_EVEN_ODD ? Path2D.WIND_EVEN_ODD : Path2D.WIND_NON_ZERO); }
    public void reset() { path.reset(); }
}
