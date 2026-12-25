package android.app;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
public class Activity extends ContextWrapper {
    private static final WindowManager WM = new android.view.WindowManagerImpl();
    private final Window window = new Window();
    private boolean finishing = false, destroyed = false;
    public Activity() { super(Application._instance); }
    public void onCreate(Bundle savedInstanceState) {}
    public void onResume() {}
    public void onPause() {}
    public void onDestroy() {}
    public void onStart() {}
    public void onStop() {}
    public void finish() { finishing = true; }
    public void finishAffinity() { finishing = true; }
    public boolean isFinishing() { return finishing; }
    public boolean isDestroyed() { return destroyed; }
    public void runOnUiThread(Runnable action) { if (action != null) android.view.SwingBridge.runOnEdt(action); }
    public void startActivity(Intent intent) { android.content.Context.openExternalIntent(intent); }
    public void startActivityForResult(Intent intent, int requestCode) { android.content.Context.openExternalIntent(intent); }
    public Window getWindow() { return window; }
    public WindowManager getWindowManager() { return WM; }
    public void setContentView(int layoutResID) {}
    public void setContentView(android.view.View view) {}
    public android.view.View findViewById(int id) { return null; }
    public void setRequestedOrientation(int requestedOrientation) {}
    public int getRequestedOrientation() { return -1; }
}
