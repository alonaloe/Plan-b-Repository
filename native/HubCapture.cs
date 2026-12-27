using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;

sealed record HubReceipt(long Id, bool Duplicate);

static class HubCapture
{
    const string OriginLabel = "Navegação Plan-B";
    static readonly Regex Hash = new("^[0-9a-f]{64}$", RegexOptions.CultureInvariant);
    static string J(object? value) => JsonSerializer.Serialize(value);

    // This code runs only in the trusted Plan-B WebView, with its existing authenticated session.
    // The external webview has no message/host bridge, and never receives the origin or response.
    static async Task<JsonElement> Post(CoreWebView2 core, Uri local, string action, object body)
    {
        if (!LocalPolicy.Same(core.Source,local) || action is not ("import-preview" or "import" or "list"))
            throw new InvalidOperationException("A tela local não está disponível. Volte ao Plan-B.");
        string origin = J(local.GetLeftPart(UriPartial.Authority));
        string payload = J(body);
        string route = J("/api/capture-hub/"+action);
        string script = "(async()=>{if(location.origin!=="+origin+"||document.querySelector('meta[name=planb-desktop]')?.content!=='local')return {status:0};"+
            "const r=await fetch("+route+",{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify("+payload+"),signal:AbortSignal.timeout(9000)});"+
            "return {status:r.status,data:await r.json()};})()";
        string raw = await core.CallDevToolsProtocolMethodAsync("Runtime.evaluate", J(new {expression=script, awaitPromise=true, returnByValue=true})).WaitAsync(TimeSpan.FromSeconds(12));
        using var doc = JsonDocument.Parse(raw);
        if (!LocalPolicy.Same(core.Source,local) || doc.RootElement.TryGetProperty("exceptionDetails",out _) ||
            !doc.RootElement.TryGetProperty("result",out var result) || !result.TryGetProperty("value",out var value) ||
            !value.TryGetProperty("status",out var statusNode) || !statusNode.TryGetInt32(out int status))
            throw new InvalidOperationException("O Hub não confirmou a operação. Tente novamente com o mesmo texto.");
        if (status == 401) throw new InvalidOperationException("Desbloqueie o Plan-B antes de salvar no Hub.");
        if (status is not (200 or 201) || !value.TryGetProperty("data",out var data))
            throw new InvalidOperationException("O Hub não confirmou a operação. Tente novamente com o mesmo texto.");
        return data.Clone();
    }
    public static async Task<HubReceipt> Save(CoreWebView2 core, Uri local, string text)
    {
        text = text.Trim();
        if (text.Length is 0 or > 8000) throw new InvalidOperationException("Revise um texto de 1 a 8.000 caracteres.");
        // JSON array of one string preserves multiline text; server handles duplicate/conflict checks.
        string raw = J(new[]{text});
        var input = new {origin=OriginLabel,format="json",raw};
        var preview = await Post(core,local,"import-preview",input);
        var digest = preview.GetProperty("digest").GetString();
        var items = preview.GetProperty("items");
        if (digest == null || !Hash.IsMatch(digest) || items.GetArrayLength()!=1 ||
            items[0].GetProperty("text").GetString()!=text)
            throw new InvalidOperationException("A prévia do Hub não corresponde ao texto revisado.");
        var key = items[0].GetProperty("key").GetString();
        if (key == null || !Hash.IsMatch(key)) throw new InvalidOperationException("Prévia inválida.");
        var saved = await Post(core,local,"import",new {origin=OriginLabel,format="json",raw,digest,selected=new[]{key},confirmed=true});
        var receipts = saved.GetProperty("receipts");
        if (receipts.GetArrayLength()!=1 || receipts[0].GetProperty("key").GetString()!=key ||
            !receipts[0].GetProperty("id").TryGetInt64(out long id) || id<=0)
            throw new InvalidOperationException("Não foi possível confirmar o registro. Tente novamente com o mesmo texto.");
        bool duplicate = receipts[0].GetProperty("duplicate").GetBoolean();
        if (saved.GetProperty("imported").GetInt32() != (duplicate?0:1) ||
            saved.GetProperty("duplicates").GetInt32() != (duplicate?1:0))
            throw new InvalidOperationException("Confirmação do Hub inconsistente.");
        return new HubReceipt(id,duplicate);
    }
    public static async Task<bool> VerifySmoke(CoreWebView2 core, Uri local, string text, HubReceipt receipt)
    {
        var result = await Post(core,local,"list",new {state="pendente",query="Plan-B Web isolado",page=1});
        var items = result.GetProperty("items");
        return items.GetArrayLength()==1 && items[0].GetProperty("id").GetInt64()==receipt.Id &&
            items[0].GetProperty("text").GetString()==text &&
            items[0].GetProperty("importOrigin").GetString()==OriginLabel;
    }
}

sealed class HubCaptureDialog : Form
{
    readonly TextBox text = new() { Multiline=true, AcceptsReturn=true, ScrollBars=ScrollBars.Vertical, MaxLength=8000, Dock=DockStyle.Fill };
    readonly Label status = new() { Dock=DockStyle.Fill, AutoSize=false, Text="Revise o trecho e o endereço. O texto será salvo localmente como informação a avaliar. Não será enviado à IA." };
    readonly Button save = new() { Text="Salvar no Hub",AutoSize=true };
    readonly Button cancel = new() { Text="Cancelar",AutoSize=true };
    readonly Func<string,Task<HubReceipt>> commit;
    bool busy;
    public HubReceipt? Receipt {get;private set;}
    public HubCaptureDialog(string initial, Func<string,Task<HubReceipt>> commit)
    {
        this.commit=commit;
        Text="Revisar captura · Hub do Plan-B";
        StartPosition=FormStartPosition.CenterParent;
        Size=new Size(660,470); MinimumSize=new Size(350,320);
        ShowInTaskbar=false; MaximizeBox=false; MinimizeBox=false;
        text.Text=initial;
        var layout=new TableLayoutPanel {Dock=DockStyle.Fill,ColumnCount=1,RowCount=3,Padding=new Padding(12)};
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,64));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,44));
        var buttons=new FlowLayoutPanel {Dock=DockStyle.Fill, FlowDirection=FlowDirection.RightToLeft};
        buttons.Controls.Add(save);buttons.Controls.Add(cancel);
        layout.Controls.Add(status,0,0);layout.Controls.Add(text,0,1);layout.Controls.Add(buttons,0,2);
        Controls.Add(layout);
        cancel.Click += (_,_) => Close();
        save.Click += async (_,_) => await Save();
        FormClosing += (_,e) => {if(busy)e.Cancel=true;};
    }
    async Task Save()
    {
        if(busy)return;
        string reviewed=text.Text.Trim();
        if(reviewed.Length is 0 or >8000){status.Text="Escreva de 1 a 8.000 caracteres.";return;}
        busy=true;text.ReadOnly=true;save.Enabled=cancel.Enabled=false;
        status.Text="Salvando somente no Hub local…";
        try { Receipt=await commit(reviewed); }
        catch(InvalidOperationException ex) {status.Text=ex.Message;}
        catch {status.Text="Não foi possível confirmar. Revise e tente novamente com o mesmo texto.";}
        finally {busy=false;text.ReadOnly=false;save.Enabled=cancel.Enabled=true;}
        if(Receipt!=null)Close();
    }
}
