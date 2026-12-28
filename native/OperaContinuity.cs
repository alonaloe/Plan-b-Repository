using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;

// Launch the user's installed Opera using its own profile. No reparenting, cookies,
// remote debugging, browser command shell or flags which create a new profile.
static class OperaContinuity
{
    public const string Workspace = "http://127.0.0.1:4187/chatgpt-workspace.html";
    static readonly Regex PrivateLink = new(@"\Ahttps://chatgpt\.com/(?:g/g-(?:p-)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}/)?c/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z",RegexOptions.CultureInvariant);
    public static bool ValidThread(string? url) => url != null && PrivateLink.IsMatch(url);
    public static bool ValidDestination(string? url) => url == Workspace || ValidThread(url);
    public static bool IsWorkspace(string raw,Uri local) =>
        LocalPolicy.Same(raw,local)&&new Uri(raw).AbsolutePath=="/chatgpt-workspace.html";
    public static bool IsActivation(string raw,Uri local) =>
        LocalPolicy.Same(raw,local)&&new Uri(raw).AbsolutePath=="/api/chatgpt-continuity/open";
    public static string? ActivationRevision(string raw,Uri local)
    {
        if(!IsActivation(raw,local))return null;
        var target=new Uri(raw);
        if(target.Fragment.Length!=0 || !target.Query.StartsWith("?revision=",StringComparison.Ordinal))return null;
        string revision=target.Query["?revision=".Length..];
        return Guid.TryParseExact(revision,"D",out var parsed)&&parsed.ToString("D")==revision?revision:null;
    }
    static string? LocalExecutable(string? raw)
    {
        if(string.IsNullOrWhiteSpace(raw))return null;
        // A registry value is a path, not a command line. Never use PATH or UNC.
        string path=Environment.ExpandEnvironmentVariables(raw.Trim().Trim('"'));
        if(path.Length<4 || !char.IsAsciiLetter(path[0]) || path[1]!=':' || path[2]!='\\' ||
           path.IndexOfAny(['"', '\r','\n','\0'])>=0 || path.AsSpan(2).Contains(':') || !Path.IsPathFullyQualified(path))return null;
        try {
            path=Path.GetFullPath(path);
            string name=Path.GetFileName(path);
            return name.Equals("opera.exe",StringComparison.OrdinalIgnoreCase)||name.Equals("launcher.exe",StringComparison.OrdinalIgnoreCase)?path:null;
        }catch{return null;}
    }
    public static string? FindOpera()
    {
        // Prefer Opera's registered application path, then normal per-user/machine
        // installation directories. Custom portable/unregistered installs may not be found.
        const string key=@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\opera.exe";
        foreach(var hive in new[]{RegistryHive.CurrentUser,RegistryHive.LocalMachine})
        foreach(var view in new[]{RegistryView.Registry64,RegistryView.Registry32}) {
            try {
                using var registry=RegistryKey.OpenBaseKey(hive,view);
                using var entry=registry.OpenSubKey(key);
                string? found=LocalExecutable(entry?.GetValue(null) as string);
                if(found!=null&&File.Exists(found))return found;
            }catch{}
        }
        foreach(var folder in new[]{
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Opera"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"Opera"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),"Opera")
        })
        foreach(string filename in new[]{"launcher.exe","opera.exe"}) {
            string? found=LocalExecutable(Path.Combine(folder,filename));
            if(found!=null&&File.Exists(found))return found;
        }
        return null;
    }
    static ProcessStartInfo Build(string path,string url)
    {
        if(LocalExecutable(path) is not string exe || !ValidDestination(url))throw new InvalidOperationException("Destino Opera não autorizado.");
        var info=new ProcessStartInfo(exe){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe)!};
        info.ArgumentList.Add(url);
        return info;
    }
    public static void Launch(string url)
    {
        string path=FindOpera()??throw new InvalidOperationException("Opera não encontrado. Instale o Opera oficial ou abra http://127.0.0.1:4187/chatgpt-workspace.html nele manualmente, com o Plan-B aberto.");
        using var process=Process.Start(Build(path,url))??throw new InvalidOperationException("O Opera não confirmou a abertura.");
    }
    // Read the saved address via the authenticated trusted local view. Never use
    // an external page, Opera session, or a remote request to retrieve the link.
    public static async Task<string?> ReadLink(CoreWebView2 core,Uri local,string? expectedRevision=null)
    {
        if(!LocalPolicy.Same(core.Source,local))throw new InvalidOperationException("Volte à tela local do Plan-B.");
        string origin=JsonSerializer.Serialize(local.GetLeftPart(UriPartial.Authority));
        string script="(async()=>{if(location.origin!=="+origin+"||document.querySelector('meta[name=planb-desktop]')?.content!=='local')return {status:0};"+
            "const r=await fetch('/api/chatgpt-continuity',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(9000)});"+
            "const data=r.ok?await r.json():null;return {status:r.status,url:data?.url??null,revision:data?.revision??null};})()";
        string raw=await core.CallDevToolsProtocolMethodAsync("Runtime.evaluate",JsonSerializer.Serialize(new{expression=script,awaitPromise=true,returnByValue=true})).WaitAsync(TimeSpan.FromSeconds(12));
        using var doc=JsonDocument.Parse(raw);
        if(!LocalPolicy.Same(core.Source,local)||doc.RootElement.TryGetProperty("exceptionDetails",out _)||
            !doc.RootElement.TryGetProperty("result",out var result)||!result.TryGetProperty("value",out var value)||
            !value.TryGetProperty("status",out var code)||!code.TryGetInt32(out int status))
            throw new InvalidOperationException("Vínculo local indisponível.");
        if(status==401){
            if(expectedRevision!=null)throw new InvalidOperationException("Acesso bloqueado. Desbloqueie o Plan-B e atualize a central.");
            return null; // Menu fallback opens the Opera workspace.
        }
        if(status!=200||!value.TryGetProperty("url",out var item))throw new InvalidOperationException("Vínculo local indisponível.");
        if(expectedRevision!=null&&(!value.TryGetProperty("revision",out var rev)||rev.ValueKind!=JsonValueKind.String||
            rev.GetString()!=expectedRevision||item.ValueKind==JsonValueKind.Null))throw new InvalidOperationException("O vínculo mudou. Atualize a central antes de abrir.");
        if(item.ValueKind==JsonValueKind.Null)return null;
        string? url=item.GetString();
        return ValidThread(url)?url:throw new InvalidOperationException("Vínculo inválido.");
    }
    public static bool Check()
    {
        const string normal="https://chatgpt.com/c/11111111-2222-3333-4444-555555555555";
        const string project="https://chatgpt.com/g/g-p-a1-plan-b/c/11111111-2222-3333-4444-555555555555";
        if(!ValidDestination(Workspace)||!ValidThread(normal)||!ValidThread(project)||
           ValidDestination("http://127.0.0.1:4187/")||ValidThread(normal+"?secret=1")||
           ValidThread("https://chatgpt.com/share/11111111-2222-3333-4444-555555555555")||
           ValidThread("https://chatgpt.com.evil/c/11111111-2222-3333-4444-555555555555")||
           LocalExecutable(@"\\server\share\opera.exe")!=null ||
           LocalExecutable(@"C:\Opera\opera.exe --remote-debugging-port=9222")!=null)return false;
        var local=new Uri("http://127.0.0.1:4187/");
        const string revision="11111111-2222-3333-4444-555555555555";
        string activation=local+"api/chatgpt-continuity/open?revision="+revision;
        if(!IsWorkspace(Workspace,local)||IsWorkspace(project,local)||
           ActivationRevision(activation,local)!=revision||ActivationRevision(activation+"&other=1",local)!=null||
           ActivationRevision(activation+"#fragment",local)!=null||
           ActivationRevision("http://127.0.0.1:4199/api/chatgpt-continuity/open?revision="+revision,local)!=null)return false;
        var info=Build(@"C:\Program Files\Opera\launcher.exe",project);
        return !info.UseShellExecute&&info.ArgumentList.Count==1&&info.ArgumentList[0]==project;
    }
}
