package android.app;
import android.content.Context;
import android.os.Bundle;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
public class Application extends Context {
    public static Application _instance = new Application();
    private static final List<ActivityLifecycleCallbacks> CALLBACKS = new CopyOnWriteArrayList<>();
    public Application() { Context.ApplicationContextHolder.app = this; }
    @Override public Context getApplicationContext() { return this; }
    public void onCreate() {}
    public void onTerminate() {}
    public void registerActivityLifecycleCallbacks(ActivityLifecycleCallbacks callback) { if (callback != null) CALLBACKS.add(callback); }
    public void unregisterActivityLifecycleCallbacks(ActivityLifecycleCallbacks callback) { CALLBACKS.remove(callback); }
    public interface ActivityLifecycleCallbacks {
        void onActivityCreated(Activity activity, Bundle savedInstanceState);
        void onActivityStarted(Activity activity);
        void onActivityResumed(Activity activity);
        void onActivityPaused(Activity activity);
        void onActivityStopped(Activity activity);
        void onActivitySaveInstanceState(Activity activity, Bundle outState);
        void onActivityDestroyed(Activity activity);
    }
}