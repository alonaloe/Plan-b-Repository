using System.Net;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class BrowserPolicy
{
    // Only ordinary public-looking DNS HTTPS origins. This does not certify DNS or site ownership.
    public static bool PublicHttps(string? raw, out Uri? uri)
    {
        if (!Uri.TryCreate(raw, UriKind.Absolute, out uri) || uri.Scheme != Uri.UriSchemeHttps ||
            uri.Port != 443 || uri.UserInfo.Length != 0 || uri.IsLoopback ||
            uri.HostNameType != UriHostNameType.Dns || raw!.Length > 8192) return false;
        string host = uri.IdnHost.ToLowerInvariant();
        if (!host.Contains('.') || host.EndsWith('.') || IPAddress.TryParse(host, out _)) return false;
        string[] local = [".local", ".localhost", ".internal", ".home", ".lan", ".corp", ".test", ".invalid", ".onion", ".arpa"];
        return !local.Any(host.EndsWith);
    }
    public static string? ShareAddress(string? raw)
    {
        if (!PublicHttps(raw, out var uri) || uri == null) return null;
        // Strip query, fragment and userinfo. Paths may still be private; show preview.
        string address = uri.GetLeftPart(UriPartial.Path);
        return address.Length <= 2048 ? address : null;
    }
    public static bool Check() =>
        PublicHttps("https://chatgpt.com/", out _) &&
        PublicHttps("https://www.google.com:443/search?q=test", out _) &&
        !PublicHttps("http://example.com/", out _) &&
        !PublicHttps("https://127.0.0.1/", out _) &&
        !PublicHttps("https://[::1]/", out _) &&
        !PublicHttps("https://192.168.1.1/", out _) &&
        !PublicHttps("https://localhost/", out _) &&
        !PublicHttps("https://pc.local/", out _) &&
        !PublicHttps("https://example.com:4187/", out _) &&
        !PublicHttps("https://user@example.com/", out _) &&
        !PublicHttps("file:///C:/", out _) &&
        !PublicHttps("javascript:alert(1)", out _) &&
        ShareAddress("https://example.com/a?token=private#secret") == "https://example.com/a";
}

sealed class BrowserPane : UserControl
{
    readonly string profile;
    readonly bool smoke;
    readonly Action close;
    readonly WebView2 web = new() { Dock = DockStyle.Fill, Visible = false };
    readonly ToolStrip bar = new() { Dock = DockStyle.Top, GripStyle = ToolStripGripStyle.Hidden, AutoSize = true };
    readonly TextBox address = new() { Dock = DockStyle.Top, PlaceholderText = "https://..." };
    readonly Label info = new() { Dock = DockStyle.Bottom, AutoSize = false, Height = 46,
        Text = "Área online separada. Escolha um site ou digite um endereço HTTPS. Voltar encerra a navegação.",
        ForeColor = Color.FromArgb(231, 220, 200), BackColor = Color.FromArgb(35, 30, 25) };
    readonly ToolStripButton back = new("←"), forward = new("→"), copy = new("Copiar link"), go = new("Abrir");
    readonly ToolStripDropDownButton sites = new("Sites");
    bool initialized, disposed, allowedPage;
    int blocked;

    public BrowserPane(string profile, bool smoke, Action close)
    {
        this.profile = profile; this.smoke = smoke; this.close = close;
        Dock = DockStyle.Fill;
        BackColor = Color.FromArgb(25, 22, 19);
        bar.BackColor = Color.FromArgb(48, 41, 33);
        bar.ForeColor = Color.FromArgb(242, 229, 209);
        var returnButton = new ToolStripButton("Plan-B");
        returnButton.Click += (_, _) => close();
        back.Click += (_, _) => { if (web.CoreWebView2?.CanGoBack == true) web.CoreWebView2.GoBack(); };
        forward.Click += (_, _) => { if (web.CoreWebView2?.CanGoForward == true) web.CoreWebView2.GoForward(); };
        go.Click += (_, _) => Navigate(address.Text);
        copy.Click += (_, _) => CopyLink();
        foreach (var (name,url) in new[]{("ChatGPT","https://chatgpt.com/"),("Google","https://www.google.com/"),("Claude","https://claude.ai/"),("Gemini","https://gemini.google.com/")})
            sites.DropDownItems.Add(name, null, (_, _) => Navigate(url));
        bar.Items.AddRange([returnButton,back,forward,sites,go,copy]);
        address.KeyDown += (sender, e) => { if(e.KeyCode == Keys.Enter) {e.SuppressKeyPress=true;Navigate(address.Text);} };
        Controls.Add(web);
        Controls.Add(info);
        Controls.Add(address);
        Controls.Add(bar);
        UpdateButtons();
    }
    public async Task InitializeAsync()
    {
        var env = await CoreWebView2Environment.CreateAsync(userDataFolder:profile);
        if (disposed) return;
        await web.EnsureCoreWebView2Async(env);
        if (disposed) return;
        var core = web.CoreWebView2;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.NavigationStarting += (sender, e) => {
            if (!BrowserPolicy.PublicHttps(e.Uri, out _)) { e.Cancel = true; blocked++; info.Text = "Endereço bloqueado: use HTTPS público na porta padrão."; return; }
            allowedPage = false; UpdateButtons();
        };
        core.FrameNavigationStarting += (sender, e) => {
            if (!BrowserPolicy.PublicHttps(e.Uri, out _) && e.Uri != "about:blank" && e.Uri != "about:srcdoc") e.Cancel = true;
        };
        core.NewWindowRequested += (sender, e) => {
            e.Handled = true;
            if (e.IsUserInitiated && BrowserPolicy.PublicHttps(e.Uri, out _))
                info.Text = "O site solicitou outra janela. Copie ou digite o destino se desejar abri-lo nesta área.";
        };
        core.LaunchingExternalUriScheme += (sender, e) => e.Cancel = true;
        core.DownloadStarting += (sender, e) => { e.Cancel = true; e.Handled = true; info.Text = "Download bloqueado nesta versão. Use o navegador padrão para arquivos."; };
        core.PermissionRequested += (sender, e) => { e.State = CoreWebView2PermissionState.Deny; e.Handled = true; };
        core.ServerCertificateErrorDetected += (sender, e) => e.Action = CoreWebView2ServerCertificateErrorAction.Cancel;
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested += (sender, e) => {
            string url = e.Request.Uri;
            if (smoke && url == "https://example.com/planb-test") {
                var body = new MemoryStream(Encoding.UTF8.GetBytes("<html><body><h1 id='verify'>Plan-B Web isolado</h1></body></html>"));
                e.Response = env.CreateWebResourceResponse(body, 200, "OK", "Content-Type: text/html; charset=utf-8");
            } else if (smoke || !BrowserPolicy.PublicHttps(url, out _)) {
                e.Response = env.CreateWebResourceResponse(new MemoryStream(), 403, "Blocked", "Content-Type: text/plain");
            }
        };
        core.NavigationCompleted += (sender, e) => {
            if (disposed) return;
            allowedPage = e.IsSuccess && BrowserPolicy.PublicHttps(core.Source, out _);
            if (allowedPage) { address.Text = core.Source; info.Text = "Página online; conteúdo não verificado. Nenhum dado foi enviado ao Hub."; }
            else info.Text = "Página não carregada. Verifique internet ou compatibilidade do site.";
            UpdateButtons();
        };
        core.HistoryChanged += (_, _) => UpdateButtons();
        initialized = true;
        web.Visible = true;
        UpdateButtons();
    }
    public void Navigate(string raw)
    {
        if (!initialized || disposed) return;
        string candidate = raw.Trim();
        if (!candidate.Contains("://", StringComparison.Ordinal) && !candidate.Contains(':')) candidate = "https://" + candidate;
        if (!BrowserPolicy.PublicHttps(candidate, out var uri) || uri == null) { info.Text = "Digite um endereço HTTPS público válido."; return; }
        allowedPage = false; UpdateButtons();
        web.CoreWebView2.Navigate(uri.AbsoluteUri);
    }
    void UpdateButtons()
    {
        back.Enabled = initialized && web.CoreWebView2?.CanGoBack == true;
        forward.Enabled = initialized && web.CoreWebView2?.CanGoForward == true;
        go.Enabled = sites.Enabled = address.Enabled = initialized;
        copy.Enabled = initialized && allowedPage;
    }
    void CopyLink()
    {
        if (!allowedPage || BrowserPolicy.ShareAddress(web.CoreWebView2?.Source) is not string link) { info.Text = "Link indisponível ou longo demais."; return; }
        if (MessageBox.Show(this, "Copiar somente este endereço para sua área de transferência?\n\n" + link +
            "\n\nParâmetros e fragmento removidos; o caminho ainda pode conter dados privados. Cole em Captura rápida para revisar e salvar.", "Captura voluntária", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        try { Clipboard.SetText(link); info.Text = "Link copiado. Abra Captura rápida no Plan-B para revisar e salvar."; }
        catch { info.Text = "Área de transferência indisponível."; }
    }
    public async Task<bool> SmokeAsync(Uri local)
    {
        await InitializeAsync();
        Navigate("https://example.com/planb-test");
        for (int i=0; i<50 && !allowedPage; i++) await Task.Delay(100);
        if (!allowedPage || await web.CoreWebView2.ExecuteScriptAsync("document.querySelector('#verify')?.textContent") != "\"Plan-B Web isolado\"") return false;
        int prior = blocked;
        web.CoreWebView2.Navigate(local.AbsoluteUri);
        for (int i=0; i<30 && blocked==prior; i++) await Task.Delay(100);
        return blocked > prior && web.CoreWebView2.Source == "https://example.com/planb-test";
    }
    protected override void Dispose(bool disposing)
    {
        disposed = true;
        base.Dispose(disposing);
    }
}
