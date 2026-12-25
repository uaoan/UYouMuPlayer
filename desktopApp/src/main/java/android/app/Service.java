package android.app;
import android.content.Context;
public class Service extends Context {
    public void onCreate() {}
    public void onDestroy() {}
    public void startForeground(int id, Object notification) {}
    public void stopForeground(boolean removeNotification) {}
}