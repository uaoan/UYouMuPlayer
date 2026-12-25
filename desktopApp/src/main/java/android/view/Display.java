package android.view;
import android.util.DisplayMetrics;
public class Display {
    public void getMetrics(DisplayMetrics outMetrics) { if (outMetrics != null) { outMetrics.widthPixels = 1920; outMetrics.heightPixels = 1080; } }
    public void getRealMetrics(DisplayMetrics outMetrics) { getMetrics(outMetrics); }
    public int getWidth() { return 1920; }
    public int getHeight() { return 1080; }
    public int getRotation() { return Surface.ROTATION_0; }
}