package android.content;
public class ContextWrapper extends Context {
    private final Context base;
    public ContextWrapper(Context base) { this.base = base; }
    protected void attachBaseContext(Context base) {}
    public Context getBaseContext() { return base != null ? base : this; }
    @Override public Context getApplicationContext() { return base != null ? base.getApplicationContext() : this; }
}