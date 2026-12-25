package android.app;
import android.content.Context;
public class ProgressDialog extends AlertDialog {
    public static final int STYLE_SPINNER = 0;
    public static final int STYLE_HORIZONTAL = 1;
    private int progress = 0, max = 100;
    private String msg = "";
    public ProgressDialog(Context context) { super(context); }
    public ProgressDialog(Context context, int theme) { super(context, theme); }
    public void setProgress(int value) { progress = value; if (max > 0) setMessage(msg + " (" + progress + "/" + max + ")"); }
    public int getProgress() { return progress; }
    public void setMax(int max) { this.max = max; }
    public void setIndeterminate(boolean indeterminate) {}
    public void setMessage(CharSequence message) { msg = message == null ? "" : message.toString(); super.setMessage(msg); }
    public void setProgressStyle(int style) {}
    public static ProgressDialog show(Context context, CharSequence title, CharSequence message) { return show(context, title, message, false); }
    public static ProgressDialog show(Context context, CharSequence title, CharSequence message, boolean indeterminate) { ProgressDialog d = new ProgressDialog(context); d.setTitle(title); d.setMessage(message); d.show(); return d; }
    public static ProgressDialog show(Context context, CharSequence title, CharSequence message, boolean indeterminate, boolean cancelable) { ProgressDialog d = show(context, title, message, indeterminate); d.setCancelable(cancelable); return d; }
}
