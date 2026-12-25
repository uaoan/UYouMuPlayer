package android.widget;
import android.content.Context;
import android.text.Editable;
import android.util.AttributeSet;
import android.view.View;
import javax.swing.JTextField;

public class EditText extends TextView {
    public EditText(Context context) { super(context); }
    public EditText(Context context, AttributeSet attrs) { super(context, attrs); }
    public EditText(Context context, AttributeSet attrs, int defStyleAttr) { super(context, attrs); }

    @Override protected javax.swing.JComponent createPeer() {
        JTextField tf = new JTextField(String.valueOf(text), 18);
        tf.setFont(tf.getFont().deriveFont(Math.max(11f, textSize)));
        tf.setBorder(javax.swing.BorderFactory.createCompoundBorder(
            javax.swing.BorderFactory.createLineBorder(new java.awt.Color(0xFFBBBBBB, true), 1),
            javax.swing.BorderFactory.createEmptyBorder(6, 8, 6, 8)));
        tf.addCaretListener(e -> { text = tf.getText(); });
        return tf;
    }

    @Override public Editable getText() {
        final String s = swing() instanceof JTextField ? ((JTextField) swing()).getText() : String.valueOf(text);
        text = s;
        return new Editable() {
            public int length() { return s.length(); }
            public char charAt(int i) { return s.charAt(i); }
            public CharSequence subSequence(int a, int b) { return s.substring(a, b); }
            public Editable append(CharSequence t) { setText(s + t); return this; }
            @Override public String toString() { return s; }
        };
    }

    public void setSelection(int index) { if (swing() instanceof JTextField) try { ((JTextField) swing()).setCaretPosition(Math.max(0, Math.min(index, ((JTextField) swing()).getText().length()))); } catch (Exception ignored) {} }
    public void setSelection(int start, int stop) { if (swing() instanceof JTextField) try { ((JTextField) swing()).select(start, stop); } catch (Exception ignored) {} }
    public void selectAll() { if (swing() instanceof JTextField) ((JTextField) swing()).selectAll(); }
    public void addTextChangedListener(Object watcher) {}
    public void removeTextChangedListener(Object watcher) {}
}
