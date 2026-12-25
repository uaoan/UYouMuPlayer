package android.app;
import android.content.Context;
import android.content.DialogInterface;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.util.LinkedHashMap;
import java.util.Map;

public class AlertDialog extends Dialog {
    private CharSequence message = null;
    private View customView = null;
    private final Map<Integer, DialogButton> buttons = new LinkedHashMap<>();
    private ListView listView;

    public AlertDialog(Context context) { super(context); }
    public AlertDialog(Context context, int themeResId) { super(context, themeResId); }

    private static class DialogButton extends Button {
        final AlertDialog owner;
        final int which;
        DialogInterface.OnClickListener dialogListener;
        boolean autoDismiss = true;
        private boolean internalSet = false;

        DialogButton(Context c, String text, AlertDialog owner, int which, DialogInterface.OnClickListener l) {
            super(c);
            this.owner = owner;
            this.which = which;
            this.dialogListener = l;
            setText(text);
            super.setOnClickListener(v -> {
                if (dialogListener != null) {
                    try { dialogListener.onClick(owner, which); } catch (Throwable t) { System.err.println("AlertDialog button error: " + t); }
                }
            });
        }

        @Override public void setOnClickListener(View.OnClickListener l) {
            if (!internalSet) autoDismiss = false; // Replacing listener via getButton() disables default auto-dismiss like Android
            super.setOnClickListener(l);
        }

        void wireDefaultListener() {
            internalSet = true;
            try {
                super.setOnClickListener(v -> {
                    if (dialogListener != null) {
                        try { dialogListener.onClick(owner, which); } catch (Throwable t) { System.err.println("AlertDialog button error: " + t); }
                    }
                });
            } finally { internalSet = false; }
        }

        @Override public boolean performClick() {
            boolean r = super.performClick();
            if (autoDismiss) owner.dismiss();
            return r;
        }
    }

    private DialogButton makeButton(int which, String label, DialogInterface.OnClickListener listener) {
        DialogButton b = new DialogButton(getContext(), label, this, which, listener);
        b.wireDefaultListener();
        buttons.put(which, b);
        return b;
    }

    private void setupBtn(int which, CharSequence label, DialogInterface.OnClickListener listener) {
        makeButton(which, label != null ? label.toString() : "", listener);
    }

    private LinearLayout.LayoutParams buttonLp() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lp.leftMargin = 6; lp.rightMargin = 6;
        return lp;
    }

    @Override protected View buildContentView() {
        LinearLayout root = new LinearLayout(getContext());
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(android.graphics.Color.WHITE);
        root.setPadding(24, 20, 24, 18);

        if (title != null && !title.isEmpty()) {
            TextView tv = new TextView(getContext());
            tv.setText(title);
            tv.setTextSize(16f);
            tv.setTextColor(0xFF222222);
            tv.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.CENTER_VERTICAL);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = 12;
            tv.setLayoutParams(lp);
            root.addView(tv, lp);
        }
        if (message != null && message.length() > 0) {
            TextView tv = new TextView(getContext());
            tv.setText(message);
            tv.setTextSize(14f);
            tv.setGravity(Gravity.CENTER_HORIZONTAL);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = 14;
            tv.setLayoutParams(lp);
            root.addView(tv, lp);
        }
        View cv = contentView != null ? contentView : customView;
        if (cv != null) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = 10;
            cv.setLayoutParams(lp);
            root.addView(cv, lp);
        }
        LinearLayout bar = new LinearLayout(getContext());
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        barLp.topMargin = 10;
        DialogButton neu = buttons.get(DialogInterface.BUTTON_NEUTRAL);
        DialogButton neg = buttons.get(DialogInterface.BUTTON_NEGATIVE);
        DialogButton pos = buttons.get(DialogInterface.BUTTON_POSITIVE);
        if (neu != null) bar.addView(neu, buttonLp());
        if (neg != null) bar.addView(neg, buttonLp());
        if (pos != null) bar.addView(pos, buttonLp());
        if (bar.getChildCount() > 0) root.addView(bar, barLp);
        return root;
    }

    public void setMessage(CharSequence message) { this.message = message; }
    public Button getButton(int whichButton) {
        DialogButton b = buttons.get(whichButton);
        if (b == null) {
            String label = whichButton == DialogInterface.BUTTON_POSITIVE ? "确定" : whichButton == DialogInterface.BUTTON_NEGATIVE ? "取消" : "OK";
            b = new DialogButton(getContext(), label, this, whichButton, null);
            buttons.put(whichButton, b);
        }
        return b;
    }
    public ListView getListView() { if (listView == null) listView = new ListView(getContext()); return listView; }

    public static class Builder {
        private final Context context;
        private CharSequence title, message;
        private CharSequence posText, negText, neuText;
        private DialogInterface.OnClickListener posListener, negListener, neuListener;
        private View view;
        private boolean cancelable = true;
        private DialogInterface.OnCancelListener onCancel;
        private DialogInterface.OnDismissListener onDismiss;

        public Builder(Context context) { this.context = context != null ? context : Application._instance; }
        public Builder setTitle(CharSequence title) { this.title = title; return this; }
        public Builder setTitle(int titleId) { return this; }
        public Builder setMessage(CharSequence message) { this.message = message; return this; }
        public Builder setMessage(int messageId) { return this; }
        public Builder setPositiveButton(CharSequence text, DialogInterface.OnClickListener listener) { posText = text; posListener = listener; return this; }
        public Builder setPositiveButton(int textId, DialogInterface.OnClickListener listener) { posListener = listener; posText = "确定"; return this; }
        public Builder setNegativeButton(CharSequence text, DialogInterface.OnClickListener listener) { negText = text; negListener = listener; return this; }
        public Builder setNegativeButton(int textId, DialogInterface.OnClickListener listener) { negListener = listener; negText = "取消"; return this; }
        public Builder setNeutralButton(CharSequence text, DialogInterface.OnClickListener listener) { neuText = text; neuListener = listener; return this; }
        public Builder setNeutralButton(int textId, DialogInterface.OnClickListener listener) { neuListener = listener; neuText = "OK"; return this; }
        public Builder setCancelable(boolean cancelable) { this.cancelable = cancelable; return this; }
        public Builder setView(View view) { this.view = view; return this; }
        public Builder setView(int layoutResId) { return this; }
        public Builder setIcon(int iconId) { return this; }
        public Builder setOnCancelListener(DialogInterface.OnCancelListener listener) { this.onCancel = listener; return this; }
        public Builder setOnDismissListener(DialogInterface.OnDismissListener listener) { this.onDismiss = listener; return this; }
        public Builder setItems(CharSequence[] items, DialogInterface.OnClickListener listener) { return this; }
        public Builder setSingleChoiceItems(CharSequence[] items, int checkedItem, DialogInterface.OnClickListener listener) { return this; }
        public Builder setMultiChoiceItems(CharSequence[] items, boolean[] checkedItems, DialogInterface.OnMultiChoiceClickListener listener) { return this; }
        public Builder setAdapter(android.widget.ListAdapter adapter, DialogInterface.OnClickListener listener) { return this; }

        public AlertDialog create() {
            AlertDialog d = new AlertDialog(context);
            d.setTitle(title);
            d.setMessage(message);
            d.customView = view;
            d.setCancelable(cancelable);
            d.setOnCancelListener(onCancel);
            d.setOnDismissListener(onDismiss);
            if (posText != null || posListener != null) d.setupBtn(DialogInterface.BUTTON_POSITIVE, posText != null ? posText : "确定", posListener);
            if (negText != null || negListener != null) d.setupBtn(DialogInterface.BUTTON_NEGATIVE, negText != null ? negText : "取消", negListener);
            if (neuText != null || neuListener != null) d.setupBtn(DialogInterface.BUTTON_NEUTRAL, neuText != null ? neuText : "OK", neuListener);
            return d;
        }
        public AlertDialog show() { AlertDialog d = create(); d.show(); return d; }
    }
}
