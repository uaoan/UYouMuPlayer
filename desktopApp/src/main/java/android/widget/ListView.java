package android.widget;
import android.content.Context;
import android.util.AttributeSet;
public class ListView extends AdapterView<ListAdapter> {
    public ListView(Context context) { super(context); }
    public ListView(Context context, AttributeSet attrs) { super(context); }
    public void setChoiceMode(int choiceMode) {}
    public void setSelector(int resID) {}
}