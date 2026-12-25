package android.content;
import java.awt.Toolkit;
import java.awt.datatransfer.StringSelection;
public class ClipboardManager {
    private ClipData primary;
    public void setPrimaryClip(ClipData clip) {
        this.primary = clip;
        try {
            if (clip != null && clip.getItemCount() > 0 && clip.getItemAt(0).getText() != null) {
                Toolkit.getDefaultToolkit().getSystemClipboard().setContents(new StringSelection(clip.getItemAt(0).getText().toString()), null);
            }
        } catch (Throwable ignored) {}
    }
    public ClipData getPrimaryClip() { return primary; }
    public boolean hasPrimaryClip() { return primary != null; }
    public CharSequence getText() { return primary != null && primary.getItemAt(0).getText() != null ? primary.getItemAt(0).getText() : ""; }
    public void setText(CharSequence text) { setPrimaryClip(ClipData.newPlainText(null, text)); }
}
