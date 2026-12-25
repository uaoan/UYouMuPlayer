package android.widget;
import android.content.Context;
import android.content.res.ColorStateList;
import android.text.Editable;
import android.util.AttributeSet;
import android.view.Gravity;
import android.view.SwingBridge;
import javax.swing.JComponent;
import java.awt.Font;

public class TextView extends android.view.View {
    protected CharSequence text = "";
    protected float textSize = 14f;
    protected int textColor = 0xFF222222;
    protected int gravity = Gravity.LEFT | Gravity.CENTER_VERTICAL;
    protected CharSequence hint = "";

    public TextView(Context context) { super(context); }
    public TextView(Context context, AttributeSet attrs) { super(context, attrs); }
    public TextView(Context context, AttributeSet attrs, int defStyleAttr) { super(context); }

    protected JComponent createPeer() {
        SwingBridge.SwingLabel l = new SwingBridge.SwingLabel(String.valueOf(text));
        l.setForeground(new java.awt.Color(textColor, true));
        l.setFont(l.getFont().deriveFont(Font.PLAIN, Math.max(10f, textSize)));
        applySwingAlignment(l);
        if (getLayoutParams() != null && getLayoutParams().width == -1) {
            l.setHorizontalTextPosition(javax.swing.SwingConstants.LEFT);
        }
        return l;
    }

    protected void applySwingAlignment(javax.swing.JLabel l) {
        int h = gravity & 0x07;
        if (h == Gravity.CENTER_HORIZONTAL || h == Gravity.RIGHT) l.setHorizontalAlignment(h == Gravity.RIGHT ? javax.swing.SwingConstants.RIGHT : javax.swing.SwingConstants.CENTER);
        else l.setHorizontalAlignment(javax.swing.SwingConstants.LEFT);
    }

    public void setText(CharSequence text) {
        this.text = text == null ? "" : text;
        if (swing() instanceof javax.swing.JLabel) {
            ((javax.swing.JLabel) swing()).setText(String.valueOf(this.text));
        } else if (swing() instanceof javax.swing.text.JTextComponent) {
            ((javax.swing.text.JTextComponent) swing()).setText(String.valueOf(this.text));
        }
    }
    public void setText(int resId) { setText(""); }
    public CharSequence getText() {
        if (this instanceof EditText && swing() instanceof javax.swing.text.JTextComponent) {
            return ((javax.swing.text.JTextComponent) swing()).getText();
        }
        return text;
    }
    public void setTextSize(float size) { setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, size); }
    public void setTextSize(int unit, float size) {
        float px = android.util.TypedValue.applyDimension(unit, size, getResources().getDisplayMetrics());
        if (px > 4f && px < 72f) textSize = px;
        if (swing() instanceof javax.swing.JComponent) {
            Font f = swing().getFont();
            swing().setFont(f.deriveFont(Math.max(9f, textSize)));
            swing().revalidate();
        }
    }
    public float getTextSize() { return textSize; }
    public void setTextColor(int color) {
        textColor = color;
        if (swing() instanceof javax.swing.JLabel) ((javax.swing.JLabel) swing()).setForeground(new java.awt.Color(color, true));
    }
    public void setTextColor(ColorStateList colors) { if (colors != null) setTextColor(colors.getDefaultColor()); }
    public ColorStateList getTextColors() { return ColorStateList.valueOf(textColor); }
    public void setHint(CharSequence hint) { this.hint = hint == null ? "" : hint; if (swing() instanceof javax.swing.text.JTextComponent) { if (this.text.length() == 0) ((javax.swing.text.JTextComponent) swing()).setText(this.hint.toString()); } }
    public CharSequence getHint() { return hint; }
    public void setHintTextColor(int color) {}
    public void setGravity(int gravity) { this.gravity = gravity; if (swing() instanceof javax.swing.JLabel) applySwingAlignment((javax.swing.JLabel) swing()); }
    public void setSingleLine(boolean singleLine) {}
    public void setSingleLine() {}
    public void setMaxLines(int maxlines) {}
    public void setLines(int lines) {}
    public void setInputType(int type) {}
    public void setEllipsize(Object where) {}
    public void setTypeface(Object tf) {}

    public static class BufferType { public static final BufferType NORMAL = new BufferType(), SPANNABLE = new BufferType(), EDITABLE = new BufferType(); }
}
