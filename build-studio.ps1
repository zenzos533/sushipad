<#
.SYNOPSIS
    Build the Android companion from a fresh SushiPad source checkout.

.NOTES
    - Strictly build-only: NEVER runs adb install or modifies any device.
    - All build artifacts stay inside the ignored .build directory.
    - Produces an UNSIGNED, 4-byte aligned APK (matching build_apk.sh).
      Signing is performed separately by the owner with apksigner so keystore
      passwords are never stored or scripted.
#>
[CmdletBinding()]
param(
    [string]$CandidateRoot = '',
    [string]$SdkRoot       = '',
    [string]$BuildToolsVer = '35.0.0',
    [string]$PlatformVer   = 'android-34',
    [string]$JavaHome      = 'C:\Program Files\Android\Android Studio\jbr',
    [string]$OutputApk     = ''
)

$ErrorActionPreference = 'Stop'

$scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $CandidateRoot) { $CandidateRoot = $scriptDir }
if (-not $SdkRoot)       { $SdkRoot       = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not $OutputApk)     { $OutputApk     = Join-Path $scriptDir '.build\SushiPadStudio-unsigned.apk' }

function Assert-PathExists([string]$Path, [string]$Label) {
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Missing required $Label at: $Path"
    }
}

$androidDir = Join-Path $CandidateRoot 'studio'
$manifest   = Join-Path $androidDir 'AndroidManifest.xml'
$resDir     = Join-Path $androidDir 'res'
$assetsDir  = Join-Path $androidDir 'assets'
$srcDir     = Join-Path $androidDir 'src'

$btDir      = Join-Path $SdkRoot "build-tools\$BuildToolsVer"
$aapt2      = Join-Path $btDir 'aapt2.exe'
$d8         = Join-Path $btDir 'd8.bat'
$zipalign   = Join-Path $btDir 'zipalign.exe'
$apksigner  = Join-Path $btDir 'apksigner.bat'
$androidJar = Join-Path $SdkRoot "platforms\$PlatformVer\android.jar"
$javac      = Join-Path $JavaHome 'bin\javac.exe'

Assert-PathExists $androidDir 'Android source directory'
Assert-PathExists $manifest   'AndroidManifest.xml'
Assert-PathExists $resDir     'res directory'
Assert-PathExists $assetsDir  'assets directory'
Assert-PathExists $srcDir     'src directory'
Assert-PathExists $aapt2      "aapt2 ($BuildToolsVer)"
Assert-PathExists $d8         "d8 ($BuildToolsVer)"
Assert-PathExists $zipalign   "zipalign ($BuildToolsVer)"
Assert-PathExists $androidJar "Android platform ($PlatformVer)"
Assert-PathExists $javac      'Android Studio JBR javac'

$env:JAVA_HOME = $JavaHome
$env:PATH      = "$(Join-Path $JavaHome 'bin');$env:PATH"

$workDir = Join-Path $scriptDir ('.build\session-' + [guid]::NewGuid().ToString('N'))
$genDir = Join-Path $workDir 'gen'
$objDir = Join-Path $workDir 'obj'
$dexDir = Join-Path $workDir 'dex'
New-Item -ItemType Directory -Path $genDir, $objDir, $dexDir -Force | Out-Null

$compiledZip = Join-Path $workDir 'compiled.zip'
$unsignedApk = Join-Path $workDir 'unsigned.apk'
$outDir      = Split-Path -Parent $OutputApk
if (-not (Test-Path -LiteralPath $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

Write-Host "[1/6] Compiling resources with aapt2 ($BuildToolsVer)..."
& $aapt2 compile --dir $resDir -o $compiledZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed with exit code $LASTEXITCODE" }

Write-Host "[2/6] Linking resources and manifest against $PlatformVer..."
& $aapt2 link -o $unsignedApk -I $androidJar --manifest $manifest -A $assetsDir --java $genDir $compiledZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed with exit code $LASTEXITCODE" }

Write-Host "[3/6] Compiling Java sources (release 8) with JBR javac..."
$javaFiles = @(
    Get-ChildItem -LiteralPath $genDir -Recurse -Filter '*.java' | ForEach-Object { $_.FullName }
    Get-ChildItem -LiteralPath $srcDir -Recurse -Filter '*.java' | ForEach-Object { $_.FullName }
)
if ($javaFiles.Count -eq 0) { throw "No .java files found to compile." }
& $javac -nowarn -Xlint:-options --release 8 -classpath $androidJar -d $objDir @javaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed with exit code $LASTEXITCODE" }

Write-Host "[4/6] Dexing class files with d8 (min-api 24)..."
$classFiles = @(Get-ChildItem -LiteralPath $objDir -Recurse -Filter '*.class' | ForEach-Object { $_.FullName })
if ($classFiles.Count -eq 0) { throw "No .class files found for d8." }
& $d8 --release --min-api 24 --lib $androidJar --output $dexDir @classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed with exit code $LASTEXITCODE" }

$classesDex = Join-Path $dexDir 'classes.dex'
Assert-PathExists $classesDex 'compiled classes.dex'

Write-Host "[5/6] Packaging classes.dex into unsigned APK..."
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($unsignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
try {
    $existing = $zip.GetEntry('classes.dex')
    if ($existing) { $existing.Delete() }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip, $classesDex, 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal
    ) | Out-Null
} finally {
    $zip.Dispose()
}

Write-Host "[6/6] Running zipalign (-p 4) and verifying alignment..."
& $zipalign -p -f 4 $unsignedApk $OutputApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed with exit code $LASTEXITCODE" }

& $zipalign -c -p 4 $OutputApk
if ($LASTEXITCODE -ne 0) { throw "zipalign verification failed with exit code $LASTEXITCODE" }

$apkItem = Get-Item -LiteralPath $OutputApk
$apkHash = (Get-FileHash -LiteralPath $OutputApk -Algorithm SHA256).Hash.ToLowerInvariant()

Write-Host ""
Write-Host "BUILD SUCCEEDED (unsigned, aligned APK - NOT installed)"
Write-Host "  Output : $($apkItem.FullName)"
Write-Host "  Bytes  : $($apkItem.Length)"
Write-Host "  SHA-256: $apkHash"
Write-Host "  Tools  : SDK $PlatformVer | build-tools $BuildToolsVer | JBR $JavaHome"
Write-Host ""
Write-Host "Manual signing command (when ready to sign with owner keystore):"
Write-Host "  `"$apksigner`" sign --ks <path-to-sushipad.keystore> --out `"$($OutputApk -replace '\.apk$','-signed.apk')`" `"$OutputApk`""

