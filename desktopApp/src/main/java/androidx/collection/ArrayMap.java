package androidx.collection;
import java.util.LinkedHashMap;
public class ArrayMap<K, V> extends LinkedHashMap<K, V> {
    public ArrayMap() { super(); }
    public ArrayMap(int capacity) { super(capacity); }
}