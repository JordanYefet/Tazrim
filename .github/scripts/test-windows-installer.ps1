# Runs the Windows installer from its release zip, with a stand-in for Docker (windows-installer.yml).
#
# As a user has it: a home folder with a Hebrew name and a space, the zip extracted under Downloads,
# the files marked as downloaded from the internet, "Install Tazrim.bat" started, Enter at the end.
# Docker Desktop is a small program made here that answers the few commands the installer uses,
# writes down each call, and serves /api/health on 127.0.0.1 after "compose up", as the real one
# publishes it. The docker-compose.yml download from GitHub is real.
#
# Not covered: Docker Desktop itself, the app, SmartScreen, and opening the browser.
param([Parameter(Mandatory = $true)][string]$Artifact)

$ErrorActionPreference = 'Stop'
$Artifact = (Resolve-Path $Artifact).Path
$version  = [IO.File]::ReadAllText("$Artifact\version.txt").Trim()
$image    = 'ghcr.io/jordanyefet/tazrim'
$root     = Join-Path $env:RUNNER_TEMP 'tazrim-installer'
New-Item -ItemType Directory -Force $root | Out-Null

# ---- The stand-in: docker.exe, and "Docker Desktop.exe" that starts it ----
$standIn = Join-Path $root 'stand-in.exe'
Add-Type -OutputType ConsoleApplication -OutputAssembly $standIn -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

static class StandIn {
    static int Main(string[] args) {
        string state = Environment.GetEnvironmentVariable("STANDIN_STATE");
        string fail = Environment.GetEnvironmentVariable("STANDIN_FAIL") ?? "";
        string self = Process.GetCurrentProcess().MainModule.FileName;
        string running = Path.Combine(state, "running");
        if (Path.GetFileNameWithoutExtension(self) == "Docker Desktop") {
            Thread.Sleep(2000);
            File.WriteAllText(running, "");
            return 0;
        }
        string cmd = string.Join(" ", args);
        if (args.Length == 2 && args[0] == "serve") return Serve(int.Parse(args[1]));
        if (cmd == "info") {
            if (File.Exists(running)) { Console.WriteLine("Server: stand-in"); return 0; }
            Console.Error.WriteLine("error during connect: the docker daemon is not running");
            return 1;
        }
        File.AppendAllText(Path.Combine(state, "calls.txt"), cmd + " | " + Directory.GetCurrentDirectory() + "\n", new UTF8Encoding(false));
        if (cmd == "compose version") return 0;
        if (cmd.StartsWith("pull ") || cmd.StartsWith("tag ")) {
            if (cmd.StartsWith(fail + " ")) { Console.Error.WriteLine("stand-in: no connection"); return 1; }
            return 0;
        }
        if (cmd == "compose up -d") {
            // On both streams, so neither can pass for the installer's own result
            Console.WriteLine("stand-in: compose up");
            Console.Error.WriteLine(" Container tazrim-tazrim-1  Starting");
            if (fail == "up") { Console.Error.WriteLine("stand-in: could not start"); return 1; }
            var info = new ProcessStartInfo(self, "serve 3000");
            info.UseShellExecute = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            File.WriteAllText(Path.Combine(state, "server.pid"), Process.Start(info).Id.ToString());
            return 0;
        }
        Console.Error.WriteLine("stand-in: unknown command: " + cmd);
        return 125;
    }

    static int Serve(int port) {
        Thread.Sleep(3000);
        var listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start();
        while (true) {
            try {
                using (var client = listener.AcceptTcpClient())
                using (var stream = client.GetStream()) {
                    var buffer = new byte[4096];
                    int n = stream.Read(buffer, 0, buffer.Length);
                    bool health = Encoding.ASCII.GetString(buffer, 0, n).StartsWith("GET /api/health ");
                    string body = health ? "{\"ok\":true}" : "no";
                    var reply = Encoding.ASCII.GetBytes("HTTP/1.1 " + (health ? "200 OK" : "404 Not Found") +
                        "\r\nContent-Type: application/json\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n" + body);
                    stream.Write(reply, 0, reply.Length);
                }
            } catch (IOException) { }
        }
    }
}
'@

# ---- A computer to install on: its own home folder, Program Files and Docker state ----
$hebrewName = -join [char[]](0x05D3, 0x05E0, 0x05D4, 0x0020, 0x05DB, 0x05D4, 0x05DF)   # not typed here: 5.1 reads this file as ANSI
$plainPath  = "$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"   # not System32: GitHub's machines have a docker.exe there
$script:pcs = 0

function New-Pc {
    $script:pcs++
    $dir = Join-Path $root "pc$script:pcs"
    $pc = @{
        Home = Join-Path $dir $hebrewName; Local = Join-Path $dir "$hebrewName\AppData\Local"
        ProgramFiles = Join-Path $dir 'Program Files'; State = Join-Path $dir 'state'
        Path = $plainPath; Fail = ''
    }
    $pc.Tazrim    = Join-Path $pc.Home 'tazrim'
    $pc.Installer = Join-Path $pc.Home 'Downloads\Install-Tazrim-Windows (1)'
    foreach ($d in $pc.Local, $pc.ProgramFiles, $pc.State, $pc.Installer) { New-Item -ItemType Directory -Force $d | Out-Null }
    Expand-Archive "$Artifact\Install-Tazrim-Windows.zip" $pc.Installer
    foreach ($f in Get-ChildItem $pc.Installer) { Set-Content $f.FullName -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3" }
    return $pc
}

# Docker Desktop's two install modes: for this user only (its default) or for all users
function Add-Docker($pc, [string]$mode, [switch]$OnPath, [switch]$Running) {
    $app = if ($mode -eq 'user') { Join-Path $pc.Local 'Programs\DockerDesktop' } else { Join-Path $pc.ProgramFiles 'Docker\Docker' }
    New-Item -ItemType Directory -Force "$app\resources\bin" | Out-Null
    Copy-Item $standIn "$app\Docker Desktop.exe"
    Copy-Item $standIn "$app\resources\bin\docker.exe"
    if ($OnPath)  { $pc.Path = "$app\resources\bin;$plainPath" }
    if ($Running) { [IO.File]::WriteAllText("$($pc.State)\running", '') }
}

# Double-click, wait for it to finish, press Enter
function Start-Installer($pc) {
    $out = Join-Path $pc.State 'output.txt'
    [IO.File]::WriteAllText("$($pc.State)\enter.txt", "`r`n`r`n")
    $info = New-Object System.Diagnostics.ProcessStartInfo "$env:SystemRoot\System32\cmd.exe"
    $info.Arguments = "/c `"`"$($pc.Installer)\Install Tazrim.bat`" < `"$($pc.State)\enter.txt`" > `"$out`" 2>&1`""
    $info.WorkingDirectory = $pc.Installer
    $info.UseShellExecute = $false
    $vars = @{
        HOMEDRIVE = $pc.Home.Substring(0, 2); HOMEPATH = $pc.Home.Substring(2); USERPROFILE = $pc.Home
        LOCALAPPDATA = $pc.Local; Path = $pc.Path
        ProgramFiles = $pc.ProgramFiles; ProgramW6432 = $pc.ProgramFiles   # Windows fills the first from the second in every new program
        STANDIN_STATE = $pc.State; STANDIN_FAIL = $pc.Fail; TAZRIM_NO_OPEN = '1'
    }
    foreach ($k in $vars.Keys) { $info.EnvironmentVariables[$k] = $vars[$k] }
    [IO.File]::WriteAllText("$($pc.State)\calls.txt", '')
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $p = [Diagnostics.Process]::Start($info)
    $code = 'still running after 90 seconds'
    if ($p.WaitForExit(90000)) { $code = $p.ExitCode } else { & taskkill.exe /T /F /PID $p.Id | Out-Null; Start-Sleep 1 }
    $server = Join-Path $pc.State 'server.pid'
    if (Test-Path $server) { Stop-Process -Id ([int][IO.File]::ReadAllText($server)) -Force -ErrorAction SilentlyContinue; Remove-Item $server; Start-Sleep 1 }
    return @{
        Code = $code; Seconds = [int]$watch.Elapsed.TotalSeconds
        Output = [IO.File]::ReadAllText($out); Calls = [IO.File]::ReadAllText("$($pc.State)\calls.txt")
    }
}

# ---- Checks ----
$script:failed = 0
$script:rows = @('| Situation | Result |', '| --- | --- |')

function Test-Case([string]$name, $run, [hashtable]$checks) {
    $bad = @($checks.Keys | Where-Object { -not $checks[$_] } | Sort-Object)
    if ($bad.Count -eq 0) {
        Write-Host "PASS  $name ($($run.Seconds)s)"
        $script:rows += "| $name | passed |"
        return
    }
    $script:failed++
    $script:rows += "| $name | **failed**: $($bad -join '; ') |"
    Write-Host "::error::$name - $($bad -join '; ')"
    Write-Host "      exit code: $($run.Code), after $($run.Seconds)s"
    Write-Host "      ---- what the user sees ----"
    Write-Host $run.Output
    Write-Host "      ---- calls to docker ----"
    Write-Host $run.Calls
}

$pc = New-Pc
$bat = [IO.File]::ReadAllText("$($pc.Installer)\Install Tazrim.bat")
$run = Start-Installer $pc
Test-Case 'Docker Desktop is not installed: says so, creates nothing' $run @{
    'exit code 1'               = $run.Code -eq 1
    'says it is not installed'  = $run.Output -match 'Docker Desktop is not installed'
    'no tazrim folder'          = -not (Test-Path $pc.Tazrim)
    'the .bat has CRLF lines'   = $bat -notmatch "[^`r]`n"
}

$pc = New-Pc
Remove-Item "$($pc.Installer)\install-tazrim.ps1"
$run = Start-Installer $pc
Test-Case 'Started from inside the zip, without extracting: says to extract' $run @{
    'exit code 1'     = $run.Code -eq 1
    'says to extract' = $run.Output -match 'Extract All'
    'waits for a key' = $run.Output -match 'Press any key'
}

$pc = New-Pc
Add-Docker $pc user -OnPath
$run = Start-Installer $pc
$envText = if (Test-Path "$($pc.Tazrim)\.env") { [IO.File]::ReadAllText("$($pc.Tazrim)\.env") } else { '' }
$envHead = if ($envText) { [IO.File]::ReadAllBytes("$($pc.Tazrim)\.env")[0] } else { 0 }
$compose = if (Test-Path "$($pc.Tazrim)\docker-compose.yml") { Get-FileHash "$($pc.Tazrim)\docker-compose.yml" } else { $null }
Test-Case 'New install, Docker for this user only, closed: starts it and installs' $run @{
    'exit code 0'                                 = $run.Code -eq 0
    'starts Docker'                               = $run.Output -match 'Starting it\.\.\.' -and (Test-Path "$($pc.State)\running")
    'says Tazrim is running'                      = $run.Output -match 'OK Tazrim is running!'
    'docker-compose.yml is the release''s'        = $compose -and $compose.Hash -eq (Get-FileHash "$Artifact\expected-docker-compose.yml").Hash
    '.env turns on the updater'                   = $envText -match '(?m)^COMPOSE_PROFILES=updater$'
    '.env has this computer''s address'           = $envText -match '(?m)^TAZRIM_LAN_IP=\d+\.\d+\.\d+\.\d+$'
    '.env is LF, without a BOM'                   = $envText -notmatch "`r" -and $envHead -eq [byte][char]'#'
    'downloads its own version, tagged latest'    = $run.Calls.Contains("pull ${image}:$version |") -and $run.Calls.Contains("tag ${image}:$version ${image}:latest |")
    'compose runs in the tazrim folder'           = $run.Calls.Contains("compose up -d | $($pc.Tazrim)`n")
}

# The same computer, again: before a sign-out docker is not on PATH yet, and .env was changed since
if (Test-Path $pc.Tazrim) { [IO.File]::AppendAllText("$($pc.Tazrim)\.env", "TAZRIM_TZ=Europe/London`n") }
$before = @(Get-ChildItem $pc.Tazrim -Force -ErrorAction SilentlyContinue | Get-FileHash | ForEach-Object { $_.Hash }) -join ' '
$pc.Path = $plainPath
$run = Start-Installer $pc
$after = @(Get-ChildItem $pc.Tazrim -Force -ErrorAction SilentlyContinue | Get-FileHash | ForEach-Object { $_.Hash }) -join ' '
Test-Case 'Second run, docker not on PATH: starts it, changes nothing' $run @{
    'exit code 0'              = $run.Code -eq 0
    'says it found an install' = $run.Output -match 'Found an existing install'
    'files unchanged'          = $before -and $before -eq $after
    'starts it, no download'   = $run.Calls.Contains('compose up -d |') -and -not $run.Calls.Contains('pull ')
}

$pc = New-Pc
Add-Docker $pc all
$run = Start-Installer $pc
Test-Case 'New install, Docker for all users, closed and not on PATH: installs' $run @{
    'exit code 0'            = $run.Code -eq 0
    'says Tazrim is running' = $run.Output -match 'OK Tazrim is running!'
}

$pc = New-Pc
Add-Docker $pc user -OnPath -Running
$busy = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Any), 3000
$busy.Start()
$run = Start-Installer $pc
$busy.Stop()
Test-Case 'Port 3000 is taken: says so, creates nothing' $run @{
    'exit code 1'         = $run.Code -eq 1
    'names the port'      = $run.Output -match 'Port 3000 is in use'
    'no tazrim folder'    = -not (Test-Path $pc.Tazrim)
}

$pc = New-Pc
Add-Docker $pc user -OnPath -Running
New-Item -ItemType Directory $pc.Tazrim | Out-Null
[IO.File]::WriteAllText("$($pc.Tazrim)\mine.txt", 'mine')
$run = Start-Installer $pc
Test-Case 'Another folder called tazrim: leaves it alone' $run @{
    'exit code 1'      = $run.Code -eq 1
    'says why'         = $run.Output -match 'is not a Tazrim install'
    'nothing added'    = @(Get-ChildItem $pc.Tazrim -Force).Count -eq 1
}

$pc = New-Pc
Add-Docker $pc user -OnPath -Running
$pc.Fail = 'pull'
$run = Start-Installer $pc
Test-Case 'The app''s download fails: says so' $run @{
    'exit code 1' = $run.Code -eq 1
    'says so'     = $run.Output -match 'Downloading Tazrim failed'
}

$pc = New-Pc
Add-Docker $pc user -OnPath -Running
$pc.Fail = 'up'
$run = Start-Installer $pc
Test-Case 'Docker cannot start the app: says so' $run @{
    'exit code 1'            = $run.Code -eq 1
    'says so'                = $run.Output -match 'Starting failed'
    'shows Docker''s reason' = $run.Output -match 'could not start'
}

if ($env:GITHUB_STEP_SUMMARY) { [IO.File]::AppendAllText($env:GITHUB_STEP_SUMMARY, ($script:rows -join "`n") + "`n") }
if ($script:failed) { Write-Host "$script:failed failed"; exit 1 }
Write-Host 'All passed'
