package dalvik.system;
import java.net.URLClassLoader;
public class BaseDexClassLoader extends URLClassLoader {
    public BaseDexClassLoader(String dexPath, java.io.File optimizedDirectory, String librarySearchPath, ClassLoader parent) {
        super(toUrls(dexPath), parent);
    }
    protected BaseDexClassLoader(java.net.URL[] urls, ClassLoader parent) { super(urls, parent); }
    static java.net.URL[] toUrls(String dexPath) {
        try {
            java.util.List<java.net.URL> list = new java.util.ArrayList<>();
            if (dexPath != null) for (String p : dexPath.split(java.io.File.pathSeparator)) list.add(new java.io.File(p).toURI().toURL());
            return list.toArray(new java.net.URL[0]);
        } catch (Exception e) { return new java.net.URL[0]; }
    }
}