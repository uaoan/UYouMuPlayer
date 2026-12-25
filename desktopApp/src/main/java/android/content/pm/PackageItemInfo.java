package android.content.pm;
public class PackageItemInfo {
    public String name = "";
    public String packageName = "com.umovie.app";
    public int labelRes = 0;
    public CharSequence nonLocalizedLabel = null;
    public int icon = 0;
    public CharSequence loadLabel(PackageManager pm) { return nonLocalizedLabel != null ? nonLocalizedLabel : name; }
    public Object loadIcon(PackageManager pm) { return null; }
    public android.os.Bundle metaData = new android.os.Bundle();
    public android.content.res.XmlResourceParser loadXmlMetaData(PackageManager pm, String name) { return null; }
}