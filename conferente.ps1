# ==============================================================================
# CONFERENTE DE NOTAS FISCAIS - VERSAO 100% NATIVA WINDOWS (POWERSHELL + .NET)
# Zero Node.js | Zero Instalacao | 100% Offline | Progresso Salvo em Disco
# ==============================================================================
param(
    [switch]$Launcher
)

$ErrorActionPreference = 'Stop'

$script:BaseDir      = $PSScriptRoot
$script:PublicDir    = Join-Path $script:BaseDir 'public'
$script:DataDir      = Join-Path $script:BaseDir 'data'
$script:SessionsDir  = Join-Path $script:DataDir 'sessions'
$script:ConfigFile   = Join-Path $script:DataDir 'config.json'
$script:LastFileJson = Join-Path $script:DataDir 'last_session.json'
$script:LastCsvCache = Join-Path $script:DataDir 'last_csv_cache.csv'
$script:ErrorLogFile = Join-Path $script:DataDir 'last_error.log'
$script:MutexName    = 'Local\ConferenteNF_SingleInstance_v1'

[System.IO.Directory]::CreateDirectory($script:SessionsDir) | Out-Null

# ==================== MODO LAUNCHER (CHAMADO PELO .BAT) ====================
if ($Launcher) {
    $port = if ($env:CONFERENTE_PORT) { [int]$env:CONFERENTE_PORT } else { 3456 }
    $url  = "http://127.0.0.1:$port"

    Write-Host ''
    Write-Host '=============================================================' -ForegroundColor Cyan
    Write-Host '   CONFERENTE DE NOTAS FISCAIS - NATIVO WINDOWS' -ForegroundColor White
    Write-Host '=============================================================' -ForegroundColor Cyan

    # 1. Verifica se ja existe servidor ativo e se a aba do navegador esta realmente aberta
    $serverAlive = $false
    $tabActive   = $false
    try {
        $h = Invoke-RestMethod -Uri ($url + '/api/health') -TimeoutSec 1 -ErrorAction Stop
        if ($h -and $h.ok) {
            $serverAlive = $true
            $tabActive   = ($h.tabActive -eq $true)
        }
    } catch {}

    if ($serverAlive -and $tabActive) {
        Write-Host ''
        Write-Host '   [AVISO] O sistema Conferente JA ESTA FUNCIONANDO!' -ForegroundColor Yellow
        Write-Host '   Trazendo a janela do navegador para frente...' -ForegroundColor Gray
        Write-Host ''
        # Tenta restaurar/focar a janela do navegador que ja esta com o Conferente aberto
        try {
            Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class WinFocusHelper {
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    public static bool FocusByTitle(string needle) {
        foreach (Process p in Process.GetProcesses()) {
            try {
                if (p.MainWindowHandle != IntPtr.Zero && !string.IsNullOrEmpty(p.MainWindowTitle)) {
                    if (p.MainWindowTitle.IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) {
                        if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9);
                        else ShowWindow(p.MainWindowHandle, 3);
                        SetForegroundWindow(p.MainWindowHandle);
                        return true;
                    }
                }
            } catch {}
        }
        return false;
    }
}
'@ -ErrorAction SilentlyContinue
            [WinFocusHelper]::FocusByTitle('Conferente NF') | Out-Null
        } catch {}

        try {
            Add-Type -AssemblyName System.Windows.Forms
            [System.Windows.Forms.MessageBox]::Show(
                "O sistema Conferente de Notas Fiscais já está aberto e em execução!`n`nVolte para a aba do Conferente no seu navegador.",
                "Conferente de Notas Fiscais",
                [System.Windows.Forms.MessageBoxButtons]::OK,
                [System.Windows.Forms.MessageBoxIcon]::Information
            ) | Out-Null
        } catch {
            Start-Sleep -Seconds 4
        }
        exit 0
    }

    # Se o servidor ainda estava vivo mas SEM nenhuma aba aberta (orfao ou encerrando), encerra ele antes de iniciar limpo
    if ($serverAlive -and -not $tabActive) {
        try { Invoke-RestMethod -Uri ($url + '/api/shutdown') -TimeoutSec 1 -ErrorAction SilentlyContinue | Out-Null } catch {}
        Start-Sleep -Milliseconds 600
    }

    # 2. Limpa log de erro anterior e sobe o servidor oculto
    if (Test-Path -LiteralPath $script:ErrorLogFile) {
        Remove-Item -LiteralPath $script:ErrorLogFile -Force -ErrorAction SilentlyContinue
    }

    Write-Host '   Iniciando servidor local offline...' -ForegroundColor Gray
    Start-Process -FilePath 'powershell.exe' -WorkingDirectory $script:BaseDir -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','conferente.ps1' -WindowStyle Hidden

    # 3. Aguarda confirmacao real de que o servidor subiu sem erros
    $ok = $false
    for ($i = 0; $i -lt 25; $i++) {
        Start-Sleep -Milliseconds 400
        try {
            $h = Invoke-RestMethod -Uri ($url + '/api/health') -TimeoutSec 1 -ErrorAction Stop
            if ($h -and $h.ok) { $ok = $true; break }
        } catch {}
        if (Test-Path -LiteralPath $script:ErrorLogFile) { break }
    }

    if ($ok) {
        Write-Host '   [OK] Sistema iniciado com sucesso em ' -NoNewline -ForegroundColor Green
        Write-Host $url -ForegroundColor White
        Write-Host '   Esta janela sera fechada automaticamente em 5 segundos.' -ForegroundColor Gray
        Write-Host ''
        Start-Sleep -Seconds 5
        exit 0
    } else {
        Write-Host ''
        Write-Host '   [ERRO] Nao foi possivel iniciar o Conferente de Notas Fiscais!' -ForegroundColor Red
        if (Test-Path -LiteralPath $script:ErrorLogFile) {
            Write-Host '   Detalhes do erro:' -ForegroundColor Yellow
            Write-Host (Get-Content -LiteralPath $script:ErrorLogFile -Raw) -ForegroundColor Red
        } else {
            Write-Host '   O servidor nao respondeu a tempo. Verifique as permissoes do PowerShell.' -ForegroundColor Yellow
        }
        Write-Host ''
        Read-Host 'Pressione ENTER para fechar esta janela de erro'
        exit 1
    }
}

# ==================== TRAVA DE INSTANCIA UNICA (SERVIDOR) ====================
$script:CreatedNewMutex = $false
$script:AppMutex = New-Object System.Threading.Mutex($true, $script:MutexName, [ref]$script:CreatedNewMutex)
if (-not $script:CreatedNewMutex) {
    # Ja existe um servidor Conferente rodando — encerra imediatamente sem duplicar
    try { $script:AppMutex.Dispose() } catch {}
    exit 0
}

try { if (Test-Path -LiteralPath $script:ErrorLogFile) { Remove-Item -LiteralPath $script:ErrorLogFile -Force -ErrorAction SilentlyContinue } } catch {}

trap {
    try {
        [System.IO.Directory]::CreateDirectory($script:DataDir) | Out-Null
        $errMsg = "[$(Get-Date -Format 'dd/MM/yyyy HH:mm:ss')] $($_.Exception.Message)`r`n$($_.ScriptStackTrace)"
        [System.IO.File]::WriteAllText($script:ErrorLogFile, $errMsg, (New-Object System.Text.UTF8Encoding($false)))
    } catch {}
    break
}

# Motor HTTP + Busca CSV ultrarrapida em C# (.NET nativo do Windows, sem precisar de Admin)
$csharpCode = @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class ConferenteHttpRequest
{
    public string Method;
    public string RawUrl;
    public string Path;
    public Dictionary<string, string> Query = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    public byte[] BodyBytes = new byte[0];
    public string BodyText = "";
    private NetworkStream _stream;
    private TcpClient _client;

    public ConferenteHttpRequest(TcpClient client, NetworkStream stream)
    {
        _client = client;
        _stream = stream;
    }

    public void SendBytes(int statusCode, string contentType, byte[] data, string extraHeaders)
    {
        try
        {
            string statusText = statusCode == 200 ? "OK"
                : statusCode == 400 ? "Bad Request"
                : statusCode == 403 ? "Forbidden"
                : statusCode == 404 ? "Not Found"
                : "Internal Server Error";

            StringBuilder sb = new StringBuilder();
            sb.AppendFormat("HTTP/1.1 {0} {1}\r\n", statusCode, statusText);
            sb.AppendFormat("Content-Type: {0}\r\n", contentType);
            sb.AppendFormat("Content-Length: {0}\r\n", data != null ? data.Length : 0);
            sb.Append("Cache-Control: no-store, no-cache, must-revalidate\r\n");
            sb.Append("Pragma: no-cache\r\n");
            sb.Append("Expires: 0\r\n");
            sb.Append("Connection: close\r\n");
            if (!string.IsNullOrEmpty(extraHeaders))
            {
                sb.Append(extraHeaders);
                if (!extraHeaders.EndsWith("\r\n")) sb.Append("\r\n");
            }
            sb.Append("\r\n");

            byte[] head = Encoding.ASCII.GetBytes(sb.ToString());
            _stream.Write(head, 0, head.Length);
            if (data != null && data.Length > 0)
            {
                _stream.Write(data, 0, data.Length);
            }
            _stream.Flush();
        }
        catch { }
        finally
        {
            try { _stream.Close(); } catch { }
            try { _client.Close(); } catch { }
        }
    }

    public void SendText(int statusCode, string contentType, string text)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(text ?? "");
        SendBytes(statusCode, contentType, bytes, null);
    }
}

public class CsvMatchInfo
{
    public string name;
    public string path;
    public string dir;
    public long size;
    public long mtime;
    public int score;
}

public static class ConferenteNet
{
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetConsoleWindow();

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    private static readonly object _lifeLock = new object();
    private static DateTime _startedUtc = DateTime.UtcNow;
    private static DateTime _lastActivityUtc = DateTime.UtcNow;
    private static DateTime _lastPingUtc = DateTime.MinValue;
    private static DateTime? _tabClosingUtc = null;
    private static bool _hasClientConnected = false;
    private static bool _isPrinting = false;
    public static volatile bool ShutdownRequested = false;

    public static void MarkActivity(bool isClient)
    {
        lock (_lifeLock)
        {
            _lastActivityUtc = DateTime.UtcNow;
            if (isClient)
            {
                _hasClientConnected = true;
                _lastPingUtc = DateTime.UtcNow;
                _tabClosingUtc = null;
            }
        }
    }

    public static bool IsTabActive()
    {
        lock (_lifeLock)
        {
            if (!_hasClientConnected) return false;
            if (_isPrinting) return true;
            if (_tabClosingUtc.HasValue) return false;
            return (DateTime.UtcNow - _lastPingUtc).TotalSeconds <= 6.0;
        }
    }

    public static void MarkTabClosing()
    {
        lock (_lifeLock)
        {
            _tabClosingUtc = DateTime.UtcNow;
        }
    }

    public static void SetPrinting(bool active)
    {
        lock (_lifeLock)
        {
            _isPrinting = active;
            _lastActivityUtc = DateTime.UtcNow;
        }
    }

    public static void StartLifecycleWatchdog(TcpListener listener, int tabCloseGraceMs, int idleTimeoutMs)
    {
        _startedUtc = DateTime.UtcNow;
        _lastActivityUtc = DateTime.UtcNow;
        Thread t = new Thread(() =>
        {
            while (true)
            {
                Thread.Sleep(1000);
                bool shouldExit = false;
                lock (_lifeLock)
                {
                    DateTime now = DateTime.UtcNow;
                    if (_tabClosingUtc.HasValue && (now - _tabClosingUtc.Value).TotalMilliseconds >= tabCloseGraceMs)
                    {
                        shouldExit = true;
                    }
                    else if (_hasClientConnected && !_isPrinting && (now - _lastActivityUtc).TotalMilliseconds >= idleTimeoutMs)
                    {
                        shouldExit = true;
                    }
                    else if (!_hasClientConnected && (now - _startedUtc).TotalSeconds >= 90)
                    {
                        shouldExit = true;
                    }
                }
                if (shouldExit)
                {
                    ShutdownRequested = true;
                    try { listener.Stop(); } catch { }
                    Thread.Sleep(500);
                    try { Environment.Exit(0); } catch { }
                    break;
                }
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    public static void HideConsoleAfterDelay(int delayMs)
    {
        Thread t = new Thread(() =>
        {
            try
            {
                Thread.Sleep(delayMs);
                IntPtr handle = GetConsoleWindow();
                if (handle != IntPtr.Zero)
                {
                    ShowWindow(handle, 0); // SW_HIDE
                }
            }
            catch { }
        });
        t.IsBackground = true;
        t.Start();
    }

    public static ConferenteHttpRequest AcceptRequest(TcpListener listener)
    {
        if (ShutdownRequested) return null;
        TcpClient client;
        try
        {
            client = listener.AcceptTcpClient();
        }
        catch
        {
            return null;
        }
        client.ReceiveTimeout = 10000;
        client.SendTimeout = 10000;
        NetworkStream stream = client.GetStream();
        ConferenteHttpRequest req = new ConferenteHttpRequest(client, stream);

        try
        {
            MemoryStream ms = new MemoryStream();
            byte[] buf = new byte[8192];
            int headerEnd = -1;

            while (headerEnd < 0)
            {
                int read = stream.Read(buf, 0, buf.Length);
                if (read <= 0) break;
                ms.Write(buf, 0, read);
                byte[] arr = ms.ToArray();
                headerEnd = FindHeaderEnd(arr);
                if (arr.Length > 1024 * 1024) break;
            }

            byte[] all = ms.ToArray();
            if (headerEnd < 0 || all.Length == 0)
            {
                try { stream.Close(); client.Close(); } catch { }
                return null;
            }

            string headerStr = Encoding.UTF8.GetString(all, 0, headerEnd);
            string[] lines = headerStr.Split(new string[] { "\r\n" }, StringSplitOptions.None);
            if (lines.Length == 0)
            {
                try { stream.Close(); client.Close(); } catch { }
                return null;
            }

            string[] reqLine = lines[0].Split(' ');
            if (reqLine.Length < 2)
            {
                try { stream.Close(); client.Close(); } catch { }
                return null;
            }

            req.Method = reqLine[0].Trim().ToUpperInvariant();
            req.RawUrl = reqLine[1].Trim();

            int qIdx = req.RawUrl.IndexOf('?');
            if (qIdx >= 0)
            {
                req.Path = Uri.UnescapeDataString(req.RawUrl.Substring(0, qIdx));
                string qs = req.RawUrl.Substring(qIdx + 1);
                foreach (string pair in qs.Split('&'))
                {
                    if (string.IsNullOrEmpty(pair)) continue;
                    int eq = pair.IndexOf('=');
                    if (eq >= 0)
                    {
                        string k = Uri.UnescapeDataString(pair.Substring(0, eq).Replace('+', ' '));
                        string v = Uri.UnescapeDataString(pair.Substring(eq + 1).Replace('+', ' '));
                        req.Query[k] = v;
                    }
                    else
                    {
                        req.Query[Uri.UnescapeDataString(pair.Replace('+', ' '))] = "";
                    }
                }
            }
            else
            {
                req.Path = Uri.UnescapeDataString(req.RawUrl);
            }

            int contentLength = 0;
            for (int i = 1; i < lines.Length; i++)
            {
                int colon = lines[i].IndexOf(':');
                if (colon > 0)
                {
                    string hk = lines[i].Substring(0, colon).Trim();
                    string hv = lines[i].Substring(colon + 1).Trim();
                    req.Headers[hk] = hv;
                    if (hk.Equals("Content-Length", StringComparison.OrdinalIgnoreCase))
                    {
                        int.TryParse(hv, out contentLength);
                    }
                }
            }

            int bodyStart = headerEnd + 4;
            int alreadyHave = all.Length - bodyStart;
            if (contentLength > 0 && contentLength <= 25 * 1024 * 1024)
            {
                byte[] body = new byte[contentLength];
                int copied = Math.Min(alreadyHave, contentLength);
                if (copied > 0) Array.Copy(all, bodyStart, body, 0, copied);
                int offset = copied;
                while (offset < contentLength)
                {
                    int r = stream.Read(body, offset, contentLength - offset);
                    if (r <= 0) break;
                    offset += r;
                }
                req.BodyBytes = body;
                req.BodyText = Encoding.UTF8.GetString(body, 0, offset);
            }
            else if (alreadyHave > 0)
            {
                byte[] body = new byte[alreadyHave];
                Array.Copy(all, bodyStart, body, 0, alreadyHave);
                req.BodyBytes = body;
                req.BodyText = Encoding.UTF8.GetString(body);
            }

            return req;
        }
        catch
        {
            try { stream.Close(); client.Close(); } catch { }
            return null;
        }
    }

    private static int FindHeaderEnd(byte[] arr)
    {
        for (int i = 0; i <= arr.Length - 4; i++)
        {
            if (arr[i] == 13 && arr[i + 1] == 10 && arr[i + 2] == 13 && arr[i + 3] == 10)
                return i;
        }
        return -1;
    }

    private static string NormalizeStr(string s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        string formD = s.Normalize(NormalizationForm.FormD);
        StringBuilder sb = new StringBuilder();
        foreach (char ch in formD)
        {
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(ch) != System.Globalization.UnicodeCategory.NonSpacingMark)
                sb.Append(char.ToLowerInvariant(ch));
        }
        return sb.ToString().Trim();
    }

    public static string ReadCsvTextAutoEncoding(string filePath)
    {
        byte[] bytes = File.ReadAllBytes(filePath);
        if (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF)
        {
            return Encoding.UTF8.GetString(bytes, 3, bytes.Length - 3);
        }
        try
        {
            UTF8Encoding strictUtf8 = new UTF8Encoding(false, true);
            return strictUtf8.GetString(bytes);
        }
        catch
        {
            return Encoding.GetEncoding(1252).GetString(bytes);
        }
    }

    public static List<CsvMatchInfo> SearchCsvFiles(string query, string[] roots, int maxDepth, int maxResults, int timeBudgetMs)
    {
        HashSet<string> ignored = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "node_modules", ".git", ".vscode", ".idea", "appdata", "windows",
            "program files", "program files (x86)", "programdata", "$recycle.bin",
            "system volume information", "temp", "tmp", "cache", ".cache", ".npm", ".gemini", "data"
        };

        List<CsvMatchInfo> results = new List<CsvMatchInfo>();
        HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        DateTime deadline = DateTime.UtcNow.AddMilliseconds(timeBudgetMs);

        string rawQ = (query ?? "").Trim();
        string qNorm = NormalizeStr(rawQ);
        string qNoExt = qNorm.EndsWith(".csv") ? qNorm.Substring(0, qNorm.Length - 4) : qNorm;

        // Caminho direto digitado pelo usuario
        if (!string.IsNullOrEmpty(rawQ) && (rawQ.Contains("\\") || rawQ.Contains("/")))
        {
            string[] directCandidates = rawQ.EndsWith(".csv", StringComparison.OrdinalIgnoreCase)
                ? new string[] { rawQ }
                : new string[] { rawQ, rawQ + ".csv" };

            foreach (string c in directCandidates)
            {
                try
                {
                    string full = Path.GetFullPath(c);
                    if (File.Exists(full) && seen.Add(full))
                    {
                        FileInfo fi = new FileInfo(full);
                        results.Add(new CsvMatchInfo
                        {
                            name = fi.Name,
                            path = fi.FullName,
                            dir = fi.DirectoryName,
                            size = fi.Length,
                            mtime = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                            score = 1000
                        });
                    }
                }
                catch { }
            }
        }

        Action<string, int> scan = null;
        scan = (dirPath, depth) =>
        {
            if (depth > maxDepth) return;
            if (DateTime.UtcNow > deadline) return;
            if (results.Count >= maxResults * 3) return;

            string[] files = null;
            try { files = Directory.GetFiles(dirPath, "*.csv"); } catch { files = null; }

            if (files != null)
            {
                foreach (string f in files)
                {
                    if (!seen.Add(f)) continue;
                    string fname = Path.GetFileName(f);
                    string nameNorm = NormalizeStr(fname);
                    string baseNorm = nameNorm.EndsWith(".csv") ? nameNorm.Substring(0, nameNorm.Length - 4) : nameNorm;

                    int score = 0;
                    if (string.IsNullOrEmpty(qNorm))
                    {
                        score = 10;
                    }
                    else if (nameNorm == qNorm || baseNorm == qNoExt)
                    {
                        score = 500;
                    }
                    else if (baseNorm.StartsWith(qNoExt))
                    {
                        score = 300;
                    }
                    else if (nameNorm.Contains(qNoExt))
                    {
                        score = 150;
                    }
                    else
                    {
                        continue;
                    }

                    score -= depth * 10;
                    try
                    {
                        FileInfo fi = new FileInfo(f);
                        results.Add(new CsvMatchInfo
                        {
                            name = fname,
                            path = fi.FullName,
                            dir = fi.DirectoryName,
                            size = fi.Length,
                            mtime = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                            score = score
                        });
                    }
                    catch { }
                }
            }

            if (depth >= maxDepth) return;

            string[] subdirs = null;
            try { subdirs = Directory.GetDirectories(dirPath); } catch { subdirs = null; }
            if (subdirs != null)
            {
                foreach (string sd in subdirs)
                {
                    if (DateTime.UtcNow > deadline) break;
                    string dname = Path.GetFileName(sd);
                    if (string.IsNullOrEmpty(dname) || dname.StartsWith(".") || ignored.Contains(dname))
                        continue;
                    scan(sd, depth + 1);
                }
            }
        };

        foreach (string r in roots)
        {
            if (DateTime.UtcNow > deadline) break;
            if (!string.IsNullOrEmpty(r) && Directory.Exists(r))
            {
                scan(r, 0);
            }
        }

        results.Sort((a, b) =>
        {
            int cmp = b.score.CompareTo(a.score);
            if (cmp != 0) return cmp;
            return b.mtime.CompareTo(a.mtime);
        });

        if (results.Count > maxResults)
            results = results.GetRange(0, maxResults);

        return results;
    }
}
'@

if (-not ([System.Management.Automation.PSTypeName]'ConferenteNet').Type) {
    Add-Type -TypeDefinition $csharpCode -Language CSharp
}

# ==================== HELPERS POWERSHELL ====================
$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$script:MimeTypes = @{
    '.html' = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.ico'  = 'image/x-icon'
}

function Load-Config {
    $cfg = @{
        extraSearchDirs = @()
        reportHeader = @{
            company  = 'COAMO Agroindustrial Cooperativa'
            title    = 'PROJETOS-RELAÇÃO DE DOCUMENTOS DIGITADOS'
            subtitle = 'Tipo de Análise: Imobilização'
            code     = '(APROR005-S3320)'
        }
    }
    if (Test-Path -LiteralPath $script:ConfigFile) {
        try {
            $raw = [System.IO.File]::ReadAllText($script:ConfigFile, [System.Text.Encoding]::UTF8)
            $parsed = $raw | ConvertFrom-Json
            if ($parsed.extraSearchDirs) {
                $cfg.extraSearchDirs = @($parsed.extraSearchDirs | ForEach-Object { [string]$_ })
            }
            if ($parsed.reportHeader) {
                if ($null -ne $parsed.reportHeader.company)  { $cfg.reportHeader.company  = [string]$parsed.reportHeader.company }
                if ($null -ne $parsed.reportHeader.title)    { $cfg.reportHeader.title    = [string]$parsed.reportHeader.title }
                if ($null -ne $parsed.reportHeader.subtitle) { $cfg.reportHeader.subtitle = [string]$parsed.reportHeader.subtitle }
                if ($null -ne $parsed.reportHeader.code)     { $cfg.reportHeader.code     = [string]$parsed.reportHeader.code }
            }
        } catch {}
    }
    return $cfg
}

function Save-Config($cfg) {
    [System.IO.Directory]::CreateDirectory($script:DataDir) | Out-Null
    $json = $cfg | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText($script:ConfigFile, $json, $script:Utf8NoBom)
}

function Get-SearchRoots([string[]]$extraDirs) {
    $homeDir = [Environment]::GetFolderPath('UserProfile')
    $candidates = New-Object System.Collections.Generic.List[string]
    $candidates.Add($script:BaseDir)
    foreach ($d in $extraDirs) {
        if (-not [string]::IsNullOrWhiteSpace($d)) { $candidates.Add($d.Trim()) }
    }
    $candidates.Add([Environment]::GetFolderPath('Desktop'))
    $candidates.Add((Join-Path $homeDir 'Desktop'))
    $candidates.Add((Join-Path $homeDir 'OneDrive\Desktop'))
    $candidates.Add((Join-Path $homeDir 'OneDrive\Área de Trabalho'))
    $candidates.Add((Join-Path $homeDir 'Downloads'))
    $candidates.Add([Environment]::GetFolderPath('MyDocuments'))
    $candidates.Add((Join-Path $homeDir 'Documents'))
    $candidates.Add((Join-Path $homeDir 'OneDrive\Documents'))
    $candidates.Add((Join-Path $homeDir 'OneDrive\Documentos'))

    $seen = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)
    $valid = New-Object System.Collections.Generic.List[string]
    foreach ($c in $candidates) {
        if ([string]::IsNullOrWhiteSpace($c)) { continue }
        try {
            $full = [System.IO.Path]::GetFullPath($c)
            if ((Test-Path -LiteralPath $full -PathType Container) -and $seen.Add($full)) {
                $valid.Add($full)
            }
        } catch {}
    }
    return [string[]]$valid.ToArray()
}

function Get-SafeSessionPath([string]$fileId) {
    $clean = ([regex]::Replace([string]$fileId, '[^a-zA-Z0-9._-]', '_'))
    if ($clean.Length -gt 120) { $clean = $clean.Substring(0, 120) }
    if ([string]::IsNullOrWhiteSpace($clean)) { $clean = 'default' }
    return Join-Path $script:SessionsDir ($clean + '.json')
}

function Send-Json($req, [int]$status, $obj) {
    $json = $obj | ConvertTo-Json -Depth 8 -Compress
    $req.SendText($status, 'application/json; charset=utf-8', $json)
}

function Serve-Static($req) {
    $clean = if ($req.Path -eq '/' -or [string]::IsNullOrEmpty($req.Path)) { 'index.html' } else { $req.Path.TrimStart('/') }
    $clean = $clean -replace '/', '\'
    $full = [System.IO.Path]::GetFullPath((Join-Path $script:PublicDir $clean))
    $pubFull = [System.IO.Path]::GetFullPath($script:PublicDir)

    if (-not $full.StartsWith($pubFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        $req.SendText(403, 'text/plain; charset=utf-8', 'Acesso negado')
        return
    }
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
        $req.SendText(404, 'text/plain; charset=utf-8', 'Arquivo nao encontrado')
        return
    }

    $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
    $mime = if ($script:MimeTypes.ContainsKey($ext)) { $script:MimeTypes[$ext] } else { 'application/octet-stream' }
    $bytes = [System.IO.File]::ReadAllBytes($full)
    $req.SendBytes(200, $mime, $bytes, $null)
}

# ==================== INICIA SERVIDOR EM 127.0.0.1 ====================
$startPort = if ($env:CONFERENTE_PORT) { [int]$env:CONFERENTE_PORT } else { 3456 }
$port = $startPort
$listener = $null

for ($p = $startPort; $p -lt ($startPort + 25); $p++) {
    try {
        $tryListener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
        $tryListener.Start()
        $listener = $tryListener
        $port = $p
        break
    } catch {
        try { if ($tryListener) { $tryListener.Stop() } } catch {}
    }
}

if ($null -eq $listener) {
    $msg = 'Erro: Nao foi possivel iniciar o servidor local em nenhuma porta livre.'
    Write-Host $msg -ForegroundColor Red
    try { [System.IO.File]::WriteAllText($script:ErrorLogFile, $msg, $script:Utf8NoBom) } catch {}
    exit 1
}

$url = "http://127.0.0.1:$port"
Write-Host ''
Write-Host '=============================================================' -ForegroundColor Cyan
Write-Host '   CONFERENTE DE NOTAS FISCAIS - NATIVO WINDOWS (POWERSHELL)' -ForegroundColor White
Write-Host '=============================================================' -ForegroundColor Cyan
Write-Host "   Rodando em: $url" -ForegroundColor Green
Write-Host '   100% Offline | Zero Node.js | Progresso salvo em disco' -ForegroundColor Gray
Write-Host '   Esta janela sera ocultada em 5 segundos (o sistema continuara ativo).' -ForegroundColor Yellow
Write-Host '   Para encerrar o servidor, use o botao "Encerrar" dentro do navegador.' -ForegroundColor Gray
Write-Host '=============================================================' -ForegroundColor Cyan
Write-Host ''

if (-not $env:CONFERENTE_NO_BROWSER) {
    try { Start-Process $url } catch {}
}

if (-not $env:CONFERENTE_NO_HIDE) {
    [ConferenteNet]::HideConsoleAfterDelay(5000)
}

# Encerra o PowerShell automaticamente se a aba/navegador for fechado (4s de tolerancia p/ F5, 10s sem ping)
if (-not $env:CONFERENTE_NO_WATCHDOG) {
    [ConferenteNet]::StartLifecycleWatchdog($listener, 4000, 10000)
}

# ==================== LOOP DE REQUISICOES ====================
try {
    $running = $true
    while ($running -and -not [ConferenteNet]::ShutdownRequested) {
        $req = [ConferenteNet]::AcceptRequest($listener)
        if ([ConferenteNet]::ShutdownRequested) { break }
        if ($null -eq $req) { continue }

        try {
            if ($req.Path -ne '/api/tab-closing' -and $req.Path -ne '/api/shutdown') {
                $isClientReq = ($req.Path -eq '/' -or $req.Path -eq '/index.html' -or $req.Path -eq '/api/ping' -or $req.Path -eq '/api/session' -or $req.Path -eq '/api/last-session')
                [ConferenteNet]::MarkActivity($isClientReq)
            }

            switch ($req.Path) {
                '/api/ping' {
                    [ConferenteNet]::MarkActivity($true)
                    Send-Json $req 200 @{ ok = $true }
                }

                '/api/tab-closing' {
                    [ConferenteNet]::MarkTabClosing()
                    Send-Json $req 200 @{ ok = $true }
                }

                '/api/printing' {
                    $act = if ($req.Query.ContainsKey('active')) { $req.Query['active'] } else { '0' }
                    [ConferenteNet]::SetPrinting($act -eq '1')
                    Send-Json $req 200 @{ ok = $true }
                }

                '/api/health' {
                    Send-Json $req 200 @{
                        ok        = $true
                        engine    = 'powershell-native'
                        tabActive = [ConferenteNet]::IsTabActive()
                        workspace = $script:BaseDir
                    }
                }

                '/api/search-csv' {
                    $qName = if ($req.Query.ContainsKey('name')) { $req.Query['name'].Trim() } else { '' }
                    if ([string]::IsNullOrWhiteSpace($qName)) {
                        Send-Json $req 200 @{
                            query         = ''
                            searchedRoots = @()
                            elapsedMs     = 0
                            files         = @()
                        }
                        continue
                    }
                    $qDir  = if ($req.Query.ContainsKey('dir'))  { $req.Query['dir'] }  else { '' }
                    $cfg   = Load-Config
                    $extra = @()
                    if (-not [string]::IsNullOrWhiteSpace($qDir)) { $extra += $qDir }
                    if ($cfg.extraSearchDirs) { $extra += $cfg.extraSearchDirs }
                    $roots = Get-SearchRoots $extra

                    $sw = [System.Diagnostics.Stopwatch]::StartNew()
                    $matches = [ConferenteNet]::SearchCsvFiles($qName, $roots, 4, 40, 2500)
                    $sw.Stop()

                    $filesArr = @()
                    foreach ($m in $matches) {
                        $filesArr += @{
                            name  = $m.name
                            path  = $m.path
                            dir   = $m.dir
                            size  = $m.size
                            mtime = $m.mtime
                            score = $m.score
                        }
                    }

                    Send-Json $req 200 @{
                        query         = $qName
                        searchedRoots = @($roots)
                        elapsedMs     = [int]$sw.ElapsedMilliseconds
                        files         = @($filesArr)
                    }
                }

                '/api/read-csv' {
                    $fPath = if ($req.Query.ContainsKey('path')) { $req.Query['path'] } else { '' }
                    if ([string]::IsNullOrWhiteSpace($fPath)) {
                        Send-Json $req 400 @{ error = 'Caminho do arquivo nao informado.' }
                        continue
                    }
                    $resolved = [System.IO.Path]::GetFullPath($fPath)
                    if (-not $resolved.ToLowerInvariant().EndsWith('.csv')) {
                        Send-Json $req 400 @{ error = 'Apenas arquivos .csv sao permitidos.' }
                        continue
                    }
                    if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
                        Send-Json $req 404 @{ error = 'Arquivo nao encontrado no disco.' }
                        continue
                    }
                    $fi = New-Object System.IO.FileInfo($resolved)
                    $content = [ConferenteNet]::ReadCsvTextAutoEncoding($resolved)
                    Send-Json $req 200 @{
                        name    = $fi.Name
                        path    = $fi.FullName
                        size    = $fi.Length
                        mtime   = [DateTimeOffset]::new($fi.LastWriteTimeUtc).ToUnixTimeMilliseconds()
                        content = $content
                    }
                }

                '/api/session' {
                    if ($req.Method -eq 'GET') {
                        $fileId = if ($req.Query.ContainsKey('fileId')) { $req.Query['fileId'] } else { '' }
                        if ([string]::IsNullOrWhiteSpace($fileId)) {
                            Send-Json $req 400 @{ error = 'fileId obrigatorio' }
                            continue
                        }
                        $sPath = Get-SafeSessionPath $fileId
                        if (-not (Test-Path -LiteralPath $sPath -PathType Leaf)) {
                            Send-Json $req 200 @{ found = $false; confirmedIds = @() }
                            continue
                        }
                        $raw = [System.IO.File]::ReadAllText($sPath, [System.Text.Encoding]::UTF8)
                        $saved = $raw | ConvertFrom-Json
                        $idList = New-Object System.Collections.ArrayList
                        if ($null -ne $saved.confirmedIds) {
                            foreach ($item in @($saved.confirmedIds)) {
                                if ($null -ne $item -and [string]$item -ne '') { [void]$idList.Add([string]$item) }
                            }
                        }
                        $ts = if ($saved.confirmedTimestamps) { $saved.confirmedTimestamps } else { @{} }
                        Send-Json $req 200 @{
                            found               = $true
                            fileId              = [string]$saved.fileId
                            fileName            = [string]$saved.fileName
                            updatedAt           = [string]$saved.updatedAt
                            confirmedIds        = [string[]]$idList.ToArray([string])
                            confirmedTimestamps = $ts
                        }
                    } elseif ($req.Method -eq 'POST') {
                        $body = $req.BodyText | ConvertFrom-Json
                        if (-not $body -or [string]::IsNullOrWhiteSpace([string]$body.fileId)) {
                            Send-Json $req 400 @{ error = 'fileId obrigatorio' }
                            continue
                        }
                        $sPath = Get-SafeSessionPath ([string]$body.fileId)
                        $idList = New-Object System.Collections.ArrayList
                        if ($null -ne $body.confirmedIds) {
                            foreach ($item in @($body.confirmedIds)) {
                                if ($null -ne $item -and [string]$item -ne '') { [void]$idList.Add([string]$item) }
                            }
                        }
                        $idsArr = [string[]]$idList.ToArray([string])
                        $ts  = if ($body.confirmedTimestamps) { $body.confirmedTimestamps } else { @{} }
                        $payload = @{
                            fileId              = [string]$body.fileId
                            fileName            = [string]$body.fileName
                            filePath            = [string]$body.filePath
                            totalRows           = if ($null -ne $body.totalRows) { [int]$body.totalRows } else { 0 }
                            updatedAt           = (Get-Date).ToString('o')
                            confirmedIds        = $idsArr
                            confirmedTimestamps = $ts
                        }
                        [System.IO.File]::WriteAllText($sPath, ($payload | ConvertTo-Json -Depth 6), $script:Utf8NoBom)

                        # Atualiza metadados da ultima sessao ativa para retomada automatica ao reabrir o navegador
                        $lastInfo = @{
                            fileId         = [string]$body.fileId
                            fileName       = [string]$body.fileName
                            filePath       = [string]$body.filePath
                            totalRows      = if ($null -ne $body.totalRows) { [int]$body.totalRows } else { 0 }
                            confirmedCount = $idsArr.Length
                            updatedAt      = (Get-Date).ToString('dd/MM/yyyy HH:mm:ss')
                        }
                        [System.IO.File]::WriteAllText($script:LastFileJson, ($lastInfo | ConvertTo-Json -Depth 4), $script:Utf8NoBom)

                        Send-Json $req 200 @{ ok = $true }
                    } else {
                        Send-Json $req 405 @{ error = 'Metodo nao suportado' }
                    }
                }

                '/api/last-session' {
                    if ($req.Method -eq 'GET') {
                        if (-not (Test-Path -LiteralPath $script:LastFileJson -PathType Leaf)) {
                            Send-Json $req 200 @{ found = $false }
                            continue
                        }
                        $raw = [System.IO.File]::ReadAllText($script:LastFileJson, [System.Text.Encoding]::UTF8)
                        $info = $raw | ConvertFrom-Json
                        $hasDiskFile = (-not [string]::IsNullOrWhiteSpace([string]$info.filePath)) -and (Test-Path -LiteralPath ([string]$info.filePath) -PathType Leaf)
                        $hasCacheFile = Test-Path -LiteralPath $script:LastCsvCache -PathType Leaf

                        if (-not $hasDiskFile -and -not $hasCacheFile) {
                            Send-Json $req 200 @{ found = $false }
                            continue
                        }

                        Send-Json $req 200 @{
                            found          = $true
                            fileId         = [string]$info.fileId
                            fileName       = [string]$info.fileName
                            filePath       = [string]$info.filePath
                            totalRows      = [int]$info.totalRows
                            confirmedCount = [int]$info.confirmedCount
                            updatedAt      = [string]$info.updatedAt
                            canResume      = $true
                        }
                    } elseif ($req.Method -eq 'POST') {
                        # Salva copia do CSV em cache local para permitir retomar mesmo arquivos abertos via Busca Manual
                        $body = $req.BodyText | ConvertFrom-Json
                        if ($body -and $null -ne $body.content) {
                            [System.IO.File]::WriteAllText($script:LastCsvCache, [string]$body.content, $script:Utf8NoBom)
                        }
                        if ($body -and $body.fileId) {
                            $lastInfo = @{
                                fileId         = [string]$body.fileId
                                fileName       = [string]$body.fileName
                                filePath       = [string]$body.filePath
                                totalRows      = if ($null -ne $body.totalRows) { [int]$body.totalRows } else { 0 }
                                confirmedCount = if ($null -ne $body.confirmedCount) { [int]$body.confirmedCount } else { 0 }
                                updatedAt      = (Get-Date).ToString('dd/MM/yyyy HH:mm:ss')
                            }
                            [System.IO.File]::WriteAllText($script:LastFileJson, ($lastInfo | ConvertTo-Json -Depth 4), $script:Utf8NoBom)
                        }
                        Send-Json $req 200 @{ ok = $true }
                    }
                }

                '/api/last-session/read' {
                    if (-not (Test-Path -LiteralPath $script:LastFileJson -PathType Leaf)) {
                        Send-Json $req 404 @{ error = 'Nenhuma sessao anterior encontrada.' }
                        continue
                    }
                    $info = ([System.IO.File]::ReadAllText($script:LastFileJson, [System.Text.Encoding]::UTF8)) | ConvertFrom-Json
                    $fPath = [string]$info.filePath
                    $content = $null
                    if (-not [string]::IsNullOrWhiteSpace($fPath) -and (Test-Path -LiteralPath $fPath -PathType Leaf)) {
                        $content = [ConferenteNet]::ReadCsvTextAutoEncoding($fPath)
                    } elseif (Test-Path -LiteralPath $script:LastCsvCache -PathType Leaf) {
                        $content = [ConferenteNet]::ReadCsvTextAutoEncoding($script:LastCsvCache)
                    }
                    if ($null -eq $content) {
                        Send-Json $req 404 @{ error = 'Arquivo da sessao anterior nao encontrado.' }
                        continue
                    }
                    Send-Json $req 200 @{
                        name    = [string]$info.fileName
                        path    = $fPath
                        content = $content
                    }
                }

                '/api/config' {
                    if ($req.Method -eq 'GET') {
                        Send-Json $req 200 (Load-Config)
                    } elseif ($req.Method -eq 'POST') {
                        $current = Load-Config
                        $body = $req.BodyText | ConvertFrom-Json
                        if ($null -ne $body.extraSearchDirs) {
                            $current.extraSearchDirs = @($body.extraSearchDirs | ForEach-Object { [string]$_ })
                        }
                        if ($body.reportHeader) {
                            if ($null -ne $body.reportHeader.company)  { $current.reportHeader.company  = [string]$body.reportHeader.company }
                            if ($null -ne $body.reportHeader.title)    { $current.reportHeader.title    = [string]$body.reportHeader.title }
                            if ($null -ne $body.reportHeader.subtitle) { $current.reportHeader.subtitle = [string]$body.reportHeader.subtitle }
                            if ($null -ne $body.reportHeader.code)     { $current.reportHeader.code     = [string]$body.reportHeader.code }
                        }
                        Save-Config $current
                        Send-Json $req 200 $current
                    }
                }

                '/api/shutdown' {
                    Send-Json $req 200 @{ ok = $true }
                    $running = $false
                }

                default {
                    Serve-Static $req
                }
            }
        } catch {
            try {
                Send-Json $req 500 @{ error = $_.Exception.Message }
            } catch {}
        }
    }
} finally {
    try { $listener.Stop() } catch {}
    try { if ($script:AppMutex) { $script:AppMutex.ReleaseMutex(); $script:AppMutex.Dispose() } } catch {}
    Write-Host 'Conferente de Notas Fiscais encerrado.' -ForegroundColor Gray
}
