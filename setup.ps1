[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source

if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($launcher) {
        & $launcher.Source -3 -m venv (Join-Path $PSScriptRoot '.venv')
    } else {
        & (Get-Command python.exe -ErrorAction Stop).Source -m venv (Join-Path $PSScriptRoot '.venv')
    }
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar o ambiente virtual do StudyFlow.' }
}

& $python -c 'import sys; raise SystemExit(sys.version_info < (3, 11))'
if ($LASTEXITCODE -ne 0) { throw 'O StudyFlow requer Python 3.11 ou superior.' }
& $python -m pip install --disable-pip-version-check -r (Join-Path $PSScriptRoot 'backend\requirements-dev.txt')
if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar as dependências do backend.' }

Push-Location (Join-Path $PSScriptRoot 'frontend')
try {
    if (Test-Path -LiteralPath 'package-lock.json' -PathType Leaf) {
        & $npm ci --no-audit --no-fund
    } else {
        & $npm install --no-audit --no-fund
    }
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar as dependências do frontend.' }
    & $npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o frontend.' }
} finally {
    Pop-Location
}

Write-Host 'Ambiente preparado. Execute .\start.ps1 para abrir o StudyFlow.'
