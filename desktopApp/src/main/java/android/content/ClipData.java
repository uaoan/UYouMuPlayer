package android.content;
public class ClipData {
    private final CharSequence label;
    private final CharSequence text;
    private ClipData(CharSequence label, CharSequence text) { this.label = label; this.text = text; }
    public static ClipData newPlainText(CharSequence label, CharSequence text) { return new ClipData(label, text); }
    public Item getItemAt(int index) { return new Item(text); }
    public int getItemCount() { return 1; }
    public CharSequence getLabel() { return label; }
    public static class Item {
        private final CharSequence text;
        Item(CharSequence t) { this.text = t; }
        public CharSequence getText() { return text; }
    }
}
