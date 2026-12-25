package android.widget;
import android.content.Context;
import android.util.AttributeSet;
import javax.swing.JComponent;
import javax.swing.JScrollPane;

public class HorizontalScrollView extends FrameLayout {
    private JScrollPane scrollPane;
    public HorizontalScrollView(Context context) { super(context); }
    public HorizontalScrollView(Context context, AttributeSet attrs) { super(context, attrs); }

    @Override protected JComponent wrapContainer(JComponent inner) {
        scrollPane = new JScrollPane(inner, JScrollPane.VERTICAL_SCROLLBAR_NEVER, JScrollPane.HORIZONTAL_SCROLLBAR_AS_NEEDED);
        scrollPane.setBorder(null);
        scrollPane.getViewport().setBackground(java.awt.Color.WHITE);
        return scrollPane;
    }
    public void smoothScrollTo(int x, int y) { scrollTo(x, y); }
    public void scrollTo(int x, int y) {
        if (scrollPane != null) javax.swing.SwingUtilities.invokeLater(() -> scrollPane.getViewport().setViewPosition(new java.awt.Point(x, y)));
    }
}
