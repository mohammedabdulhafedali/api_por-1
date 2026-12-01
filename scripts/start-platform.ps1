param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$url = 'http://localhost:5173/'
$logDir = Join-Path $env:LOCALAPPDATA 'ApiGovernance\LauncherLogs'
$mutex = New-Object System.Threading.Mutex($false, 'Local\ApiGovernancePortalLauncher')

function Test-Port([int]$Port) {
    $client = New-Object Net.Sockets.TcpClient
    try { $client.Connect('localhost', $Port); return $true }
    catch { return $false }
    finally { $client.Dispose() }
}

function Test-Ready([string]$Address, [switch]$Frontend) {
    try {
        $response = Invoke-WebRequest $Address -UseBasicParsing -TimeoutSec 3
        if ($Frontend) { return $response.Content.Contains('API Governance Platform</title>') }
        $health = $response.Content | ConvertFrom-Json
        return ($health.status -eq 'Healthy' -and $health.service -eq 'API Governance Platform Backend')
    } catch { return $false }
}

function Wait-Ready([scriptblock]$Probe, [string]$Name, $Process) {
    $limit = (Get-Date).AddSeconds(120)
    do {
        if (& $Probe) { return }
        if ($Process -and $Process.HasExited) { break }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $limit)
    throw "$Name did not become ready. See $logDir"
}

try {
    try { $locked = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { return }
    $null = New-Item -ItemType Directory -Path $logDir -Force
    if (-not (Test-Port 5432)) {
        $pg = Join-Path $env:LOCALAPPDATA 'Programs\PostgreSQL\18\bin\pg_ctl.exe'
        $data = Join-Path $env:LOCALAPPDATA 'ApiGovernance\PostgreSQL18Data'
        & $pg -D $data -l (Join-Path $logDir 'postgres.log') -w -t 120 start
        if ($LASTEXITCODE -ne 0) { throw "PostgreSQL startup failed. See $logDir" }
    }
    $backendProcess = $null
    if (-not (Test-Port 5080)) {
        $dotnet = Join-Path $env:LOCALAPPDATA 'Microsoft\dotnet\dotnet.exe'
        $backendProcess = Start-Process $dotnet -ArgumentList 'run --no-restore --project src\ApiGovernance.Host\ApiGovernance.Host.csproj --launch-profile http' -WorkingDirectory (Join-Path $root 'backend') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logDir\backend.log" -RedirectStandardError "$logDir\backend-error.log"
    }
    Wait-Ready { Test-Ready 'http://localhost:5080/health' } 'API' $backendProcess
    $frontendProcess = $null
    if (-not (Test-Port 5173)) {
        $frontendProcess = Start-Process (Get-Command node.exe).Source -ArgumentList 'node_modules\vite\bin\vite.js --host localhost --port 5173 --strictPort' -WorkingDirectory (Join-Path $root 'frontend') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logDir\frontend.log" -RedirectStandardError "$logDir\frontend-error.log"
    }
    Wait-Ready { (Test-Ready $url -Frontend) -and (Test-Ready ($url + 'api/v1/health')) } 'Web interface' $frontendProcess
    if (-not $NoBrowser) { Start-Process $url }
    Write-Output 'Platform ready.'
} catch {
    if ($NoBrowser) { throw }
    (New-Object -ComObject WScript.Shell).Popup($_.Exception.Message, 0, 'API Governance', 16) | Out-Null
    exit 1
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
