param(
    [string]$Out = ""
)

$ErrorActionPreference = 'SilentlyContinue'
$rows = New-Object System.Collections.ArrayList
$seen = @{}

$roots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
)

foreach ($root in $roots) {
    $items = Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue
    foreach ($item in $items) {
        $p = Get-ItemProperty -LiteralPath $item.PSPath -ErrorAction SilentlyContinue
        if ($null -eq $p) { continue }
        $name = [string]$p.DisplayName
        if ($name -notlike '优幕*') { continue }
        $loc = ([string]$p.InstallLocation).Trim().Trim('"').TrimEnd('\')
        if ($loc.Length -gt 0 -and -not $seen.ContainsKey($loc.ToLower())) {
            $seen[$loc.ToLower()] = 1
            [void]$rows.Add($loc + '|' + [string]$p.DisplayVersion)
        }
    }
}

$candidates = @(
    (Join-Path $env:LOCALAPPDATA '优幕'),
    (Join-Path $env:ProgramFiles '优幕'),
    (Join-Path $env:APPDATA '优幕'),
    'D:\APP\优幕'
)

foreach ($c in $candidates) {
    if ([string]::IsNullOrWhiteSpace($c)) { continue }
    if ((Test-Path -LiteralPath $c -PathType Container) -and -not $seen.ContainsKey($c.ToLower())) {
        $seen[$c.ToLower()] = 1
        [void]$rows.Add($c + '|')
    }
}

$text = ($rows -join "`r`n")
if ($Out.Length -gt 0) {
    [IO.File]::WriteAllText($Out, $text, (New-Object System.Text.UTF8Encoding($false)))
}
