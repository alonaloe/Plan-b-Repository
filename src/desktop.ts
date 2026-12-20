/* Gera a pasta "Plan-B" para Windows (ZIP), direto no navegador. */

const PROD = "https://plan-b-new.netlify.app";

/** Endereço oficial (produção), mesmo quando a página atual é uma prévia. */
export function productionUrl() {
  const { protocol, host } = location;
  if (/localhost|127\.0\.0\.1/.test(host)) return PROD + "/";
  const clean = host.replace(/^[a-z0-9-]+--/, "");
  return `${protocol}//${clean}/`;
}

/* ---------- ZIP (sem compressão) ---------- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function zip(files: Array<{ name: string; data: Uint8Array }>) {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nomes em UTF-8
    local.setUint16(8, 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, time, true);
    cen.setUint16(14, date, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cenSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: "application/zip" });
}

const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");
const ascii = (s: string) => new TextEncoder().encode(crlf(s));
const utf8bom = (s: string) => new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(crlf(s))]);

/** Ícone .ico (com a imagem PNG dentro, aceito pelo Windows Vista em diante). */
function ico(png: Uint8Array, size: number) {
  const h = new DataView(new ArrayBuffer(22));
  h.setUint16(0, 0, true);
  h.setUint16(2, 1, true);
  h.setUint16(4, 1, true);
  h.setUint8(6, size >= 256 ? 0 : size);
  h.setUint8(7, size >= 256 ? 0 : size);
  h.setUint16(10, 1, true);
  h.setUint16(12, 32, true);
  h.setUint32(14, png.length, true);
  h.setUint32(18, 22, true);
  const out = new Uint8Array(22 + png.length);
  out.set(new Uint8Array(h.buffer));
  out.set(png, 22);
  return out;
}

const BROWSERS = [
  "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe",
  "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe",
  "%LocalAppData%\\Microsoft\\Edge\\Application\\msedge.exe",
  "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe",
  "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe",
  "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe",
];

export async function buildDesktopZip() {
  const url = productionUrl();
  const png = new Uint8Array(await (await fetch("/icon-192.png")).arrayBuffer());

  const cmd = `@echo off
setlocal
title Plan-B
rem Plan-B: abre o sistema em janela propria, como um programa.
rem O perfil (login, cache offline, preferencias) fica nesta pasta: Dados\\Navegador
set "PLANB_URL=${url}"
set "PASTA=%~dp0"
set "PERFIL=%PASTA%Dados\\Navegador"
if not exist "%PERFIL%" mkdir "%PERFIL%"
set "NAV="
${BROWSERS.map((b) => `if not defined NAV if exist "${b}" set "NAV=${b}"`).join("\n")}
if not defined NAV goto semnavegador
start "" "%NAV%" --app="%PLANB_URL%" --user-data-dir="%PERFIL%" --no-first-run --no-default-browser-check --window-size=1360,860
exit /b 0
:semnavegador
echo Nao encontrei o Microsoft Edge nem o Google Chrome neste computador.
echo Abrindo o Plan-B no navegador padrao...
start "" "%PLANB_URL%"
exit /b 0
`;

  const ps1 = `# Plan-B: cria atalhos na Area de Trabalho e no Menu Iniciar.
$ErrorActionPreference = 'Stop'
$sistema = Split-Path -Parent $MyInvocation.MyCommand.Path
$pasta = Split-Path -Parent $sistema
$url = '${url}'
$perfil = Join-Path $pasta 'Dados\\Navegador'
New-Item -ItemType Directory -Force -Path $perfil | Out-Null
$cands = @(
  (Join-Path \${env:ProgramFiles(x86)} 'Microsoft\\Edge\\Application\\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Microsoft\\Edge\\Application\\msedge.exe'),
  (Join-Path $env:LOCALAPPDATA 'Microsoft\\Edge\\Application\\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Google\\Chrome\\Application\\chrome.exe'),
  (Join-Path \${env:ProgramFiles(x86)} 'Google\\Chrome\\Application\\chrome.exe'),
  (Join-Path $env:LOCALAPPDATA 'Google\\Chrome\\Application\\chrome.exe')
)
$nav = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $nav) { Write-Host 'Nao encontrei o Edge nem o Chrome. Instale um deles e rode de novo.'; exit 1 }
$icone = Join-Path $sistema 'plan-b.ico'
$ws = New-Object -ComObject WScript.Shell
$destinos = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))
foreach ($d in $destinos) {
  $lnk = $ws.CreateShortcut((Join-Path $d 'Plan-B.lnk'))
  $lnk.TargetPath = $nav
  $lnk.Arguments = "--app=$url --user-data-dir=\`"$perfil\`" --no-first-run --no-default-browser-check"
  $lnk.IconLocation = "$icone,0"
  $lnk.WorkingDirectory = $pasta
  $lnk.Description = 'Plan-B - sistema pessoal'
  $lnk.Save()
}
Write-Host ''
Write-Host 'Pronto! O Plan-B agora esta na Area de Trabalho e no Menu Iniciar.'
Write-Host 'Dica: abra pelo atalho e clique com o botao direito no icone da barra de tarefas > Fixar.'
`;

  const atalhos = `@echo off
title Plan-B - criar atalhos
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Sistema\\criar-atalhos.ps1"
echo.
pause
`;

  const leia = `PLAN-B · SISTEMA PESSOAL
========================

Esta pasta é o Plan-B no seu computador. Ele abre em janela própria, com ícone,
como um programa — sem barra de endereço e sem abas.

COMO ABRIR
  1. Extraia esta pasta (botão direito no .zip > Extrair tudo) para onde quiser,
     por exemplo Documentos\\Plan-B ou um pendrive.
  2. Dê dois cliques em "Plan-B.cmd".
  3. Na primeira vez, entre na sua conta Netlify dentro da janela do Plan-B
     (o sistema é privado: só você entra). Depois disso ele lembra.

ATALHO NA ÁREA DE TRABALHO E NO MENU INICIAR
  Dê dois cliques em "Criar atalhos.cmd". O atalho usa o ícone do Plan-B e pode
  ser fixado na barra de tarefas.

SE O WINDOWS AVISAR "O Windows protegeu o computador"
  Isso acontece com arquivos baixados da internet. Clique em "Mais informações" >
  "Executar assim mesmo". Ou: botão direito no arquivo > Propriedades > Desbloquear.

ONLINE E OFFLINE
  - Online: o Núcleo usa a IA completa (lê fotos e PDFs, pesquisa na internet,
    cria apps, altera o sistema). Tudo fica salvo na nuvem e aparece no celular.
  - Offline: o Plan-B abre com a última cópia dos seus dados guardada nesta pasta
    (Dados\\Navegador). O Núcleo entra no modo local e entende comandos simples
    (gastei, recebi, lembre de, anote, trabalhei N horas, salve o contato, abra...).
    As alterações ficam na fila e sobem sozinhas quando a internet voltar.
  - A tela sempre mostra se o Núcleo está ONLINE ou OFFLINE.
  - Abra pelo menos uma vez com internet. Em Sistema, clique em "Preparar cópia\n    offline" e aguarde o resultado. Feche, desconecte a internet e abra de novo\n    para testar. Anexos e modelos de IA online precisam de conexão.

ATUALIZAÇÕES
  Não precisa baixar de novo: cada nova versão publicada chega sozinha ao abrir.

CONTEÚDO DA PASTA
  Plan-B.cmd               abre o programa
  Criar atalhos.cmd        cria os atalhos com ícone
  Plan-B na web.url        abre no navegador comum
  Sistema\\                 ícone e script dos atalhos
  Dados\\Navegador\\         seu login, preferências e cópia offline (não apague)

Endereço: ${url}
`;

  const web = `[InternetShortcut]
URL=${url}
`;
  const dados = `Esta pasta guarda o perfil do Plan-B (login, cache offline e preferências).
Não apague, a menos que queira começar do zero neste computador.
`;

  return zip([
    { name: "Plan-B/Plan-B.cmd", data: ascii(cmd) },
    { name: "Plan-B/Criar atalhos.cmd", data: ascii(atalhos) },
    { name: "Plan-B/LEIA-ME.txt", data: utf8bom(leia) },
    { name: "Plan-B/Plan-B na web.url", data: ascii(web) },
    { name: "Plan-B/Sistema/criar-atalhos.ps1", data: ascii(ps1) },
    { name: "Plan-B/Sistema/plan-b.ico", data: ico(png, 192) },
    { name: "Plan-B/Dados/LEIA.txt", data: utf8bom(dados) },
  ]);
}

export async function downloadDesktop() {
  const blob = await buildDesktopZip();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "Plan-B-Windows.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
