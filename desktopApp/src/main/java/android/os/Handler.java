package android.os;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import javax.swing.SwingUtilities;

public class Handler {
    private static final ScheduledExecutorService TIMER = Executors.newScheduledThreadPool(2, r -> {
        Thread t = new Thread(r, "android-handler-timer");
        t.setDaemon(true);
        return t;
    });
    private final Map<Object, ScheduledFuture<?>> futures = new ConcurrentHashMap<>();

    public interface Callback { boolean handleMessage(Message msg); }
    private final Callback callback;

    public Handler() { this.callback = null; }
    public Handler(Looper looper) { this.callback = null; }
    public Handler(Callback callback) { this.callback = callback; }

    public void handleMessage(Message msg) {}

    private void dispatchSafe(Runnable r, Message msg) {
        try {
            if (msg != null) {
                if (callback != null && callback.handleMessage(msg)) return;
                handleMessage(msg);
            } else if (r != null) {
                r.run();
            }
        } catch (Throwable t) {
            System.err.println("[Android-Handler] callback error (kept alive): " + t);
        }
    }

    public boolean post(final Runnable r) {
        if (r == null) return false;
        SwingUtilities.invokeLater(() -> dispatchSafe(r, null));
        return true;
    }

    public boolean postDelayed(final Runnable r, long delayMillis) {
        if (r == null) return false;
        final Handler self = this;
        try {
            ScheduledFuture<?> f = TIMER.schedule(() -> {
                futures.remove(r);
                SwingUtilities.invokeLater(() -> dispatchSafe(r, null));
            }, Math.max(0L, delayMillis), TimeUnit.MILLISECONDS);
            futures.put(r, f);
        } catch (Throwable ignored) {}
        return true;
    }

    public boolean sendMessage(Message msg) {
        if (msg == null) return false;
        SwingUtilities.invokeLater(() -> dispatchSafe(null, msg));
        return true;
    }
    public boolean sendMessageDelayed(Message msg, long delayMillis) {
        if (msg == null) return false;
        TIMER.schedule(() -> SwingUtilities.invokeLater(() -> dispatchSafe(null, msg)), Math.max(0L, delayMillis), TimeUnit.MILLISECONDS);
        return true;
    }
    public boolean sendEmptyMessage(int what) { return sendMessage(Message.obtain(what)); }
    public boolean hasMessages(int what) { return false; }
    public void removeCallbacks(Runnable r) {
        ScheduledFuture<?> f = r == null ? null : futures.remove(r);
        if (f != null) f.cancel(false);
    }
    public void removeCallbacksAndMessages(Object token) {
        for (ScheduledFuture<?> f : futures.values()) f.cancel(false);
        futures.clear();
    }
    public void removeMessages(int what) {}
}
