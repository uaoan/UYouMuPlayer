package android.webkit;
import android.content.Context;
public class WebView extends android.widget.FrameLayout {
    private final WebSettings settings = new WebSettings();
    public WebView(Context context) { super(context); }
    public void loadUrl(String url) {}
    public void loadUrl(String url, java.util.Map<String, String> additionalHttpHeaders) {}
    public void loadDataWithBaseURL(String baseUrl, String data, String mimeType, String encoding, String historyUrl) {}
    public void loadData(String data, String mimeType, String encoding) {}
    public void evaluateJavascript(String script, ValueCallback<String> resultCallback) { if (resultCallback != null) resultCallback.onReceiveValue(""); }
    public void destroy() {}
    public void stopLoading() {}
    public void goBack() {}
    public boolean canGoBack() { return false; }
    public void clearCache(boolean includeDiskFiles) {}
    public void clearHistory() {}
    public WebSettings getSettings() { return settings; }
    public void setWebViewClient(Object client) {}
    public void setWebChromeClient(Object client) {}
    public void setDownloadListener(Object listener) {}
}