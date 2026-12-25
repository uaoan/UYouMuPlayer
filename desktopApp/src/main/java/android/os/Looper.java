package android.os;

public class Looper {
    private static final ThreadLocal<Looper> LOCAL = new ThreadLocal<>();
    private static Looper mainLooper;
    private final Thread thread;

    private Looper(Thread t) { this.thread = t; }

    public static Looper getMainLooper() {
        synchronized (Looper.class) {
            if (mainLooper == null) mainLooper = new Looper(Thread.currentThread());
            return mainLooper;
        }
    }

    public static void prepare() {
        if (LOCAL.get() != null) throw new RuntimeException("Only one Looper may be created per thread");
        LOCAL.set(new Looper(Thread.currentThread()));
    }

    public static void prepareMainLooper() {
        synchronized (Looper.class) {
            if (mainLooper == null) mainLooper = new Looper(Thread.currentThread());
        }
    }

    public static Looper myLooper() { return LOCAL.get(); }
    public Thread getThread() { return thread; }
    public boolean isCurrentThread() { return Thread.currentThread() == thread; }

    public void quit() { LOCAL.remove(); }
    public void quitSafely() { LOCAL.remove(); }

    public static void loop() {
        Looper me = myLooper();
        if (me == null) me = getMainLooper();
        while (!Thread.currentThread().isInterrupted()) {
            try { Thread.sleep(5000L); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; }
        }
    }

    public static void setMyLooper(Looper looper) { if (looper == null) LOCAL.remove(); else LOCAL.set(looper); }
}
