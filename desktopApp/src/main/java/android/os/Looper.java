package android.os;

/** Windows(JVM) 端最小 Looper 桩。 */
public class Looper {
    private static final Looper MAIN = new Looper();
    public static Looper getMainLooper() { return MAIN; }
    public static void prepare() {}
    public static void loop() {}
}
