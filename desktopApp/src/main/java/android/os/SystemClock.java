package android.os;
public class SystemClock {
    public static long elapsedRealtime() { return System.nanoTime() / 1000000L; }
    public static long uptimeMillis() { return elapsedRealtime(); }
    public static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
}