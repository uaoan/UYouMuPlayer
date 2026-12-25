package android.os;
import java.util.concurrent.Executor;
public abstract class AsyncTask<Params, Progress, Result> {
    public static final Executor SERIAL_EXECUTOR = new Executor() { public void execute(Runnable r) { r.run(); } };
    public static final Executor THREAD_POOL_EXECUTOR = SERIAL_EXECUTOR;
    protected void onPreExecute() {}
    protected abstract Result doInBackground(Params... params);
    protected void onProgressUpdate(Progress... values) {}
    protected void onPostExecute(Result result) {}
    protected void onCancelled(Result result) {}
    protected void onCancelled() {}
    @SafeVarargs @SuppressWarnings("unchecked") public final AsyncTask<Params, Progress, Result> execute(Params... params) { onPreExecute(); Result r = doInBackground(params); onPostExecute(r); return this; }
    public final AsyncTask<Params, Progress, Result> executeOnExecutor(Executor exec, Params... params) { onPreExecute(); Result r = doInBackground(params); onPostExecute(r); return this; }
    public final boolean cancel(boolean mayInterruptIfRunning) { onCancelled(); return true; }
    public boolean isCancelled() { return false; }
    public final boolean isFinished() { return true; }
    protected final void publishProgress(Progress... values) { onProgressUpdate(values); }
}