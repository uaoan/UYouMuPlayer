package android.widget;
import android.content.Context;
import android.view.ViewGroup;
public class AdapterView<T extends ListAdapter> extends ViewGroup {
    public interface OnItemClickListener { void onItemClick(AdapterView<?> parent, android.view.View view, int position, long id); }
    public interface OnItemLongClickListener { boolean onItemLongClick(AdapterView<?> parent, android.view.View view, int position, long id); }
    public AdapterView(Context context) { super(context); }
    public void setOnItemClickListener(OnItemClickListener listener) {}
    public void setOnItemLongClickListener(OnItemLongClickListener listener) {}
    public void setAdapter(T adapter) {}
    public Object getItemAtPosition(int position) { return null; }
}