[CmdletBinding()]
param([switch] $NoBrowser)

$ErrorActionPreference = 'Stop'
$url = 'http://127.0.0.1:8765'
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$backend = Join-Path $PSScriptRoot 'backend'
$runtime = Join-Path $PSScriptRoot 'storage\runtime'
$stateFile = Join-Path $runtime 'server.json'
$stderr = Join-Path $runtime 'server.stderr.log'

function Test-StudyFlowHealth {
    try {
        $health = Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 2
        return $health.status -eq 'ok' -and $health.app -eq 'StudyFlow'
    } catch {
        return $false
    }
}

if (-not (Test-Path -LiteralPath $python -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'frontend\dist\index.html') -PathType Leaf)) {
    throw 'Execute .\setup.ps1 para preparar o StudyFlow.'
}

$null = New-Item -ItemType Directory -Path $runtime -Force
$lockFile = Join-Path $runtime 'server.lock'
$lock = [IO.File]::Open($lockFile, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::Write, [IO.FileShare]::None)
try {
    $running = $false
    if (Test-Path -LiteralPath $stateFile -PathType Leaf) {
        $state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
        $existing = Get-Process -Id $state.processId -ErrorAction SilentlyContinue
        $running = $existing -and $existing.Path -ieq $python -and
            $existing.StartTime.ToUniversalTime().Ticks.ToString() -eq $state.started
        if ($running -and -not (Test-StudyFlowHealth)) {
            throw 'O processo do StudyFlow ainda existe. Execute .\stop.ps1 antes de tentar novamente.'
        }
    }
    if (-not $running) {
        $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 8765)
        try {
            $listener.Start()
        } catch {
            throw 'A porta 8765 já está em uso. Encerre o processo pela ferramenta que o iniciou.'
        } finally {
            $listener.Stop()
        }
        $arguments = "-m uvicorn app.main:app --app-dir `"$backend`" --host 127.0.0.1 --port 8765"
        $process = Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $PSScriptRoot `
            -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtime 'server.stdout.log') `
            -RedirectStandardError $stderr
        $state = @{ processId = $process.Id; started = $process.StartTime.ToUniversalTime().Ticks.ToString() }
        $state | ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding UTF8

        $deadline = [DateTime]::UtcNow.AddSeconds(40)
        while ([DateTime]::UtcNow -lt $deadline -and -not $process.HasExited) {
            if (Test-StudyFlowHealth) { $running = $true; break }
            Start-Sleep -Milliseconds 300
        }
        if (-not $running) {
            $lock.Dispose()
            & (Join-Path $PSScriptRoot 'stop.ps1')
            throw "O StudyFlow não respondeu. Consulte $stderr."
        }
    }
} finally {
    $lock.Dispose()
}

Write-Host "StudyFlow disponível em $url"
if (-not $NoBrowser) { Start-Process $url }
