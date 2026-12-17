package android.content;

import android.net.Uri;

/** Windows(JVM) 端最小 Intent 桩：部分爬虫 jar 在初始化时会触发 Intent 类校验。 */
public class Intent {
    private String action = "";
    private Uri data;
    private int flags;

    public Intent() {}
    public Intent(String action) { this.action = action; }
    public Intent(String action, Uri uri) { this.action = action; this.data = uri; }

    public String getAction() { return action; }
    public Intent setAction(String action) { this.action = action; return this; }
    public Uri getData() { return data; }
    public Intent setData(Uri data) { this.data = data; return this; }
    public Intent addFlags(int flags) { this.flags |= flags; return this; }
    public Intent setFlags(int flags) { this.flags = flags; return this; }
    public int getFlags() { return flags; }
    public Intent addCategory(String category) { return this; }
    public Intent putExtra(String name, String value) { return this; }
    public Intent putExtra(String name, int value) { return this; }
    public Intent putExtra(String name, boolean value) { return this; }
    public String getStringExtra(String name) { return null; }
}
