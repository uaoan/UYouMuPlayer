package android.view;
public interface WindowManager extends ViewManager {
    Display getDefaultDisplay();
    void addView(View view, Object params);
    void removeView(View view);
    void removeViewImmediate(View view);

    public static class LayoutParams extends ViewGroup.MarginLayoutParams {
        public static final int TYPE_APPLICATION = 2;
        public static final int TYPE_APPLICATION_OVERLAY = 2038;
        public static final int TYPE_APPLICATION_ATTACHED_DIALOG = 1003;
        public static final int TYPE_PRIORITY_PHONE = 2007;
        public static final int TYPE_SYSTEM_ALERT = 2003;
        public static final int FLAG_NOT_FOCUSABLE = 0x00000008;
        public static final int FLAG_NOT_TOUCHABLE = 0x00000010;
        public static final int FLAG_NOT_TOUCH_MODAL = 0x00000020;
        public static final int FLAG_LAYOUT_IN_SCREEN = 0x00000100;
        public static final int FLAG_FULLSCREEN = 0x00000400;
        public static final int FLAG_KEEP_SCREEN_ON = 0x00000080;
        public static final int FLAG_DIM_BEHIND = 0x00000002;
        public static final int FLAG_TRANSLUCENT_STATUS = 0x04000000;
        public static final int SOFT_INPUT_ADJUST_RESIZE = 16;
        public static final int SOFT_INPUT_ADJUST_PAN = 32;
        public static final int SOFT_INPUT_STATE_ALWAYS_HIDDEN = 3;
        public static final int GRAVITY_TOP = 0x30;
        public static final int GRAVITY_BOTTOM = 0x50;
        public static final int GRAVITY_CENTER = 0x11;
        public int flags;
        public int gravity;
        public float alpha = 1.0f;
        public float dimAmount = 0.5f;
        public int y = 0;
        public int softInputMode;
        public int type;
        public CharSequence packageName;
        public LayoutParams() { super(MATCH_PARENT, WRAP_CONTENT); }
        public LayoutParams(int w, int h) { super(w, h); }
        public LayoutParams(int w, int h, int type, int flags, int format) { super(w, h); this.type = type; this.flags = flags; }
        public void copyFrom(LayoutParams o) {
            if (o == null) return;
            this.width = o.width; this.height = o.height; this.flags = o.flags; this.gravity = o.gravity;
            this.alpha = o.alpha; this.dimAmount = o.dimAmount; this.y = o.y; this.softInputMode = o.softInputMode; this.type = o.type;
        }
    }
}
