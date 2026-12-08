# 一键打包 Windows 两种形态：免安装版 zip + 单文件安装向导 exe
# 用法：powershell -ExecutionPolicy Bypass -File tools\package_windows.ps1
#      -SkipBuild  跳过 Gradle 构建，仅用现有产物压缩

param(
    [switch]$SkipBuild,
    [string]$Gradle = "C:\Users\uaoan\.gradle\wrapper\dists\gradle-8.14-all\c2qonpi39x1mddn7hk5gh9iqj\gradle-8.14\bin\gradle.bat",
    [string]$JavaHome = "C:\Microsoft Visual Studio\Shared\Android\openjdk\jdk-21.0.8"
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$version = [regex]::Match((Get-Content -LiteralPath (Join-Path $root 'desktopApp\build.gradle.kts') -Raw),
    'packageVersion\s*=\s*"([^"]+)"').Groups[1].Value
if (-not $version) { throw '无法从 desktopApp/build.gradle.kts 读取 packageVersion' }

$installerVersion = [regex]::Match((Get-Content -LiteralPath (Join-Path $root 'installerApp\src\main\kotlin\com\umovie\installer\Main.kt') -Raw),
    'const val APP_VERSION\s*=\s*"([^"]+)"').Groups[1].Value
if ($installerVersion -ne $version) {
    Write-Warning "版本号不一致：desktopApp=$version，installerApp=$installerVersion（请同步 installerApp/Main.kt 与 desktopApp/packageVersion）"
}

$env:JAVA_HOME = $JavaHome
$env:Path = "$JavaHome\bin;$env:Path"

if (-not $SkipBuild) {
    Write-Host '构建 1/2：desktopApp app image ...'
    & $Gradle -p $root :desktopApp:createDistributable --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'desktopApp 构建失败' }

    Write-Host '构建 2/2：installerApp 瘦 jar ...'
    & $Gradle -p $root :installerApp:jar --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'installerApp 构建失败' }
}

$portableDir = Join-Path $root 'desktopApp\build\compose\binaries\main\app\优幕'
if (-not (Test-Path -LiteralPath $portableDir)) { throw "缺少构建产物目录：$portableDir" }

$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null

$zip = Join-Path $dist "优幕-$version-Windows免安装版.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
[IO.Compression.ZipFile]::CreateFromDirectory($portableDir, $zip,
    [IO.Compression.CompressionLevel]::Optimal, $false)

Write-Host ''
Write-Host '免安装版：'
$item = Get-Item -LiteralPath $zip
Write-Host "  $($item.FullName)"
Write-Host "  $($item.Length) 字节  $((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash)"

Write-Host ''
& (Join-Path $PSScriptRoot 'build_single_setup.ps1') -SkipBuild -Gradle $Gradle -JavaHome $JavaHome
