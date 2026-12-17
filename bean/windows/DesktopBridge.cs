// One UTF-8 JSON request via stdin. No shell strings, URLs, global keystrokes or clipboard.
// Targets require an allowlisted executable path as well as a matching process.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

static class Win {
    public delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32")] public static extern bool EnumWindows(Visit callback, IntPtr data);
    [DllImport("user32")] public static extern bool EnumChildWindows(IntPtr parent, Visit callback, IntPtr data);
    [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32")] public static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32")] public static extern bool IsZoomed(IntPtr window);
    [DllImport("user32")] public static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] public static extern IntPtr GetWindow(IntPtr window, int command);
    [DllImport("user32")] public static extern IntPtr GetAncestor(IntPtr window, int command);
    [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);
    [DllImport("user32")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32")] public static extern IntPtr WindowFromPoint(System.Drawing.Point point);
    [DllImport("user32")] public static extern bool GetCursorPos(out System.Drawing.Point point);
    [DllImport("user32")] public static extern bool PostMessage(IntPtr window, int msg, IntPtr w, IntPtr l);
    [DllImport("user32", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr window, StringBuilder value, int size);
    [DllImport("user32", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, StringBuilder value, int size);
    [DllImport("user32", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(
        IntPtr window, int msg, IntPtr w, IntPtr l, int flags, int timeout, out IntPtr result);
    [StructLayout(LayoutKind.Sequential)] public struct Input { public uint size, time; }
    [DllImport("user32")] public static extern bool GetLastInputInfo(ref Input info);
    [DllImport("user32")] public static extern short GetAsyncKeyState(int key);
    [DllImport("user32")] public static extern bool SetProcessDPIAware();
}

class Request {
    public string app { get; set; }
    public string action { get; set; }
    public string text { get; set; }
    public int parent { get; set; }
    public uint lastInput { get; set; }
}

class DesktopBridge {
    static readonly string ProgramFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
    static readonly string SystemDir = Environment.SystemDirectory;
    static readonly Dictionary<string, string> SystemApps = new Dictionary<string, string> {
        {"notepad","notepad.exe"}, {"calculator","calc.exe"}, {"paint","mspaint.exe"}
    };
    static readonly Dictionary<string, string> Packages = new Dictionary<string, string> {
        {"notepad", @"Microsoft\.WindowsNotepad_[^\\]+__8wekyb3d8bbwe\\(?:Notepad\\)?Notepad\.exe"},
        {"calculator", @"Microsoft\.WindowsCalculator_[^\\]+__8wekyb3d8bbwe\\Calculator(?:App)?\.exe"},
        {"paint", @"Microsoft\.Paint_[^\\]+__8wekyb3d8bbwe\\(?:PaintApp\\)?mspaint\.exe"}
    };
    static readonly Dictionary<string, string> Adobe = new Dictionary<string, string> {
        {"premiere","Adobe Premiere Pro"}, {"photoshop","Adobe Photoshop"}
    };
    const int WM_CLOSE = 0x10, WM_GETTEXT = 0x0D, WM_GETTEXTLENGTH = 0x0E,
        EM_GETMODIFY = 0xB8, EM_SETSEL = 0xB1, EM_REPLACESEL = 0xC2,
        EM_LINESCROLL = 0xB6, EM_GETFIRSTVISIBLELINE = 0xCE;
    readonly Request req;
    readonly Process parent;
    IntPtr window;
    int pid;
    DesktopBridge(Request request) {
        req = request;
        parent = Process.GetProcessById(req.parent);
        if (!SystemApps.ContainsKey(req.app) && !Adobe.ContainsKey(req.app))
            throw new InvalidOperationException("Unsupported application.");
    }

    static bool Same(string a, string b) { return String.Equals(a, b, StringComparison.OrdinalIgnoreCase); }
    static string AdobeExe(string app) { return app == "premiere" ? "Adobe Premiere Pro.exe" : "Photoshop.exe"; }
    static bool ValidPath(string app, string path) {
        if (SystemApps.ContainsKey(app)) {
            if (Same(path, Path.Combine(SystemDir, SystemApps[app]))) return true;
            string basePath = Path.Combine(ProgramFiles, "WindowsApps") + "\\";
            return Regex.IsMatch(path, "^" + Regex.Escape(basePath) + Packages[app] + "$", RegexOptions.IgnoreCase);
        }
        string prefix = Path.Combine(ProgramFiles, "Adobe", Adobe[app]);
        return Regex.IsMatch(path, "^" + Regex.Escape(prefix) + @" 20\d\d\\" +
                            Regex.Escape(AdobeExe(app)) + "$", RegexOptions.IgnoreCase);
    }
    static string Launcher(string app) {
        if (SystemApps.ContainsKey(app)) return Path.Combine(SystemDir, SystemApps[app]);
        string root = Path.Combine(ProgramFiles, "Adobe");
        if (!Directory.Exists(root)) return null;
        return Directory.GetDirectories(root, Adobe[app] + " 20??").OrderByDescending(x => x)
            .Select(dir => Path.Combine(dir, AdobeExe(app))).FirstOrDefault(path => ValidPath(app, path) && File.Exists(path));
    }
    static int Pid(IntPtr h) { int id; Win.GetWindowThreadProcessId(h, out id); return id; }
    static string Title(IntPtr h) {
        var value = new StringBuilder(192);
        Win.GetWindowText(h, value, value.Capacity);
        return value.ToString();
    }
    bool Matches(IntPtr h) {
        try {
            int id = Pid(h);
            if (id <= 0 || !Win.IsWindowVisible(h) || Win.GetWindow(h, 4) != IntPtr.Zero) return false;
            using (var proc = Process.GetProcessById(id)) {
                string name = proc.ProcessName.ToLowerInvariant();
                if (!(req.app == "notepad" && name == "notepad"
                    || req.app == "calculator" && (name == "calc" || name == "calculatorapp" || name == "calculator")
                    || req.app == "paint" && name == "mspaint"
                    || req.app == "photoshop" && name == "photoshop"
                    || req.app == "premiere" && name == "adobe premiere pro")) return false;
                return ValidPath(req.app, proc.MainModule.FileName) && Title(h).Length > 0;
            }
        } catch (ArgumentException) { return false; }
          catch (InvalidOperationException) { return false; }
          catch (System.ComponentModel.Win32Exception) { return false; }
    }
    void CheckInput() {
        var info = new Win.Input {size = 8};
        if (parent.HasExited || Win.GetAsyncKeyState(27) < 0 || !Win.GetLastInputInfo(ref info)
            || info.time != req.lastInput) throw new OperationCanceledException();
    }
    void Guard() {
        if (Pid(window) != pid || !Matches(window) || !Win.IsWindowEnabled(window))
            throw new InvalidOperationException("The window changed or is waiting for a decision. Check it before continuing.");
        CheckInput();
    }
    bool Locate() {
        var matches = new List<IntPtr>();
        Win.EnumWindows(delegate(IntPtr h, IntPtr data) { if (Matches(h)) matches.Add(h); return true; }, IntPtr.Zero);
        if (matches.Count == 0) return false;
        if (matches.Count > 1 && !matches.Contains(Win.GetForegroundWindow()))
            throw new InvalidOperationException("Several windows match. Bring the intended one to the front and try again.");
        window = matches.Count == 1 ? matches[0] : Win.GetForegroundWindow();
        pid = Pid(window);
        return true;
    }
    static bool Until(Func<bool> check, int timeout = 1500) {
        var timer = Stopwatch.StartNew();
        do {
            if (check()) return true;
            Thread.Sleep(70);
        } while (timer.ElapsedMilliseconds < timeout);
        return false;
    }
    object Result(bool ok, string message, bool decision = false) {
        return new {ok, message, requires_user = decision, window = Pid(window) == pid ? Title(window) : ""};
    }
    object Manage() {
        if (req.action == "open" && !Locate()) {
            string path = Launcher(req.app);
            if (path == null || !File.Exists(path)) return Result(false, "The application was not found in a supported installation folder.");
            CheckInput();
            using (Process.Start(new ProcessStartInfo(path) {
                UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(path) })) {}
            if (!Until(delegate { CheckInput(); return Locate(); }, 28000))
                return Result(false, "Launch was requested but a supported window did not appear. Check the app before retrying.");
            return Result(true, "Opened " + req.app + " and verified its window.");
        }
        if (!Locate()) return Result(false, "No supported window for " + req.app + " is open.");
        Guard();
        switch (req.action) {
            case "inspect": return Inspect();
            case "close": return Close();
            case "type": case "scroll": return Edit();
            case "click": case "move": return Calculator();
            case "open": case "focus":
                if (Win.IsIconic(window)) Win.ShowWindowAsync(window, 9);
                Guard();
                Win.SetForegroundWindow(window);
                return Until(() => Win.GetForegroundWindow() == window && !Win.IsIconic(window))
                    ? Result(true, "Verified " + req.app + " is in front.")
                    : Result(false, "The app is open, but Windows did not allow it to take focus.");
            case "minimize": case "maximize": case "restore":
                Win.ShowWindowAsync(window, req.action == "minimize" ? 6 : req.action == "maximize" ? 3 : 9);
                return Until(() => Pid(window) == pid && (req.action == "minimize" ? Win.IsIconic(window)
                       : req.action == "maximize" ? Win.IsZoomed(window) : !Win.IsIconic(window) && !Win.IsZoomed(window)))
                    ? Result(true, "Verified the " + req.action + " action in " + req.app + ".")
                    : Result(false, "The requested window state could not be verified.");
            default: return Result(false, "Unsupported desktop request.");
        }
    }

    static string Short(string value) { return value.Length > 96 ? value.Substring(0, 96) : value; }
    object Inspect() {
        var root = AutomationElement.FromHandle(window);
        var walker = TreeWalker.ControlViewWalker;
        var queue = new Queue<AutomationElement>();
        var controls = new List<object>();
        queue.Enqueue(root);
        for (int i = 0; i < 160 && queue.Count > 0 && controls.Count < 48; i++) {
            var node = queue.Dequeue();
            var view = node.Current;
            if (view.IsPassword || view.ProcessId != pid) continue;
            var kind = view.ControlType;
            if (!view.IsOffscreen && kind != ControlType.Edit && kind != ControlType.Document && view.Name.Length > 0)
                controls.Add(new {role = kind.ProgrammaticName.Substring(12), label = Short(view.Name), enabled = view.IsEnabled});
            if (kind == ControlType.Edit || kind == ControlType.Document) continue;
            for (var child = walker.GetFirstChild(node); child != null && queue.Count < 160; child = walker.GetNextSibling(child))
                queue.Enqueue(child);
        }
        Guard();
        return new {ok = true, message = "Read " + controls.Count + " accessible labels from " + req.app + ".",
                    window = Title(window), controls, untrusted = true};
    }

    // Target the verified editor handle only. No focus-dependent key injection or clipboard changes.
    IntPtr Editor() {
        var editors = new List<IntPtr>();
        Win.EnumChildWindows(window, delegate(IntPtr h, IntPtr data) {
            var name = new StringBuilder(80);
            Win.GetClassName(h, name, name.Capacity);
            if (Pid(h) == pid && Win.IsWindowVisible(h) && Win.IsWindowEnabled(h)
                && Regex.IsMatch(name.ToString(), @"^(Edit|RichEditD2DPT|RichEdit50W)$", RegexOptions.IgnoreCase))
                editors.Add(h);
            return true;
        }, IntPtr.Zero);
        if (editors.Count != 1)
            throw new InvalidOperationException("A single visible Notepad editor is required. Close dialogs and retry.");
        return editors[0];
    }
    static int Send(IntPtr edit, int msg, int w = 0, int l = 0, IntPtr? pointer = null) {
        IntPtr result;
        if (Win.SendMessageTimeout(edit, msg, new IntPtr(w), pointer ?? new IntPtr(l), 2, 1200, out result) == IntPtr.Zero)
            throw new InvalidOperationException("The editor did not respond. Check it before retrying.");
        return result.ToInt32();
    }
    static string ReadEditor(IntPtr edit) {
        int size = Send(edit, WM_GETTEXTLENGTH) + 1;
        if (size < 1 || size > 102400) throw new InvalidOperationException("Use a smaller Notepad document for verified append.");
        var ptr = Marshal.AllocHGlobal(size * 2);
        try {
            int count = Send(edit, WM_GETTEXT, size, 0, ptr);
            return Marshal.PtrToStringUni(ptr, count).Replace("\r\n", "\n").Replace('\r', '\n');
        } finally { Marshal.FreeHGlobal(ptr); }
    }
    static bool Append(IntPtr edit, string input, Action check) {
        string before = ReadEditor(edit);
        string text = input.Replace("\r\n", "\n").Replace('\r', '\n');
        if (text.Length == 0 || text.Length > 4096 || text.Contains("\0") || before.Length + text.Length > 95000)
            throw new InvalidOperationException("The input exceeds the verified append limit.");
        var ptr = Marshal.StringToHGlobalUni(text.Replace("\n", "\r\n"));
        try {
            check();
            Send(edit, EM_SETSEL, int.MaxValue, int.MaxValue);
            check();
            Send(edit, EM_REPLACESEL, 1, 0, ptr);
        } finally { Marshal.FreeHGlobal(ptr); }
        return ReadEditor(edit) == before + text;
    }
    object Edit() {
        if (req.app != "notepad") return Result(false, "Only the Notepad editor supports that action.");
        var edit = Editor();
        Action check = delegate {
            Guard();
            if (Pid(edit) != pid || Win.GetAncestor(edit, 2) != window || !Win.IsWindowVisible(edit) || !Win.IsWindowEnabled(edit))
                throw new InvalidOperationException("The active editor changed.");
        };
        if (req.action == "type")
            return Append(edit, req.text, check) ? Result(true, "Verified the appended text in Notepad.")
                : Result(false, "Text entry could not be verified. Check Notepad before trying again.");
        int before = Send(edit, EM_GETFIRSTVISIBLELINE);
        check();
        Send(edit, EM_LINESCROLL, 0, req.text == "down" ? 5 : -5);
        return Send(edit, EM_GETFIRSTVISIBLELINE) != before ? Result(true, "Verified the new scroll position.")
            : Result(false, "The visible line did not change. The document may already be at the edge.");
    }
    enum CloseOutcome { Closed, Decision, Declined }
    // This is the shared close path for a bound target. Callers must provide the
    // binding check again immediately before posting a normal WM_CLOSE.
    static CloseOutcome RequestClose(IntPtr target, int owner, bool checkDocument,
                                     Func<IntPtr> document, Action verifyTarget) {
        verifyTarget();
        if (Title(target).Contains("*")) return CloseOutcome.Decision;
        if (checkDocument) {
            var tabs = AutomationElement.FromHandle(target).FindAll(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem));
            if (tabs.Count > 1 || Send(document(), EM_GETMODIFY) != 0) return CloseOutcome.Decision;
        }
        verifyTarget();
        if (!Win.PostMessage(target, WM_CLOSE, IntPtr.Zero, IntPtr.Zero)) return CloseOutcome.Declined;
        return Until(() => Pid(target) != owner, 2200) ? CloseOutcome.Closed : CloseOutcome.Decision;
    }
    object Close() {
        switch (RequestClose(window, pid, req.app == "notepad", Editor, Guard)) {
            case CloseOutcome.Closed: return Result(true, "Verified the window closed.");
            case CloseOutcome.Declined: return Result(false, "Windows declined the normal close request.");
            default: return SaveDecision();
        }
    }
    object SaveDecision() {
        return Result(false, "The app remains open. Check for unsaved work or other tabs and choose Save or Cancel in the app.", true);
    }
    static AutomationElement ById(AutomationElement root, string id) {
        return root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, id));
    }
    static string Display(AutomationElement root) {
        var display = ById(root, "CalculatorResults");
        var expression = ById(root, "CalculatorExpression");
        return (display == null ? "" : display.Current.Name) + " " + (expression == null ? "" : expression.Current.Name);
    }
    object Calculator() {
        if (req.app != "calculator" || !Regex.IsMatch(req.text, @"^(num[0-9]|plus|minus|multiply|divide|equal|decimalSeparator|clear|backSpace)Button$"))
            return Result(false, "Only supported Calculator controls are available.");
        var root = AutomationElement.FromHandle(window);
        var button = ById(root, req.text);
        if (button == null || button.Current.ProcessId != pid || !button.Current.IsEnabled ||
            button.Current.IsOffscreen || button.Current.ControlType != ControlType.Button)
            return Result(false, "That button is unavailable. Check the Calculator mode.");
        if (req.action == "move") {
            var point = button.GetClickablePoint();
            var dest = new System.Drawing.Point((int)point.X, (int)point.Y);
            Guard();
            System.Drawing.Point actual;
            if (Win.GetAncestor(Win.WindowFromPoint(dest), 2) == window && Win.SetCursorPos(dest.X, dest.Y)
                && Win.GetCursorPos(out actual) && actual == dest) return Result(true, "Verified the pointer over the Calculator key.");
            return Result(false, "The target is covered or the pointer could not be positioned.");
        }
        object pattern;
        if (!button.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))
            return Result(false, "This Calculator does not expose an accessible button action.");
        string before = Display(root);
        Guard();
        ((InvokePattern)pattern).Invoke();
        return Until(() => Display(root) != before) ? Result(true, "Verified the Calculator display changed.")
            : Result(false, "The key was invoked but the display did not change. Check Calculator before retrying.");
    }

    // The test host creates only its own hidden handles on a separate message
    // pump. It never locates an external window or changes the user's focus.
    sealed class PrivateWindow : System.Windows.Forms.Form {
        public readonly System.Windows.Forms.TextBox Editor = new System.Windows.Forms.TextBox {
            Multiline = true, Text = "first", AccessibleName = "Private document"
        };
        public readonly System.Windows.Forms.Button Button = new System.Windows.Forms.Button {
            Text = "Private control"
        };
        public int CloseMessages;
        public int ButtonClicks;
        public PrivateWindow() {
            Text = "BEAN LYF private test";
            ShowInTaskbar = false;
            Controls.Add(Editor);
            Controls.Add(Button);
            Button.Click += delegate { Interlocked.Increment(ref ButtonClicks); };
            FormClosed += delegate { System.Windows.Forms.Application.ExitThread(); };
        }
        protected override void WndProc(ref System.Windows.Forms.Message message) {
            if (message.Msg == WM_CLOSE) Interlocked.Increment(ref CloseMessages);
            base.WndProc(ref message);
        }
    }
    static bool PrivateCloseCheck(bool modify, out bool buttonVerified) {
        buttonVerified = false;
        PrivateWindow form = null;
        IntPtr target = IntPtr.Zero, editor = IntPtr.Zero, button = IntPtr.Zero;
        var ready = new ManualResetEvent(false);
        var ui = new Thread(delegate() {
            using (form = new PrivateWindow()) {
                target = form.Handle;
                editor = form.Editor.Handle;
                button = form.Button.Handle;
                ready.Set();
                System.Windows.Forms.Application.Run();
            }
        });
        ui.IsBackground = true;
        ui.SetApartmentState(ApartmentState.STA);
        ui.Start();
        if (!ready.WaitOne(2000)) throw new InvalidOperationException("Private test window did not initialize.");
        int self = Process.GetCurrentProcess().Id;
        Action ownWindow = delegate {
            if (Pid(target) != self || Pid(editor) != self || Pid(button) != self ||
                Win.GetAncestor(editor, 2) != target || Win.GetAncestor(button, 2) != target ||
                Win.IsWindowVisible(target)) throw new InvalidOperationException("Unexpected private test target.");
        };
        try {
            ownWindow();
            var control = AutomationElement.FromHandle(button);
            object action;
            if (control.Current.ProcessId == self && control.Current.ControlType == ControlType.Button &&
                    control.Current.Name == "Private control" && control.TryGetCurrentPattern(InvokePattern.Pattern, out action)) {
                ownWindow();
                ((InvokePattern)action).Invoke();
                buttonVerified = Until(() => Interlocked.CompareExchange(ref form.ButtonClicks, 0, 0) == 1);
            }
            if (Send(editor, EM_GETMODIFY) != 0) return false;
            if (modify && !Append(editor, " unsaved", ownWindow)) return false;
            var outcome = RequestClose(target, self, true, () => editor, ownWindow);
            if (modify) {
                // Flush queued messages before checking that no close was even attempted.
                form.Invoke(new Action(delegate {}));
                return outcome == CloseOutcome.Decision && form.CloseMessages == 0 && Pid(target) == self &&
                       Send(editor, EM_GETMODIFY) != 0 && ReadEditor(editor) == "first unsaved";
            }
            return outcome == CloseOutcome.Closed && ui.Join(1500) && form.CloseMessages == 1 &&
                   Pid(target) != self && Pid(editor) != self;
        } finally {
            if (ui.IsAlive && Pid(target) == self)
                form.BeginInvoke(new Action(System.Windows.Forms.Application.ExitThread));
            ui.Join(1500);
            ready.Dispose();
        }
    }

    // Separate private editor for Unicode append and undo.
    static object SelfTest() {
        bool firstButton, secondButton;
        bool refused = PrivateCloseCheck(true, out firstButton);
        bool closed = PrivateCloseCheck(false, out secondButton);
        bool invoked = firstButton && secondButton;
        using (var edit = new System.Windows.Forms.TextBox {Multiline=true, Text="first"}) {
            IntPtr handle = edit.Handle;
            var element = AutomationElement.FromHandle(handle);
            bool observed = element.Current.ProcessId == Process.GetCurrentProcess().Id &&
                element.Current.NativeWindowHandle == handle.ToInt32() &&
                (element.Current.ControlType == ControlType.Edit || element.Current.ControlType == ControlType.Document);
            edit.SelectAll();
            bool clean = Send(handle, EM_GETMODIFY) == 0;
            bool appended = Append(handle, "\n\u0bb5\u0ba3\u0b95\u0bcd\u0b95\u0bae\u0bcd", delegate {});
            bool dirty = Send(handle, EM_GETMODIFY) != 0;
            edit.Undo();
            bool undone = edit.Text == "first";
            var paths = SystemApps.Keys.Concat(Adobe.Keys).ToDictionary(k => k, k => File.Exists(Launcher(k)));
            bool valid = ValidPath("notepad", Launcher("notepad")) && !ValidPath("notepad", @"C:\Temp\notepad.exe")
                && !ValidPath("calculator", Launcher("notepad"));
            return new {ok = clean && appended && dirty && undone && valid && observed && refused && closed && invoked,
                        clean, appended, dirty, undone, observed, dirty_close_refused = refused, clean_close_verified = closed,
                        private_button_invoked = invoked,
                        valid_paths = valid, launchers = paths, automation = typeof(AutomationElement).Assembly.GetName().Name,
                        process = element.Current.ProcessId == Process.GetCurrentProcess().Id,
                        control = element.Current.ControlType.ProgrammaticName, handle_found = handle.ToInt32() == element.Current.NativeWindowHandle};
        }
    }
    [STAThread]
    static void Main(string[] args) {
        Console.OutputEncoding = new UTF8Encoding(false);
        Win.SetProcessDPIAware();
        var json = new JavaScriptSerializer {MaxJsonLength = 65536};
        object result;
        try {
            if (args.Length == 1 && args[0] == "--self-test") result = SelfTest();
            else {
                var bridge = new DesktopBridge(json.Deserialize<Request>(Console.In.ReadToEnd()));
                bridge.CheckInput();
                result = bridge.Manage();
            }
        } catch (OperationCanceledException) {
            result = new {ok = false, message = "Manual override or disconnect stopped desktop access.", @override = true};
        } catch (InvalidOperationException ex) {
            result = new {ok = false, message = ex.Message};
        } catch (Exception ex) {
            result = new {ok = false, message = "Windows could not verify the action (" + ex.GetType().Name + "). Check the app."};
        }
        Console.Write(json.Serialize(result));
    }
}
