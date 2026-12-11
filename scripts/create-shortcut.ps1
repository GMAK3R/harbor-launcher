# Creates a Desktop shortcut to the local Harbor build.
# Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts/create-shortcut.ps1
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
$icon = Join-Path $root 'build\icon.ico'

if (-not (Test-Path $electron)) {
  throw 'Electron is not installed. Run "npm install" first.'
}
if (-not (Test-Path $icon)) {
  throw 'build\icon.ico is missing.'
}

$desktop = [Environment]::GetFolderPath('Desktop')
$linkPath = Join-Path $desktop 'Harbor.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($linkPath)
$shortcut.TargetPath = $electron
$shortcut.Arguments = '"' + $root + '"'
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = $icon
$shortcut.Description = 'Harbor launcher'
$shortcut.Save()

Write-Host "Created shortcut: $linkPath"
Write-Host "Target: $electron `"$root`""
