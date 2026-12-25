package android.os;
public class Message {
    public int what;
    public int arg1, arg2;
    public Object obj;
    public Bundle data;
    private Handler target;
    public static Message obtain() { return new Message(); }
    public static Message obtain(int what) { Message m = new Message(); m.what = what; return m; }
    public static Message obtain(Handler target, int what) { Message m = new Message(); m.target = target; m.what = what; return m; }
    public void setTarget(Handler target) { this.target = target; }
    public void sendToTarget() { if (target != null) target.sendMessage(this); }
}
