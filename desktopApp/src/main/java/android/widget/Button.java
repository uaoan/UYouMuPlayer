package android.widget;
import android.content.Context;
import android.util.AttributeSet;
import android.view.Gravity;
import android.view.SwingBridge;
import javax.swing.JButton;

public class Button extends TextView {
    public Button(Context context) { super(context); }
    public Button(Context context, AttributeSet attrs) { super(context, attrs); }
    public Button(Context context, AttributeSet attrs, int defStyleAttr) { super(context, attrs); }

    @Override protected javax.swing.JComponent createPeer() {
        JButton b = new SwingBridge.SwingButton(String.valueOf(text));
        b.setFont(b.getFont().deriveFont(Math.max(11f, textSize)));
        b.setForeground(new java.awt.Color(textColor, true));
        b.addActionListener(e -> performClick());
        return b;
    }

    @Override public void setText(CharSequence t) {
        this.text = t == null ? "" : t;
        if (swing() instanceof JButton) ((JButton) swing()).setText(String.valueOf(this.text));
    }
}
