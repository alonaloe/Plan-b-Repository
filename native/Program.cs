using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        if (args.SequenceEqual(new[]{"--policy-test"}))
        {
            Environment.ExitCode = LocalPolicy.Check() && BrowserPolicy.Check() && OperaContinuity.Check() ? 0 : 1;
            return;
        }
        bool fallbackSmoke = args.SequenceEqual(new[]{"--startup-fallback-test"});
        bool smoke = fallbackSmoke || args.SequenceEqual(new[]{"--smoke-test"});
        if (args.Length != 0 && !smoke) { Environment.ExitCode = 2; return; }
        ApplicationConfiguration.Initialize();
        using var form = new PlanBWindow(smoke, fallbackSmoke);
        Application.Run(form);
        Environment.ExitCode = form.Result;
    }
}

static class LocalPolicy
{
    public static bool Ready(string value, bool smoke, out Uri? uri)
    {
        return Uri.TryCreate(value, UriKind.Absolute, out uri) &&
            uri.Scheme == Uri.UriSchemeHttp && uri.Host == "127.0.0.1" &&
            uri.UserInfo.Length == 0 && uri.AbsolutePath == "/" &&
            uri.Query.Length == 0 && uri.Fragment.Length == 0 &&
            (smoke ? uri.Port >= 1024 : uri.Port == 4187);
    }
    public static bool Same(string value, Uri expected) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == expected.Scheme &&
        uri.Host == expected.Host && uri.Port == expected.Port && uri.UserInfo.Length == 0;
    public static bool External(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
        uri.Scheme == Uri.UriSchemeHttps && uri.UserInfo.Length == 0 && !uri.IsLoopback;
    public static bool Check() =>
        Ready("http://127.0.0.1:4187", false, out var origin) && origin != null &&
        Same("http://127.0.0.1:4187/#/nucleo", origin) &&
        !Same("http://127.0.0.1:4190/", origin) &&
        !Same("https://127.0.0.1:4187/", origin) &&
        !Same("http://127.0.0.1.evil.test:4187/", origin) &&
        !Ready("http://127.0.0.1:4187/api/ping", false, out _) &&
        !Ready("http://user@127.0.0.1:4187/", false, out _) &&
        !Ready("http://localhost:4187/", false, out _) &&
        !External("file:///C:/Windows/") && !External("https://localhost/") &&
        External("https://example.com/");
}

sealed class PlanBWindow : Form
{
    readonly bool smoke, fallbackSmoke;
    readonly string root = Path.GetDirectoryName(Environment.ProcessPath) ?? AppContext.BaseDirectory;
    readonly Label status = new() { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
        Text = "Iniciando Plan-B no computador…", ForeColor = Color.FromArgb(224,164,88), Font = new Font("Segoe UI", 15) };
    readonly Button fallback = new() { Dock = DockStyle.Bottom, Height = 54, Visible = false, Text = "Abrir painel local no navegador", BackColor = Color.FromArgb(224,164,88), ForeColor = Color.FromArgb(20,18,15), FlatStyle = FlatStyle.Flat };
    readonly WebView2 view = new() { Dock = DockStyle.Fill, Visible = false };
    readonly MenuStrip menu = new() { Visible = false, Dock = DockStyle.Top };
    BrowserPane? browser;
    Uri? localOrigin;
    Process? server;
    string? smokeProfile;
    bool closing, allowClose, operaBusy;
    public int Result { get; private set; }
    public PlanBWindow(bool smoke, bool fallbackSmoke = false)
    {
        this.smoke = smoke; this.fallbackSmoke = fallbackSmoke;
        Text = "Plan-B — Desktop";
        BackColor = Color.FromArgb(20,18,15);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1260, 820);
        MinimumSize = new Size(380, 480);
        Controls.Add(view);
        Controls.Add(status);
        Controls.Add(fallback); fallback.Click += (_,_) => OpenLocalFallback();
        var plan = new ToolStripMenuItem("Plan-B");
        plan.Click += (_, _) => CloseBrowser();
        var navigation = new ToolStripMenuItem("Navegação");
        navigation.Click += async (_, _) => await ShowBrowser();
        menu.Items.Add(plan);
        menu.Items.Add(navigation);
        var opera = new ToolStripMenuItem("ChatGPT no Opera");
        opera.DropDownItems.Add("Abrir central no Opera",null,async (_,_)=>await OpenOpera(false));
        opera.DropDownItems.Add("Retomar conversa vinculada",null,async (_,_)=>await OpenOpera(true));
        menu.Items.Add(opera);
        Controls.Add(menu);
        MainMenuStrip = menu;
        Shown += async (_, _) => await StartAsync();
        FormClosing += CloseAsync;
    }

    async Task StartAsync()
    {
        try
        {
            VerifyBootstrap();
            var node = Path.Combine(root, "runtime", "node.exe");
            var launcher = Path.Combine(root, "desktop", "launcher.mjs");
            if (!File.Exists(node) || !File.Exists(launcher)) throw new InvalidOperationException("Extraia o pacote completo antes de abrir.");
            var info = new ProcessStartInfo(node) {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true
            };
            info.ArgumentList.Add(launcher);
            info.ArgumentList.Add(smoke ? "native-smoke" : "native-serve");
            var ready = new TaskCompletionSource<Uri>(TaskCreationOptions.RunContinuationsAsynchronously);
            server = new Process { StartInfo = info, EnableRaisingEvents = true };
            server.OutputDataReceived += (_, e) => {
                if (e.Data is string line && line.StartsWith("PLANB_NATIVE_READY ", StringComparison.Ordinal) &&
                    LocalPolicy.Ready(line["PLANB_NATIVE_READY ".Length..], smoke, out var uri) && uri != null)
                    ready.TrySetResult(uri);
            };
            server.ErrorDataReceived += (_, _) => { }; // Drain; do not persist private logs.
            server.Exited += (_, _) => {
                ready.TrySetException(new InvalidOperationException("O servidor local não iniciou ou encerrou. Consulte Launcher.cmd → Diagnóstico."));
                if (IsHandleCreated && !IsDisposed) try { BeginInvoke(new Action(() => {
                    if (!closing) Fail("Servidor local encerrado. Feche e reabra o Plan-B; consulte o Launcher se persistir.");
                })); } catch (InvalidOperationException) { }
            };
            if (!server.Start()) throw new InvalidOperationException("Não foi possível iniciar o servidor local.");
            server.BeginOutputReadLine(); server.BeginErrorReadLine();
            var origin = await ready.Task.WaitAsync(TimeSpan.FromSeconds(30));
            localOrigin=origin;
            if (closing) return;
            // Local server is independent of the WebView runtime. Let the owner access
            // the verified loopback origin even if the native view cannot initialize.
            if (fallbackSmoke) {
                using var http=new System.Net.Http.HttpClient { Timeout=TimeSpan.FromSeconds(10) };
                string html=await http.GetStringAsync(origin);
                if(!html.Contains("planb-desktop",StringComparison.Ordinal))throw new InvalidOperationException("Painel local não respondeu.");
                Fail("Teste de recuperação do navegador.");
                return;
            }
            if (string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString()))
                throw new InvalidOperationException("Microsoft Edge WebView2 Runtime ausente.");
            string profile;
            if (smoke) { smokeProfile = Path.Combine(Path.GetTempPath(), "planb-native-profile-"+Guid.NewGuid().ToString("N")); profile = smokeProfile; }
            else profile = Path.Combine(root, "Dados", "Navegador-Nativo");
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder:profile);
            await view.EnsureCoreWebView2Async(env);
            if (closing) return;
            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.NavigationStarting += (_, e) => {
                // A linked-conversation click in the trusted native central opens Opera,
                // not the WebView2 external browser (which has a separate login/profile).
                if (OperaContinuity.IsActivation(e.Uri,origin)) {
                    e.Cancel=true;HandleOperaActivation(core,origin,e.Uri,e.IsUserInitiated);return;
                }
                if (LocalPolicy.Same(e.Uri, origin)) return;
                e.Cancel = true;
                if (e.IsUserInitiated) OpenExternal(e.Uri);
            };
            core.FrameNavigationStarting += (_, e) => {
                if (!LocalPolicy.Same(e.Uri, origin) && e.Uri != "about:blank" && e.Uri != "about:srcdoc") e.Cancel = true;
            };
            core.NewWindowRequested += (_, e) => {
                e.Handled = true;
                if (!e.IsUserInitiated) return;
                if (OperaContinuity.IsActivation(e.Uri,origin)) {HandleOperaActivation(core,origin,e.Uri,true);return;}
                if (LocalPolicy.Same(e.Uri, origin)) core.Navigate(e.Uri);
                else OpenExternal(e.Uri);
            };
            core.PermissionRequested += (_, e) => {
                if (!LocalPolicy.Same(e.Uri, origin)) e.State = CoreWebView2PermissionState.Deny;
            };
            core.NavigationCompleted += async (_, e) => {
                if (closing) return;
                if (!e.IsSuccess) { Fail("Não foi possível carregar o Plan-B local."); return; }
                if (!smoke) return;
                try {
                    bool success = false;
                    for (int i = 0; i < 40; i++) {
                        var result = await core.ExecuteScriptAsync("!!document.querySelector('.shell') && document.querySelector('meta[name=planb-desktop]')?.content === 'local'");
                        if (result == "true") { success = true; break; }
                        await Task.Delay(200);
                    }
                    if (!success) Result = 3;
                    else {
                        if(await OperaContinuity.ReadLink(core,origin)!=null)throw new InvalidOperationException("Vínculo inicial inesperado.");
                        const string testLink="https://chatgpt.com/g/g-p-planb-test/c/11111111-2222-3333-4444-555555555555";
                        const string pinScript="(async()=>{const r=await fetch('/api/chatgpt-continuity',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url:'"+testLink+"',revision:null,confirmed:true})});return {status:r.status,revision:(await r.json()).revision};})()";
                        string pinRaw=await core.CallDevToolsProtocolMethodAsync("Runtime.evaluate",JsonSerializer.Serialize(new{expression=pinScript,awaitPromise=true,returnByValue=true})).WaitAsync(TimeSpan.FromSeconds(12));
                        using(var pinDoc=JsonDocument.Parse(pinRaw)){
                            var pin=pinDoc.RootElement.GetProperty("result").GetProperty("value");
                            var rev=pin.GetProperty("revision").GetString();
                            if(pin.GetProperty("status").GetInt32()!=200||rev==null||await OperaContinuity.ReadLink(core,origin,rev)!=testLink)
                                throw new InvalidOperationException("Vínculo fictício não recuperado na janela nativa.");
                            bool staleBlocked=false;
                            try {await OperaContinuity.ReadLink(core,origin,Guid.NewGuid().ToString("D"));}
                            catch(InvalidOperationException){staleBlocked=true;}
                            if(!staleBlocked)throw new InvalidOperationException("Revisão obsoleta aceita.");
                        }
                        string webSmokeProfile = Path.Combine(Path.GetTempPath(), "planb-web-smoke-" + Guid.NewGuid().ToString("N"));
                        var pane = new BrowserPane(webSmokeProfile, true, () => {}, text=>HubCapture.Save(core,origin,text));
                        Controls.Add(pane); pane.BringToFront();
                        try { if (!await pane.SmokeAsync(origin,(text,receipt)=>HubCapture.VerifySmoke(core,origin,text,receipt))) { SmokeLog("Isolated navigation test failed"); Result = 5; } }
                        finally { pane.Dispose(); try { Directory.Delete(webSmokeProfile, true); } catch { } }
                    }
                } catch (Exception ex) { SmokeLog(ex.ToString()); Result = 3; }
                Close();
            };
            fallback.Visible=false; status.Visible = false; view.Visible = true; view.BringToFront(); menu.Visible = !smoke; menu.BringToFront();
            core.Navigate(origin.AbsoluteUri);
        }
        catch (Exception ex) { if (smoke) SmokeLog(ex.ToString()); if (!closing) Fail(ex is WebView2RuntimeNotFoundException ? "Microsoft WebView2 Runtime não encontrado. Instale-o pela página oficial da Microsoft." : ex.Message); }
    }
    void HandleOperaActivation(CoreWebView2 core,Uri origin,string target,bool userInitiated)
    {
        if(!userInitiated||!OperaContinuity.IsWorkspace(core.Source,origin))return;
        var revision=OperaContinuity.ActivationRevision(target,origin);
        if(revision!=null)_=OpenOpera(true,revision);
    }
    async Task OpenOpera(bool resume,string? expectedRevision=null)
    {
        if(smoke||closing||Result!=0||localOrigin==null||view.CoreWebView2==null||operaBusy)return;
        operaBusy=true;
        try {
            string url=OperaContinuity.Workspace;
            if(resume)url=await OperaContinuity.ReadLink(view.CoreWebView2,localOrigin,expectedRevision)??url;
            if(!closing)OperaContinuity.Launch(url);
        }catch(InvalidOperationException ex){if(!closing)MessageBox.Show(this,ex.Message,"ChatGPT no Opera");}
        catch{if(!closing)MessageBox.Show(this,"Não foi possível abrir o Opera. Abra o navegador e a central local manualmente.","ChatGPT no Opera");}
        finally{operaBusy=false;}
    }

    async Task ShowBrowser(string? url = null)
    {
        if (closing || Result != 0 || view.CoreWebView2 == null) return;
        if (browser != null) { if (url != null) browser.Navigate(url); return; }
        var pane = new BrowserPane(Path.Combine(root, "Dados", "Navegacao-Web"), false, CloseBrowser, SaveToHub);
        browser = pane;
        Controls.Add(pane);
        view.Visible = false; pane.BringToFront(); menu.BringToFront();
        try {
            await pane.InitializeAsync();
            if (browser == pane && url != null) pane.Navigate(url);
        } catch {
            if (browser == pane) { CloseBrowser(); MessageBox.Show(this, "Não foi possível iniciar a navegação. O Plan-B local continua disponível.", "Plan-B"); }
        }
    }
    async Task<HubReceipt> SaveToHub(string text)
    {
        if(closing || localOrigin==null || view.CoreWebView2==null)
            throw new InvalidOperationException("Abra o Plan-B local antes de salvar.");
        return await HubCapture.Save(view.CoreWebView2,localOrigin,text);
    }
    void CloseBrowser()
    {
        if (browser == null) return;
        var pane = browser; browser = null;
        Controls.Remove(pane); pane.Dispose();
        if (!closing) { view.Visible = true; view.BringToFront(); menu.BringToFront(); }
    }
    void VerifyBootstrap()
    {
        string[] required = ["Plan-B.exe", "runtime/node.exe", "desktop/launcher.mjs", "desktop/native-session.mjs", "desktop/maintenance.mjs", "desktop/supervisor.mjs", "desktop/document-text.mjs"];
        string[] optional = ["WebView2Loader.dll", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll"];
        using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(root, "native-package.json")));
        if (doc.RootElement.GetProperty("format").GetInt32()!=1) throw new InvalidOperationException("Manifesto nativo incompatível.");
        var files=doc.RootElement.GetProperty("files");
        foreach (string path in required) if (!files.TryGetProperty(path,out _)) throw new InvalidOperationException("Pacote nativo incompleto.");
        foreach (var entry in files.EnumerateObject()) {
            if (!required.Contains(entry.Name) && !optional.Contains(entry.Name)) throw new InvalidOperationException("Arquivo de inicialização inesperado.");
            using var stream=File.OpenRead(Path.Combine(root,entry.Name.Replace('/',Path.DirectorySeparatorChar)));
            string actual=Convert.ToHexString(SHA256.HashData(stream));
            if (!actual.Equals(entry.Value.GetString(),StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Arquivo de inicialização alterado. Extraia novamente o pacote confiável.");
        }
    }
    void OpenExternal(string url)
    {
        if (smoke || !LocalPolicy.External(url)) return;
        if (BrowserPolicy.PublicHttps(url, out _)) {
            var choice = MessageBox.Show(this, "Abrir dentro da área de navegação isolada do Plan-B?\n" + new Uri(url).GetLeftPart(UriPartial.Authority) + "\nSim = dentro do Plan-B; Não = escolher navegador padrão.", "Navegação", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (choice == DialogResult.Yes) { _ = ShowBrowser(url); return; }
            if (choice == DialogResult.Cancel) return;
        }
        if (MessageBox.Show(this, "Abrir este link HTTPS no navegador padrão do Windows?\n"+new Uri(url).GetLeftPart(UriPartial.Authority),
            "Link externo ao Plan-B", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes)
            try { Process.Start(new ProcessStartInfo(url){UseShellExecute=true}); } catch { MessageBox.Show(this,"Não foi possível abrir o link."); }
    }
    void SmokeLog(string message)
    {
        if (smoke) try { File.AppendAllText(Path.Combine(root, "native-smoke.log"), message + Environment.NewLine); } catch { }
    }
    bool LocalServerReady()
    {
        try { return !closing && localOrigin!=null && LocalPolicy.Ready(localOrigin.AbsoluteUri,smoke,out _) && server!=null && !server.HasExited; }
        catch { return false; }
    }
    void OpenLocalFallback()
    {
        if(!LocalServerReady() || localOrigin==null) { fallback.Visible=false; status.Text="Servidor local indisponível. Feche e reabra o Plan-B."; return; }
        try {
            Process.Start(new ProcessStartInfo(localOrigin.AbsoluteUri) { UseShellExecute=true });
            status.Text="Painel aberto no navegador. Mantenha esta janela aberta para o servidor continuar funcionando.";
        } catch { status.Text="Não foi possível abrir o navegador automaticamente. Abra o endereço local: "+localOrigin.AbsoluteUri; }
    }
    void Fail(string message)
    {
        SmokeLog(message);
        Result = 1;
        view.Visible = false; status.Visible = true;
        bool available=LocalServerReady();
        status.Text = available ? message+"\nO servidor local continua funcionando. Use a opção abaixo." : message;
        status.BringToFront();
        fallback.Visible=available&&!smoke;
        if(fallback.Visible) fallback.BringToFront();
        if (fallbackSmoke) {
            if(available && message=="Teste de recuperação do navegador.") { SmokeLog("PASS: forced native display failure; verified local server remains available"); Result=0; }
            else Result=6;
        }
        if (smoke) Close();
    }
    async void CloseAsync(object? sender, FormClosingEventArgs e)
    {
        if (allowClose) return;
        e.Cancel = true;
        if (closing) return;
        closing = true;
        fallback.Visible=false;
        status.Text = "Encerrando servidor local e preservando o banco…";
        view.Visible=false; status.Visible=true; status.BringToFront();
        // Dispose the view before requesting shutdown; it may hold live HTTP connections.
        CloseBrowser();
        view.Dispose();
        if (server != null)
        {
            try {
                if (!server.HasExited) {
                    await server.StandardInput.WriteLineAsync("shutdown");
                    server.StandardInput.Close();
                    await server.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(20));
                }
                if (server.ExitCode != 0) Result = 4;
            } catch {
                Result = 4;
                if (!smoke) MessageBox.Show(this, "O servidor não confirmou encerramento. Não foi finalizado à força. Consulte o Launcher antes de abrir novamente.", "Plan-B");
            }
            server.Dispose();
        }
        if (smokeProfile != null) try { Directory.Delete(smokeProfile, true); } catch { }
        allowClose=true;
        Close();
    }
}
