package android.widget;
import android.content.Context;
import android.util.AttributeSet;
import javax.swing.JComponent;
import javax.swing.JScrollPane;
import java.awt.BorderLayout;

public class ScrollView extends FrameLayout {
    private JScrollPane scrollPane;
    public ScrollView(Context context) { super(context); }
    public ScrollView(Context context, AttributeSet attrs) { super(context, attrs); }

    @Override protected JComponent wrapContainer(JComponent inner) {
        scrollPane = new JScrollPane(inner, JScrollPane.VERTICAL_SCROLLBAR_AS_NEEDED, JScrollPane.HORIZONTAL_SCROLLBAR_NEVER);
        scrollPane.setBorder(null);
        scrollPane.getViewport().setBackground(java.awt.Color.WHITE);
        return scrollPane;
    }
    public void smoothScrollTo(int x, int y) { scrollTo(x, y); }
    public void scrollTo(int x, int y) {
        if (scrollPane != null) javax.swing.SwingUtilities.invokeLater(() -> scrollPane.getViewport().setViewPosition(new java.awt.Point(x, y)));
    }
}
