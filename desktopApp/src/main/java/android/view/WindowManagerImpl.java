package android.view;
import javax.swing.JDialog;
import javax.swing.JWindow;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class WindowManagerImpl implements WindowManager {
    private static final Display DISPLAY = new Display();
    private final Map<View, JWindow> windows = new ConcurrentHashMap<>();
    public Display getDefaultDisplay() { return DISPLAY; }
    public void addView(View view, ViewGroup.LayoutParams params) { addView(view, (Object) params); }
    public void addView(View view, Object params) {
        SwingBridge.runOnEdt(() -> {
            try {
                JWindow jw = new JWindow();
                jw.getContentPane().add(view.swing());
                jw.pack();
                jw.setAlwaysOnTop(true);
                jw.setVisible(true);
                windows.put(view, jw);
            } catch (Throwable t) { System.err.println("WindowManager addView error: " + t); }
        });
    }
    public void updateViewLayout(View view, ViewGroup.LayoutParams params) { if (windows.containsKey(view)) windows.get(view).pack(); }
    public void removeView(View view) { removeViewImmediate(view); }
    public void removeViewImmediate(View view) {
        SwingBridge.runOnEdt(() -> { JWindow jw = windows.remove(view); if (jw != null) jw.dispose(); });
    }
}
