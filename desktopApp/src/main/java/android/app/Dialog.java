package android.app;
import android.content.Context;
import android.content.DialogInterface;
import android.graphics.drawable.ColorDrawable;
import android.view.SwingBridge;
import android.view.View;
import android.view.Window;
import javax.swing.JDialog;
import java.awt.Color;
import java.awt.Dimension;
import java.awt.event.WindowAdapter;
import java.awt.event.WindowEvent;

public class Dialog implements DialogInterface {
    protected Context mContext;
    private final Window window;
    protected View contentView;
    protected String title = "";
    private boolean cancelable = true, canceledOnTouchOutside = true;
    private DialogInterface.OnCancelListener onCancelListener;
    private DialogInterface.OnDismissListener onDismissListener;
    private DialogInterface.OnShowListener onShowListener;
    protected JDialog jdialog;
    protected volatile boolean showing = false;
    private boolean dismissDispatched = false;

    public Dialog(Context context) { this(context, 0); }
    public Dialog(Context context, int themeResId) {
        this.mContext = context != null ? context : Application._instance;
        JDialog jd = new JDialog((java.awt.Frame) null);
        jd.setModal(false);
        jd.setDefaultCloseOperation(javax.swing.WindowConstants.DO_NOTHING_ON_CLOSE);
        this.jdialog = jd;
        this.window = new Window(jd);
        jd.addWindowListener(new WindowAdapter() {
            @Override public void windowClosing(WindowEvent e) { cancel(); }
        });
    }

    public Context getContext() { return mContext; }

    protected View buildContentView() { return contentView; }

    public void show() {
        SwingBridge.runOnEdtAndWait(() -> {
            try {
                if (showing) {
                    jdialog.setVisible(true);
                    jdialog.toFront();
                    return;
                }
                dismissDispatched = false;
                View v = buildContentView();
                SwingBridge.SwingPanel root = new SwingBridge.SwingPanel();
                root.setLayout(new java.awt.BorderLayout());
                root.setBackground(Color.WHITE);
                root.putClientProperty("umovie.bgDrawable", new ColorDrawable(Color.WHITE.getRGB()));
                if (v != null) {
                    java.awt.Component c = v.swing();
                    root.add(c, java.awt.BorderLayout.CENTER);
                }
                if (window.getBackgroundDrawable() instanceof ColorDrawable) {
                    int cc = ((ColorDrawable) window.getBackgroundDrawable()).getColor();
                    if (cc != 0) { root.setBackground(new Color(cc, true)); root.putClientProperty("umovie.bgDrawable", new ColorDrawable(cc)); }
                }
                jdialog.setContentPane(root);
                jdialog.getRootPane().setBackground(Color.WHITE);
                jdialog.setTitle(title == null ? "" : title);
                jdialog.setMinimumSize(new Dimension(280, 110));
                jdialog.pack();
                Dimension ss = java.awt.Toolkit.getDefaultToolkit().getScreenSize();
                int prefW = Math.max(340, Math.min(820, jdialog.getPreferredSize().width));
                int prefH = Math.max(120, Math.min(ss.height - 100, jdialog.getPreferredSize().height));
                android.view.WindowManager.LayoutParams lp = window.getAttributes();
                int w = lp.width > 0 ? Math.min(Math.min(1280, ss.width - 40), Math.max(260, lp.width)) : prefW;
                int h = lp.height > 0 ? Math.min(Math.min(1280, ss.height - 60), Math.max(100, lp.height)) : prefH;
                // If WRAP (-2) content too wide, cap but allow reasonable QR dialog size
                w = Math.min(w, Math.max(420, (int) (ss.width * 0.8)));
                jdialog.setSize(w, h);
                if ((window.getGravity() & 0x70) == 0x50 || (lp.gravity & 0x70) == 0x50) {
                    jdialog.setLocation(Math.max(0, (ss.width - w) / 2), Math.max(0, ss.height - h - 60 + lp.y));
                } else {
                    jdialog.setLocation(Math.max(0, (ss.width - w) / 2), Math.max(0, (ss.height - h) / 2 + lp.y));
                }
                jdialog.setAlwaysOnTop(true);
                jdialog.setVisible(true);
                jdialog.toFront();
                showing = true;
                SwingBridge.openDialogs.add(jdialog);
                if (contentView != null) {
                    contentView.getViewTreeObserver().dispatchOnGlobalLayout();
                    contentView.getViewTreeObserver().addOnGlobalLayoutListener(() -> {});
                }
                // Plugin often sets lp.width / lp.gravity inside OnShowListener
                if (onShowListener != null) {
                    try { onShowListener.onShow(this); } catch (Throwable t) { System.err.println("onShow error: " + t); }
                }
                // Apply any window attribute changes made during onShow or post-show
                final int fsw = w, fsh = h;
                SwingBridge.runOnEdt(() -> applyPostShowAttrs(fsw, fsh));
            } catch (Throwable t) {
                System.err.println("Dialog.show error: " + t);
            }
        });
    }

    private void applyPostShowAttrs(int defaultW, int defaultH) {
        try {
            android.view.WindowManager.LayoutParams lp = window.getAttributes();
            Dimension ss = java.awt.Toolkit.getDefaultToolkit().getScreenSize();
            int w = lp.width > 0 ? Math.min(Math.min(1280, ss.width - 40), Math.max(260, lp.width)) : jdialog.getWidth();
            int h = lp.height > 0 ? Math.min(Math.min(1280, ss.height - 60), Math.max(100, lp.height)) : jdialog.getHeight();
            jdialog.setSize(w, h);
            if (lp.gravity != 0 || window.getGravity() != 0) {
                int g = lp.gravity != 0 ? lp.gravity : window.getGravity();
                int x = (ss.width - w) / 2, y = (ss.height - h) / 2;
                if ((g & 0x70) == 0x50) y = ss.height - h - 48 + lp.y;
                else if ((g & 0x70) == 0x30) y = 40 + lp.y;
                else y += lp.y;
                jdialog.setLocation(Math.max(0, x), Math.max(0, y));
            } else if (defaultW > 0) {
                jdialog.setLocation(Math.max(0, (ss.width - w) / 2), Math.max(0, (ss.height - h) / 2 + lp.y));
            }
            jdialog.revalidate();
        } catch (Throwable ignored) {}
    }

    public void dismiss() { dismissInternal(false); }
    public void cancel() { dismissInternal(true); }
    private void dismissInternal(boolean byCancel) {
        SwingBridge.runOnEdt(() -> {
            if (!showing) return;
            showing = false;
            SwingBridge.openDialogs.remove(jdialog);
            try { jdialog.setVisible(false); jdialog.dispose(); } catch (Throwable ignored) {}
            if (byCancel && onCancelListener != null) { try { onCancelListener.onCancel(this); } catch (Throwable t) { System.err.println("onCancel error: " + t); } }
            if (!dismissDispatched) {
                dismissDispatched = true;
                if (onDismissListener != null) { try { onDismissListener.onDismiss(this); } catch (Throwable t) { System.err.println("onDismiss error: " + t); } }
            }
        });
    }

    public void hide() { SwingBridge.runOnEdt(() -> jdialog.setVisible(false)); }
    public void setContentView(int layoutResID) {}
    public void setContentView(View view) { this.contentView = view; }
    public View findViewById(int id) { return contentView != null ? contentView.findViewById(id) : null; }
    public boolean isShowing() { return showing && jdialog.isShowing(); }
    public void setCancelable(boolean cancelable) { this.cancelable = cancelable; }
    public boolean isCancelable() { return cancelable; }
    public void setCanceledOnTouchOutside(boolean cancel) { this.canceledOnTouchOutside = cancel; }
    public Window getWindow() { return window; }
    public void setOnCancelListener(DialogInterface.OnCancelListener l) { this.onCancelListener = l; }
    public void setOnDismissListener(DialogInterface.OnDismissListener l) { this.onDismissListener = l; }
    public void setOnShowListener(DialogInterface.OnShowListener l) { this.onShowListener = l; }
    public void setTitle(CharSequence t) { this.title = t == null ? "" : t.toString(); if (jdialog != null) jdialog.setTitle(this.title); }
    public void setTitle(int titleId) {}
}
