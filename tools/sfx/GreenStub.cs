// 优幕 单文件绿色版引导程序（自解压 stub）
// 编译：csc /target:winexe /codepage:65001 ... GreenStub.cs
// 结构：stub.exe + payload.tar.xz + 24 字节尾部(魔数 + offset + length)
// 载荷内容：优幕/（完整应用镜像，含 runtime）
// 行为：首次双击把载荷解到 %LOCALAPPDATA%\优幕便携\build-<载荷长度>，之后直接秒开。
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace YoumuGreen
{
    internal static class Program
    {
        private const string Magic = "YMGREEN1";
        private const int TrailerSize = 24;

        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string self = Application.ExecutablePath;
            long offset, length;
            if (!TryReadTrailer(self, out offset, out length))
            {
                MessageBox.Show("绿色版文件已损坏：缺少内置程序数据，请重新下载。", "优幕",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            string cacheRoot = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "优幕便携");
            string target = Path.Combine(cacheRoot, "build-" + length);
            string appDir = Path.Combine(target, "优幕");
            string appExe = Path.Combine(appDir, "优幕.exe");
            string marker = Path.Combine(target, ".ready");

            // 已经解压过：直接启动，零等待
            if (File.Exists(appExe) && File.Exists(marker))
            {
                Launch(appExe, appDir);
                return;
            }

            SplashForm splash = new SplashForm();
            splash.Show();
            splash.Refresh();

            Exception failure = null;
            Thread worker = new Thread(delegate()
            {
                try
                {
                    splash.BeginInvoke(new Action(delegate() { splash.SetPhase("首次启动，正在准备运行文件…"); }));

                    string tempDir = Path.Combine(Path.GetTempPath(), "YoumuGreen", "run-" + DateTime.Now.Ticks);
                    Directory.CreateDirectory(tempDir);
                    string archive = Path.Combine(tempDir, "payload.tar.xz");
                    CopyPayload(self, offset, length, archive, delegate(float p)
                    {
                        splash.BeginInvoke(new Action(delegate() { splash.SetCopyProgress(p); }));
                    });

                    if (Directory.Exists(target)) DeleteTree(target);
                    Directory.CreateDirectory(cacheRoot);
                    Directory.CreateDirectory(target);

                    int code = RunTar(archive, target);
                    if (code != 0) throw new Exception("解压运行文件失败（tar 退出码 " + code + "）");
                    try { File.Delete(archive); } catch { }
                    try { Directory.Delete(tempDir, true); } catch { }

                    if (!File.Exists(appExe)) throw new Exception("解压后的程序不完整");
                    File.WriteAllText(marker, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));

                    splash.BeginInvoke(new Action(delegate() { splash.SetPhase("正在启动优幕…"); }));
                    Launch(appExe, appDir);
                    Thread.Sleep(300);
                }
                catch (Exception ex)
                {
                    Trace("failed: " + ex);
                    failure = ex;
                }
            });
            worker.IsBackground = true;
            worker.Start();
            while (worker.IsAlive)
            {
                Application.DoEvents();
                Thread.Sleep(15);
            }
            splash.Close();

            if (failure != null)
            {
                MessageBox.Show("优幕启动失败：" + failure.Message + "\n\n可删掉此目录后重试：\n" + target,
                    "优幕", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private static void Launch(string appExe, string workingDir)
        {
            ProcessStartInfo psi = new ProcessStartInfo(appExe);
            psi.WorkingDirectory = workingDir;
            psi.UseShellExecute = true;
            Process.Start(psi);
        }

        private static void DeleteTree(string dir)
        {
            for (int attempt = 0; attempt < 5; attempt++)
            {
                try
                {
                    if (!Directory.Exists(dir)) return;
                    foreach (string file in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                    {
                        try { File.SetAttributes(file, FileAttributes.Normal); } catch { }
                    }
                    Directory.Delete(dir, true);
                    return;
                }
                catch (Exception)
                {
                    if (attempt == 4) throw;
                    Thread.Sleep(400);
                }
            }
        }

        private static void Trace(string message)
        {
            try
            {
                string dir = Path.Combine(Path.GetTempPath(), "YoumuGreen");
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "trace.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + message + Environment.NewLine);
            }
            catch { }
        }

        private static int RunTar(string archive, string target)
        {
            string tar = Path.Combine(Environment.SystemDirectory, "tar.exe");
            if (!File.Exists(tar)) tar = "tar.exe";
            ProcessStartInfo psi = new ProcessStartInfo(tar);
            psi.Arguments = "-xf \"" + archive + "\" -C \"" + target + "\"";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            using (Process process = Process.Start(psi))
            {
                if (!process.WaitForExit(180000))
                {
                    try { process.Kill(); } catch { }
                    return -1;
                }
                return process.ExitCode;
            }
        }

        private static bool TryReadTrailer(string path, out long offset, out long length)
        {
            offset = 0;
            length = 0;
            using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (fs.Length < TrailerSize + 4096) return false;
                fs.Seek(-TrailerSize, SeekOrigin.End);
                byte[] buffer = new byte[TrailerSize];
                int total = 0;
                while (total < TrailerSize)
                {
                    int read = fs.Read(buffer, total, TrailerSize - total);
                    if (read <= 0) return false;
                    total += read;
                }
                byte[] magic = new byte[8];
                Buffer.BlockCopy(buffer, 0, magic, 0, 8);
                if (System.Text.Encoding.ASCII.GetString(magic) != Magic) return false;
                offset = BitConverter.ToInt64(buffer, 8);
                length = BitConverter.ToInt64(buffer, 16);
                if (offset <= 0 || length <= 0) return false;
                if (offset + length > fs.Length - TrailerSize) return false;
                return true;
            }
        }

        private static void CopyPayload(string self, long offset, long length, string dest, Action<float> onProgress)
        {
            using (FileStream input = new FileStream(self, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                input.Seek(offset, SeekOrigin.Begin);
                using (FileStream output = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    byte[] buffer = new byte[1024 * 1024];
                    long remaining = length;
                    long done = 0;
                    while (remaining > 0)
                    {
                        int want = (int)Math.Min(buffer.Length, remaining);
                        int read = input.Read(buffer, 0, want);
                        if (read <= 0) throw new IOException("内置数据不完整");
                        output.Write(buffer, 0, read);
                        done += read;
                        remaining -= read;
                        if (onProgress != null) onProgress((float)((double)done / length));
                    }
                }
            }
        }
    }

    internal sealed class SplashForm : Form
    {
        private readonly System.Windows.Forms.Timer ticker;
        private float copyProgress = 0f;
        private bool marquee = false;
        private int tick = 0;
        private string phase = "正在准备运行文件…";

        public SplashForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(460, 168);
            ShowInTaskbar = false;
            TopMost = true;
            DoubleBuffered = true;
            BackColor = Color.FromArgb(10, 15, 24);
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
            try
            {
                using (GraphicsPath path = RoundRect(new Rectangle(0, 0, Width, Height), 16))
                    Region = new Region(path);
            }
            catch { }
            ticker = new System.Windows.Forms.Timer();
            ticker.Interval = 33;
            ticker.Tick += delegate { tick++; Invalidate(); };
            ticker.Start();
        }

        public void SetCopyProgress(float value)
        {
            copyProgress = value;
            Invalidate();
        }

        public void SetPhase(string text)
        {
            phase = text;
            marquee = true;
            copyProgress = 1f;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;

            using (LinearGradientBrush bg = new LinearGradientBrush(
                ClientRectangle, Color.FromArgb(16, 26, 44), Color.FromArgb(8, 12, 20), 35f))
            {
                g.FillRectangle(bg, ClientRectangle);
            }

            using (GraphicsPath glow = new GraphicsPath())
            {
                glow.AddEllipse(-90, -130, 340, 340);
                using (PathGradientBrush brush = new PathGradientBrush(glow))
                {
                    brush.CenterColor = Color.FromArgb(85, 107, 135, 255);
                    brush.SurroundColors = new Color[] { Color.FromArgb(0, 107, 135, 255) };
                    g.FillPath(brush, glow);
                }
            }

            Rectangle logo = new Rectangle(26, 30, 60, 60);
            using (GraphicsPath path = RoundRect(logo, 16))
            using (LinearGradientBrush fill = new LinearGradientBrush(logo,
                Color.FromArgb(154, 212, 255), Color.FromArgb(96, 122, 235), 45f))
            {
                g.FillPath(fill, path);
            }
            using (SolidBrush white = new SolidBrush(Color.FromArgb(244, 248, 255)))
            {
                g.FillPolygon(white, new Point[]
                {
                    new Point(48, 47), new Point(48, 73), new Point(70, 60)
                });
            }

            using (Font title = new Font("Microsoft YaHei UI", 17f, FontStyle.Bold))
                g.DrawString("优幕", title, Brushes.White, 96, 30);
            using (Font sub = new Font("Microsoft YaHei UI", 8.5f))
            using (SolidBrush brush = new SolidBrush(Color.FromArgb(140, 160, 190)))
                g.DrawString("UYouMuPlayer · 绿色版", sub, brush, 98, 62);
            using (Font phaseFont = new Font("Microsoft YaHei UI", 9f))
            using (SolidBrush brush = new SolidBrush(Color.FromArgb(196, 210, 230)))
                g.DrawString(phase, phaseFont, brush, 98, 88);

            Rectangle bar = new Rectangle(28, 122, ClientSize.Width - 56, 5);
            using (GraphicsPath track = RoundRect(bar, 3))
            using (SolidBrush trackBrush = new SolidBrush(Color.FromArgb(28, 40, 60)))
                g.FillPath(trackBrush, track);

            if (marquee)
            {
                int width = (int)(bar.Width * 0.32f);
                float t = (tick % 90) / 90f;
                int x = bar.X + (int)((bar.Width - width) * t);
                Rectangle seg = new Rectangle(x, bar.Y, width, bar.Height);
                using (GraphicsPath segPath = RoundRect(seg, 3))
                using (LinearGradientBrush segBrush = new LinearGradientBrush(
                    new Rectangle(bar.X, 0, bar.Width, 1),
                    Color.FromArgb(77, 105, 216), Color.FromArgb(154, 212, 255), 0f))
                    g.FillPath(segBrush, segPath);
            }
            else
            {
                int width = (int)(bar.Width * copyProgress);
                if (width > 5)
                {
                    Rectangle done = new Rectangle(bar.X, bar.Y, width, bar.Height);
                    using (GraphicsPath donePath = RoundRect(done, 3))
                    using (LinearGradientBrush doneBrush = new LinearGradientBrush(
                        new Rectangle(bar.X, 0, bar.Width, 1),
                        Color.FromArgb(77, 105, 216), Color.FromArgb(154, 212, 255), 0f))
                        g.FillPath(doneBrush, donePath);
                }
            }

            using (Font foot = new Font("Microsoft YaHei UI", 7.5f))
            using (SolidBrush brush = new SolidBrush(Color.FromArgb(92, 112, 138)))
                g.DrawString("单文件绿色版 · 免安装 · 无需联网", foot, brush, 28, 140);
        }

        private static GraphicsPath RoundRect(Rectangle r, int radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = radius * 2f;
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}