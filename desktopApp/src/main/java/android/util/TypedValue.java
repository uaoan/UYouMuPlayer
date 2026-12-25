package android.util;
public class TypedValue {
    public static final int TYPE_DIMENSION = 5;
    public static final int TYPE_FLOAT = 4;
    public static final int TYPE_INT_DEC = 16;
    public static final int COMPLEX_UNIT_PX = 0;
    public static final int COMPLEX_UNIT_DIP = 1;
    public static final int COMPLEX_UNIT_SP = 2;
    public int type;
    public int data;
    public int resourceId;
    public static float applyDimension(int unit, float value, DisplayMetrics metrics) {
        switch (unit) { case COMPLEX_UNIT_PX: return value; case COMPLEX_UNIT_DIP: case COMPLEX_UNIT_SP: return value * metrics.density; default: return value; }
    }
}