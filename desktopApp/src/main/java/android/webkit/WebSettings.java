package android.webkit;
import android.content.Context;
public class WebSettings {
    public static final int LOAD_DEFAULT = -1, LOAD_CACHE_ONLY = 1, NEVER_CACHE = 2, LOAD_NO_CACHE = 2, LOAD_CACHE_ELSE_NETWORK = 0;
    public static final int TEXT_SIZE_NORMAL = 100;
    private String ua = getDefaultUserAgent(null);
    public static String getDefaultUserAgent(Context context) {
        return "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
    }
    public void setUserAgentString(String ua) { if (ua != null) this.ua = ua; }
    public String getUserAgentString() { return ua; }
    public void setJavaScriptEnabled(boolean flag) {}
    public void setJavaScriptCanOpenWindowsAutomatically(boolean flag) {}
    public void setDomStorageEnabled(boolean flag) {}
    public void setDatabaseEnabled(boolean flag) {}
    public void setAllowFileAccess(boolean flag) {}
    public void setAllowContentAccess(boolean flag) {}
    public void setCacheMode(int mode) {}
    public void setUseWideViewPort(boolean flag) {}
    public void setLoadWithOverviewMode(boolean flag) {}
    public void setBuiltInZoomControls(boolean flag) {}
    public void setDisplayZoomControls(boolean flag) {}
    public void setSupportZoom(boolean support) {}
    public void setLoadsImagesAutomatically(boolean flag) {}
    public void setBlockNetworkImage(boolean flag) {}
    public void setMediaPlaybackRequiresUserGesture(boolean require) {}
    public void setMixedContentMode(int mode) {}
    public void setTextSize(int size) {}
}