[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$runtime = Join-Path $PSScriptRoot 'storage\runtime'
$stateFile = Join-Path $runtime 'server.json'
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $runtime -PathType Container)) {
    Write-Host 'Nenhum servidor do StudyFlow em execução.'
    return
}

$lock = [IO.File]::Open((Join-Path $runtime 'server.lock'), [IO.FileMode]::OpenOrCreate,
    [IO.FileAccess]::Write, [IO.FileShare]::None)
try {
    if (-not (Test-Path -LiteralPath $stateFile -PathType Leaf)) {
        Write-Host 'Nenhum servidor do StudyFlow em execução.'
        return
    }
    $state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
    $process = Get-Process -Id $state.processId -ErrorAction SilentlyContinue
    if ($process -and $process.Path -ieq $python -and
        $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $state.started) {
        $backend = Join-Path $PSScriptRoot 'backend'
        # O ambiente virtual do Windows pode iniciar um subprocesso com o Python base.
        $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($process.Id)" | Where-Object {
            $_.Name -ieq 'python.exe' -and $_.CommandLine -and $_.CommandLine -like '*-m uvicorn app.main:app*' -and
                $_.CommandLine.IndexOf($backend, [StringComparison]::OrdinalIgnoreCase) -ge 0
        }
        foreach ($child in $children) {
            $worker = Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
            if ($worker -and [Math]::Abs(($worker.StartTime - $child.CreationDate).TotalSeconds) -lt 1) {
                $worker.Kill()
                $null = $worker.WaitForExit(5000)
            }
        }
        if (-not $process.HasExited) {
            $process.Kill()
            $null = $process.WaitForExit(5000)
        }
        Write-Host 'Servidor do StudyFlow encerrado.'
    } else {
        Write-Host 'Nenhum servidor do StudyFlow em execução.'
    }
    Remove-Item -LiteralPath $stateFile
} finally {
    $lock.Dispose()
}
