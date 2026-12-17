package android.app;

import android.content.Context;

/** Windows(JVM) 端最小 Application 桩。 */
public class Application extends Context {
    public static Application _instance = new Application();
    public void onCreate() {}
    public void onTerminate() {}
}