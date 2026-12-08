param(
    [Parameter(Mandatory = $true)][string]$Dir,
    [string]$Version = '1.0.6',
    [int]$DesktopShortcut = 1,
    [int]$MenuShortcut = 1
)

$ErrorActionPreference = 'Stop'
$Dir = (Resolve-Path -LiteralPath $Dir).Path
$exe = Join-Path $Dir '优幕.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw '未找到主程序 优幕.exe' }

$shell = New-Object -ComObject WScript.Shell

if ($DesktopShortcut -eq 1) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $lnk = Join-Path $desktop '优幕.lnk'
    $s = $shell.CreateShortcut($lnk)
    $s.TargetPath = $exe
    $s.WorkingDirectory = $Dir
    $s.IconLocation = "$exe,0"
    $s.Description = '优幕 - 影视播放器'
    $s.Save()
}

if ($MenuShortcut -eq 1) {
    $programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\优幕'
    New-Item -ItemType Directory -Path $programs -Force | Out-Null

    $lnk = Join-Path $programs '优幕.lnk'
    $s = $shell.CreateShortcut($lnk)
    $s.TargetPath = $exe
    $s.WorkingDirectory = $Dir
    $s.IconLocation = "$exe,0"
    $s.Description = '优幕 - 影视播放器'
    $s.Save()

    $uninstallCmd = Join-Path $Dir '卸载优幕.cmd'
    if (Test-Path -LiteralPath $uninstallCmd) {
        $lnk = Join-Path $programs '卸载优幕.lnk'
        $s = $shell.CreateShortcut($lnk)
        $s.TargetPath = $uninstallCmd
        $s.WorkingDirectory = $Dir
        $s.IconLocation = 'imageres.dll,77'
        $s.Description = '卸载优幕'
        $s.WindowStyle = 7
        $s.Save()
    }
}

$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\优幕'
if (Test-Path -LiteralPath $key) { Remove-Item -LiteralPath $key -Recurse -Force }
New-Item -Path $key -Force | Out-Null

$sizeKb = 0
$sum = (Get-ChildItem -LiteralPath $Dir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
if ($sum) { $sizeKb = [int]($sum / 1KB) }

$cmdExe = Join-Path $env:WINDIR 'System32\cmd.exe'
$uninstall = '"' + $cmdExe + '" /c ""' + (Join-Path $Dir '卸载优幕.cmd') + '""'

Set-ItemProperty -Path $key -Name DisplayName -Value '优幕'
Set-ItemProperty -Path $key -Name DisplayVersion -Value $Version
Set-ItemProperty -Path $key -Name Publisher -Value '优幕'
Set-ItemProperty -Path $key -Name InstallLocation -Value $Dir
Set-ItemProperty -Path $key -Name DisplayIcon -Value "$exe,0"
Set-ItemProperty -Path $key -Name UninstallString -Value $uninstall
Set-ItemProperty -Path $key -Name QuietUninstallString -Value $uninstall
Set-ItemProperty -Path $key -Name EstimatedSize -Value $sizeKb -Type DWord
Set-ItemProperty -Path $key -Name NoModify -Value 1 -Type DWord
Set-ItemProperty -Path $key -Name NoRepair -Value 1 -Type DWord
Set-ItemProperty -Path $key -Name InstallDate -Value (Get-Date -Format 'yyyyMMdd')

Write-Output 'APPLY_OK'
