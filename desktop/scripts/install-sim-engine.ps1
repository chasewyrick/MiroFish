# Install the optional OASIS / CAMEL simulation engine into the desktop app's
# bundled Python runtime (Windows). This downloads several GB (PyTorch and
# friends) and is only needed if you want to run Twitter/Reddit simulations
# from a packaged build of the desktop app.
#
# Usage (from anywhere):
#   powershell -ExecutionPolicy Bypass -File desktop\scripts\install-sim-engine.ps1
#
# After it finishes, rebuild the desktop app normally (npm run dist in desktop/).
param(
  [string]$Python = ""
)

$ErrorActionPreference = "Stop"

$desktopDir = Split-Path -Parent $PSScriptRoot
$repoRoot = Split-Path -Parent $desktopDir
$sitePackages = Join-Path $desktopDir "resources\backend-runtime\Lib\site-packages"
$requirements = Join-Path $repoRoot "backend\requirements-simulation.txt"

if (-not (Test-Path $sitePackages)) {
  Write-Host "Bundled runtime not found. Preparing it first..."
  & node (Join-Path $PSScriptRoot "prepare-runtime.mjs")
  if ($LASTEXITCODE -ne 0) { throw "prepare-runtime.mjs failed" }
}

$hostPython = $Python
if (-not $hostPython) {
  $venvPython = Join-Path $repoRoot "backend\.venv\Scripts\python.exe"
  if (Test-Path $venvPython) { $hostPython = $venvPython } else { $hostPython = "python" }
}

Write-Host "Installing the OASIS simulation engine into:"
Write-Host "  $sitePackages"
Write-Host "This can take a while (several GB of packages: camel-oasis, camel-ai, torch, ...)."
& $hostPython -m pip install --disable-pip-version-check --no-warn-script-location --ignore-installed --target $sitePackages -r $requirements
if ($LASTEXITCODE -ne 0) { throw "pip install failed with exit code $LASTEXITCODE" }

Write-Host ""
Write-Host "Simulation engine installed. Rebuild the desktop app with 'npm run dist' in desktop/."
