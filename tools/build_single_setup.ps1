# 把「安装向导」打成单文件 EXE：stub + xz 载荷 追加拼接
# 载荷 = 优幕应用镜像（含 runtime）+ java/javaw 启动器 + 安装向导瘦 jar
# 向导复用镜像里的 runtime，因此不再重复打包一整套 JRE。
#
# 用法：powershell -ExecutionPolicy Bypass -File tools\build_single_setup.ps1
#      -SkipBuild  复用已构建好的镜像与 installer.jar

param(
    [switch]$SkipBuild,
    [string]$Gradle = "C:\Users\uaoan\.gradle\wrapper\dists\gradle-8.14-all\c2qonpi39x1mddn7hk5gh9iqj\gradle-8.14\bin\gradle.bat",
    [string]$JavaHome = "C:\Microsoft Visual Studio\Shared\Android\openjdk\jdk-21.0.8"
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$version = [regex]::Match((Get-Content -LiteralPath (Join-Path $root 'desktopApp\build.gradle.kts') -Raw),
    'packageVersion\s*=\s*"([^"]+)"').Groups[1].Value
if (-not $version) { throw '无法读取 packageVersion' }

if (-not $SkipBuild) {
    $env:JAVA_HOME = $JavaHome
    $env:Path = "$JavaHome\bin;$env:Path"
    Write-Host '构建 1/2：应用镜像 ...'
    & $Gradle -p $root :desktopApp:createDistributable --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'desktopApp 构建失败' }

    Write-Host '构建 2/2：安装向导瘦 jar ...'
    & $Gradle -p $root :installerApp:jar --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'installerApp 构建失败' }
}

$image = Join-Path $root 'desktopApp\build\compose\binaries\main\app\优幕'
$wizard = Join-Path $root 'installerApp\build\libs\installer.jar'
$jdkBin = Join-Path $JavaHome 'bin'
$jdkJava = Join-Path $jdkBin 'java.exe'
$jdkJavaw = Join-Path $jdkBin 'javaw.exe'
foreach ($p in @($image, $wizard, $jdkJava, $jdkJavaw)) {
    if (-not (Test-Path -LiteralPath $p)) { throw "缺少文件：$p" }
}

$work = Join-Path $root 'installerApp\build\sfx'
New-Item -ItemType Directory -Force -Path $work | Out-Null

$payload = Join-Path $work 'payload.tar.xz'
if (Test-Path -LiteralPath $payload) { Remove-Item -LiteralPath $payload -Force }

Write-Host 'xz 压缩载荷（约 1-2 分钟）...'
& tar -cJf $payload -C (Split-Path -Parent $image) '优幕' -C $jdkBin 'java.exe' 'javaw.exe' -C (Split-Path -Parent $wizard) 'installer.jar'
if ($LASTEXITCODE -ne 0) { throw 'tar 压缩载荷失败' }
$payloadLength = (Get-Item -LiteralPath $payload).Length
Write-Host "  载荷 $([math]::Round($payloadLength / 1MB, 1)) MB"

$stub = Join-Path $work 'stub.exe'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$icon = Join-Path $root 'desktopApp\src\main\resources\youmu.ico'
$manifest = Join-Path $PSScriptRoot 'sfx\Stub.manifest'
$source = Join-Path $PSScriptRoot 'sfx\Stub.cs'

Write-Host '编译单文件引导程序 ...'
& $csc /nologo /target:winexe /platform:anycpu /codepage:65001 /optimize+ "/out:$stub" "/win32icon:$icon" "/win32manifest:$manifest" /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll $source
if ($LASTEXITCODE -ne 0) { throw '引导程序编译失败' }

$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$out = Join-Path $dist "优幕-$version-Windows安装向导.exe"
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }

Copy-Item -LiteralPath $stub -Destination $out
$stubLength = (Get-Item -LiteralPath $out).Length

$target = [IO.File]::Open($out, 'Append', 'Write')
try {
    $sourceStream = [IO.File]::OpenRead($payload)
    try { $sourceStream.CopyTo($target) } finally { $sourceStream.Dispose() }
    $trailer = [Text.Encoding]::ASCII.GetBytes('YMYSFX01') + [BitConverter]::GetBytes([Int64]$stubLength) + [BitConverter]::GetBytes([Int64]$payloadLength)
    $target.Write($trailer, 0, $trailer.Length)
} finally { $target.Dispose() }

# 回读尾部做完整性校验
$reader = [IO.File]::Open($out, 'Open', 'Read')
try {
    $reader.Seek(-24, 'End') | Out-Null
    $tail = New-Object byte[] 24
    $reader.Read($tail, 0, 24) | Out-Null
    $magic = [Text.Encoding]::ASCII.GetString($tail, 0, 8)
    $off = [BitConverter]::ToInt64($tail, 8)
    $len = [BitConverter]::ToInt64($tail, 16)
    if ($magic -ne 'YMYSFX01' -or $off -ne $stubLength -or $len -ne $payloadLength) {
        throw '单文件尾部校验失败'
    }
} finally { $reader.Dispose() }

$item = Get-Item -LiteralPath $out
$sha = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash
Write-Host ''
Write-Host "单文件安装向导：$($item.FullName)"
Write-Host "  大小  : $([math]::Round($item.Length / 1MB, 1)) MB ($($item.Length) 字节)"
Write-Host "  SHA256: $sha"
