// Copyright Classic Minesweeper contributors. MIT.
using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Classic Minesweeper")]
[assembly: AssemblyCompany("Classic Minesweeper contributors")]
[assembly: AssemblyProduct("Classic Minesweeper")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

internal static class Launcher {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    internal static string Root, Package;
    internal static bool Test;
    internal static EventWaitHandle Restore;
    internal static string Phase;

    [STAThread]
    static int Main(string[] args) {
        Test = args.Length == 1 && (args[0] == "--smoke-start" || args[0] == "--smoke-resume");
        Phase = Test ? args[0].Substring(8) : "game";
        Root = Test ? Path.Combine(Path.GetTempPath(), "Minesweeper-QA") :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ClassicMinesweeper2D");
        bool first;
        using (var mutex = new Mutex(true, @"Local\ClassicMinesweeper2D-" + (Test ? "test" : "game"), out first)) {
            using (Restore = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\ClassicMinesweeper2D-Restore-" + (Test ? "test" : "game"))) {
                if (!first) { Restore.Set(); return 0; }
                try {
                    Directory.CreateDirectory(Root);
                    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) {}
                    Extract();
                    AppDomain.CurrentDomain.AssemblyResolve += ResolveWebView;
                    Start();
                    return Environment.ExitCode;
                } catch (Exception ex) {
                    Fail(ex);
                    return 1;
                }
            }
        }
    }
    internal static void Fail(Exception ex) {
        Environment.ExitCode = 1;
        if (Test) {
            File.WriteAllText(Path.Combine(Root, Phase + ".log"), ex.ToString());
            return;
        }
        MessageBox.Show("游戏启动失败。请确认已安装 Microsoft Edge WebView2 运行时。\n" + ex.Message, "扫雷");
    }
    static Assembly ResolveWebView(object sender, ResolveEventArgs args) {
        var name = new AssemblyName(args.Name).Name;
        if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
        return Assembly.LoadFrom(Path.Combine(Package, name + ".dll"));
    }
    static string Digest(Stream input) {
        using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "");
    }
    static void Extract() {
        var app = Assembly.GetExecutingAssembly();
        using (var exe = File.OpenRead(app.Location)) Package = Path.Combine(Root, "app", Digest(exe).Substring(0, 24));
        foreach (var name in app.GetManifestResourceNames()) {
            if (!name.StartsWith("bundle/", StringComparison.Ordinal)) continue;
            var target = Path.Combine(Package, name.Substring(7).Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            using (var src = app.GetManifestResourceStream(name)) {
                if (File.Exists(target)) {
                    using (var old = File.OpenRead(target)) {
                        if (Digest(old) != Digest(src)) throw new InvalidDataException("应用组件校验失败 " + Path.GetFileName(target));
                    }
                } else {
                    using (var file = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None)) src.CopyTo(file);
                }
            }
        }
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Start() {
        CoreWebView2Environment.SetLoaderDllFolderPath(Package);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var game = new GameWindow()) {
            var wait = ThreadPool.RegisterWaitForSingleObject(Restore, (state, timeout) => {
                if (!game.IsHandleCreated || game.IsDisposed) return;
                try {
                    game.BeginInvoke(new Action(() => {
                        if (game.WindowState == FormWindowState.Minimized) game.WindowState = FormWindowState.Normal;
                        game.Show();
                        game.Activate();
                    }));
                } catch (InvalidOperationException) { }
            }, null, Timeout.Infinite, false);
            try { Application.Run(game); } finally { wait.Unregister(null); }
        }
    }
}

internal sealed class GameWindow : Form {
    const string Origin = "https://minesweeper.local";
    readonly WebView2 view = new WebView2();
    bool waiting, readyToClose, loaded;
    FormWindowState last = FormWindowState.Normal;
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd, int msg, IntPtr w, IntPtr l);
    protected override bool ShowWithoutActivation { get { return Launcher.Test; } }
    CoreWebView2 Core { get { return view.CoreWebView2; } }

    public GameWindow() {
        Text = "扫雷";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.FromArgb(217, 231, 244);
        ShowInTaskbar = !Launcher.Test;
        Opacity = 0;
        Size = new Size(420, 560);
        var area = Screen.PrimaryScreen.WorkingArea;
        Location = Launcher.Test ? new Point(-12000,-12000) : new Point(area.X + (area.Width - Width)/2, area.Y + (area.Height - Height)/2);
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
        Shown += OnStart;
        FormClosing += OnClosing;
        Resize += (sender, e) => {
            if (last == WindowState || WindowState == FormWindowState.Minimized) return;
            last = WindowState;
            NotifyState();
        };
    }
    void NotifyState() {
        if (Core != null && loaded) Core.PostWebMessageAsString(WindowState == FormWindowState.Maximized ? "maximized" : "normal");
    }
    async void OnStart(object sender, EventArgs e) {
        try {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Launcher.Root, "profile"));
            await view.EnsureCoreWebView2Async(env);
            Core.Settings.AreDefaultContextMenusEnabled = false;
            Core.Settings.AreDevToolsEnabled = false;
            Core.Settings.IsStatusBarEnabled = false;
            Core.Settings.IsZoomControlEnabled = false;
            Core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            Core.SetVirtualHostNameToFolderMapping("minesweeper.local", Path.Combine(Launcher.Package, "web"), CoreWebView2HostResourceAccessKind.Deny);
            Core.NavigationStarting += (s, a) => { if (a.Uri != Origin + "/index.html") a.Cancel = true; };
            Core.NewWindowRequested += (s, a) => { a.Handled = true; };
            Core.WebMessageReceived += Message;
            Core.NavigationCompleted += Loaded;
            var bridge = File.ReadAllText(Path.Combine(Launcher.Package, "bridge.js"));
            await Core.AddScriptToExecuteOnDocumentCreatedAsync(bridge + "\n" + LegacyImport());
            Core.Navigate(Origin + "/index.html");
        } catch (Exception ex) { Launcher.Fail(ex); readyToClose = true; Close(); }
    }
    static string LegacyImport() {
        var file = Path.Combine(Launcher.Root, "legacy.json");
        if (!File.Exists(file) || new FileInfo(file).Length > 1000000) return "";
        var serializer = new JavaScriptSerializer();
        var migrated = new Dictionary<string,string>();
        try {
            var raw = serializer.Deserialize<Dictionary<string,string>>(File.ReadAllText(file));
            foreach (var k in new [] { "settings","session","records","achievements" }) {
                string value;
                string key = "classic-minesweeper:" + k;
                if (raw.TryGetValue(key, out value) && value != null) migrated[key] = value;
            }
        } catch (Exception) { return ""; }
        return @"if (location.origin === 'https://minesweeper.local' && !localStorage.getItem('classic-minesweeper:imported')) {
          let complete = true;
          for (const [k,v] of Object.entries(" + serializer.Serialize(migrated) + @")) {
            try {
              if (localStorage.getItem(k) !== null) continue;
              if (JSON.parse(v).v !== 1) { complete = false; continue; }
              localStorage.setItem(k,v);
              if (localStorage.getItem(k) !== v) complete = false;
            } catch { complete = false; }
          }
          if (complete) localStorage.setItem('classic-minesweeper:imported','1');
        }";
    }

    void Message(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
        if (e.Source != Origin + "/index.html") return;
        var message = e.TryGetWebMessageAsString();
        switch (message) {
            case "close": BeginInvoke(new Action(Close)); break;
            case "saved": if (waiting) CompleteClose(); break;
            case "minimize": WindowState = FormWindowState.Minimized; break;
            case "maximize":
                MaximizedBounds = Screen.FromControl(this).WorkingArea;
                WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                break;
            case "drag":
                if (WindowState == FormWindowState.Normal) {
                    BeginInvoke(new Action(() => { ReleaseCapture(); SendMessage(Handle, 0xA1, new IntPtr(2), IntPtr.Zero); }));
                }
                break;
            default:
                var parts = message.Split(':');
                int w, h;
                if (parts.Length == 3 && parts[0] == "fit" && int.TryParse(parts[1], out w) && int.TryParse(parts[2], out h))
                    Fit(w,h);
                break;
        }
    }

    void Fit(int w,int h) {
        if (WindowState != FormWindowState.Normal) return;
        var a = Screen.FromControl(this).WorkingArea;
        int width = Math.Min(a.Width, Math.Max(170,w)), height = Math.Min(a.Height, Math.Max(240,h));
        if (Launcher.Test) { Size = new Size(width,height); return; }
        int x = loaded ? Left : a.X + (a.Width-width)/2;
        int y = loaded ? Top : a.Y + (a.Height-height)/2;
        SetBounds(Math.Max(a.X,Math.Min(a.Right-width,x)), Math.Max(a.Y,Math.Min(a.Bottom-height,y)),width,height);
    }

    async void OnClosing(object sender, FormClosingEventArgs e) {
        if (readyToClose || !loaded || Core == null) return;
        e.Cancel = true;
        if (waiting) return;
        waiting = true;
        Core.PostWebMessageAsString("closing");
        await Task.Delay(1600);
        if (!IsDisposed && !readyToClose) CompleteClose();
    }
    void CompleteClose() {
        readyToClose = true;
        BeginInvoke(new Action(Close));
    }

    async void Loaded(object sender, CoreWebView2NavigationCompletedEventArgs e) {
        try {
            if (!e.IsSuccess) throw new InvalidOperationException(e.WebErrorStatus.ToString());
            string ok = await Core.ExecuteScriptAsync("!!(window.desktop?.isDesktop && document.querySelector('#board .cell'))");
            if (ok != "true") throw new InvalidOperationException("棋盘未加载。");
            loaded = true;
            NotifyState();
            if (File.Exists(Path.Combine(Launcher.Root, "legacy.json"))) {
                var receipt = Path.Combine(Launcher.Root, "migration.ok");
                if (!File.Exists(receipt)) {
                    var migrated = await Core.ExecuteScriptAsync("localStorage.getItem('classic-minesweeper:imported') === '1'");
                    if (migrated == "true") File.WriteAllText(receipt, "OK");
                    else throw new InvalidDataException("旧记录迁移未完成，原档案已保留。");
                }
            }
            if (!Launcher.Test) {
                Opacity = 1;
                view.Focus();
                return;
            }
            await Task.Delay(300);
            if (Launcher.Phase == "start") {
                await Core.ExecuteScriptAsync(@"(() => {
                  const click = selector => document.querySelector(selector).click();
                  click('[data-menu=game] .menu__button');
                  if (document.querySelector('[data-item=""game.noGuess""]').getAttribute('aria-checked') !== 'true')
                    click('[data-item=""game.noGuess""]');
                  const cell = document.querySelectorAll('#board .cell')[40];
                  for (const type of ['mousedown','mouseup']) cell.dispatchEvent(new MouseEvent(type,{button:0,bubbles:true}));
                })()");
                for (int i=0;i<65;i++) {
                    if (await Core.ExecuteScriptAsync("!!document.querySelector('#board .cell--open')") == "true") break;
                    await Task.Delay(100);
                }
            }
            var report = await Core.ExecuteScriptAsync(@"(() => {
                const active=JSON.parse(localStorage.getItem('classic-minesweeper:active'))?.data;
                const board=document.querySelector('#board');
                return {cells:board.children.length, open:board.querySelectorAll('.cell--open').length,
                  verified:!!active?.verified,paused:!document.querySelector('#boardCover').hidden,
                  layout:active?.mineIndexes, fit:Math.abs(document.querySelector('#gameWindow').getBoundingClientRect().width-innerWidth)<3,
                  imported:localStorage.getItem('classic-minesweeper:imported')==='1'};
            })()");
            File.WriteAllText(Path.Combine(Launcher.Root, Launcher.Phase + ".log"), report);
            var wantedPause = Launcher.Phase == "resume" ? "true" : "false";
            if (!report.Contains("\"verified\":true") || !report.Contains("\"paused\":" + wantedPause)
                || !report.Contains("\"fit\":true")) Environment.ExitCode = 2;
            Close();
        } catch (Exception ex) { Launcher.Fail(ex); readyToClose = true; Close(); }
    }
}
