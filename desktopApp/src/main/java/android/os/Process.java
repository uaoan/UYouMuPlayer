package android.os;

/** Windows(JVM) 端最小 Process 桩。 */
public class Process {
    public static int myPid() { return 0; }
    public static void killProcess(int pid) {}
}
