package com.github.catvod.crawler;

/** 兼容桩：部分爬虫会接收 SpiderApi，本应用只实现最基本的方法。 */
public class SpiderApi {
    public String getAddress(boolean local) { return ""; }
    public String getPort() { return ""; }
    public void log(String msg) { SpiderDebug.log(msg); }
    public int getScreenOrientation() { return 0; }
    public String getRaw(String key) { return ""; }
    public String webParse(String url, String flag) { return ""; }
}