package android.view;
public class KeyEvent {
    public static final int ACTION_DOWN = 0, ACTION_UP = 1, ACTION_MULTIPLE = 2;
    public static final int KEYCODE_BACK = 4, KEYCODE_ENTER = 66, KEYCODE_DPAD_CENTER = 23, KEYCODE_DPAD_UP = 19, KEYCODE_DPAD_DOWN = 20, KEYCODE_DPAD_LEFT = 21, KEYCODE_DPAD_RIGHT = 22, KEYCODE_MENU = 82, KEYCODE_ESCAPE = 111, KEYCODE_HOME = 3, KEYCODE_VOLUME_UP = 24, KEYCODE_VOLUME_DOWN = 25;
    private int keyCode;
    private int action;
    public KeyEvent() {}
    public KeyEvent(int action, int code) { this.action = action; this.keyCode = code; }
    public int getKeyCode() { return keyCode; }
    public int getAction() { return action; }
    public boolean isSystem() { return false; }
}