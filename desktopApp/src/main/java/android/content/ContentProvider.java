package android.content;
public abstract class ContentProvider {
    private Context context;
    public ContentProvider() {}
    public ContentProvider(Context ctx) { this.context = ctx; }
    public Context getContext() { return context != null ? context : android.app.Application._instance; }
}