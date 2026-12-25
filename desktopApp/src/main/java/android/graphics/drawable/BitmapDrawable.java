package android.graphics.drawable;
import android.graphics.Bitmap;
public class BitmapDrawable extends Drawable {
    private final Bitmap bitmap;
    public BitmapDrawable() { this.bitmap = null; }
    public BitmapDrawable(Bitmap bitmap) { this.bitmap = bitmap; }
    public BitmapDrawable(Object res, Bitmap bitmap) { this.bitmap = bitmap; }
    public Bitmap getBitmap() { return bitmap; }
}
