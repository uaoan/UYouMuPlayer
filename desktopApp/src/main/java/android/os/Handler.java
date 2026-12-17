package android.os;

/** Windows(JVM) 端最小 Handler 桩：同步/忽略延迟执行，避免阻塞爬虫初始化。 */
public class Handler {
    public Handler() {}
    public Handler(Looper looper) {}
    public boolean post(Runnable r) { try { r.run(); } catch (Throwable ignored) {} return true; }
    public boolean postDelayed(Runnable r, long delay) { return true; }
    public void removeCallbacks(Runnable r) {}
    public void removeCallbacksAndMessages(Object token) {}
}
