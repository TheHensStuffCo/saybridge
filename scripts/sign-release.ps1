# Programs on this PC may be able to use the certificate while SimplySign is connected.
# Name the one to close first with -MustBeClosed.
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [string]$MustBeClosed
)

$ErrorActionPreference = 'Stop'
$Thumbprint = 'C41748A01A674AD3DF72CE25CCB7E6B34FCED1C9'
$RepoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location -LiteralPath $RepoRoot

function Stop-WithMessage {
    param([string]$Message)
    Write-Output $Message
    exit 1
}

trap {
    Write-Output $_.Exception.Message
    exit 1
}

if ($MustBeClosed -and (Get-Process -Name "$MustBeClosed*" -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "Close $MustBeClosed before running this script."
}

$gitStatus = & git status --porcelain
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Could not check the git working tree.'
}
if ($gitStatus) {
    Stop-WithMessage 'The git working tree is not clean.'
}

$nodeModules = Join-Path $RepoRoot 'node_modules'
if (-not (Test-Path -LiteralPath $nodeModules -PathType Container)) {
    Stop-WithMessage 'node_modules is missing.'
}

$kitsBin = 'C:\Program Files (x86)\Windows Kits\10\bin'
$signtool = Get-ChildItem -LiteralPath $kitsBin -Recurse -File -Filter 'signtool.exe' -ErrorAction SilentlyContinue |
    Where-Object { $_.Directory.Name -eq 'x64' } |
    Sort-Object -Property LastWriteTime -Descending |
    Select-Object -First 1
if (-not $signtool) {
    Stop-WithMessage 'No x64 signtool.exe was found under C:\Program Files (x86)\Windows Kits\10\bin.'
}

$cert = Get-ChildItem -Path 'Cert:\CurrentUser\My' -ErrorAction SilentlyContinue |
    Where-Object { $_.Thumbprint -eq $Thumbprint } |
    Select-Object -First 1
if (-not $cert -or -not $cert.HasPrivateKey -or $cert.NotAfter -lt (Get-Date)) {
    Stop-WithMessage 'Connect SimplySign Desktop and check that the certificate is present, has its private key, and has not expired.'
}

if ($CheckOnly) {
    Write-Output 'Ready to sign'
    exit 0
}

& npm.cmd test
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Tests failed.'
}

$package = Get-Content -LiteralPath (Join-Path $RepoRoot 'package.json') -Raw | ConvertFrom-Json
$version = $package.version
$commit = & git rev-parse HEAD
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Could not read the commit ID.'
}
Write-Output "Version: $version"
Write-Output "Commit: $commit"
$answer = Read-Host 'Type SIGN to build and sign Saybridge'
if ($answer -cne 'SIGN') {
    Stop-WithMessage 'Signing cancelled.'
}

$expectedSignedOutput = [IO.Path]::Combine($RepoRoot, 'dist-signed')
$signedOutput = [IO.Path]::GetFullPath($expectedSignedOutput)
if ($signedOutput -ne $expectedSignedOutput -or (Split-Path -Parent $signedOutput) -ne $RepoRoot -or (Split-Path -Leaf $signedOutput) -ne 'dist-signed') {
    Stop-WithMessage 'The dist-signed output path is not the expected folder.'
}
if (Test-Path -LiteralPath $signedOutput) {
    $outputItem = Get-Item -LiteralPath $signedOutput -Force
    if (-not $outputItem.PSIsContainer) {
        Stop-WithMessage 'dist-signed exists but is not a folder.'
    }
    Remove-Item -LiteralPath $signedOutput -Recurse -Force
}

& node.exe (Join-Path $RepoRoot 'scripts\get-engine.js')
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'The AI engine could not be prepared.'
}

$env:SIGNTOOL_PATH = $signtool.FullName
$electronBuilder = Join-Path $RepoRoot 'node_modules\.bin\electron-builder.cmd'
if (-not (Test-Path -LiteralPath $electronBuilder -PathType Leaf)) {
    Stop-WithMessage 'The local electron-builder command was not found.'
}
& $electronBuilder --win --publish never --config scripts/electron-builder.signed.js
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'The signed build failed.'
}

$appExe = Join-Path $signedOutput 'win-unpacked\Saybridge.exe'
$installer = Join-Path $signedOutput ("Saybridge-Setup-$version.exe")

function Assert-SignedFile {
    param(
        [string]$FilePath,
        [string]$Label
    )
    if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) {
        Stop-WithMessage "$Label was not found."
    }
    & $signtool.FullName verify /pa /all $FilePath
    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage "$Label did not pass signtool verify."
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $FilePath -ErrorAction Stop
    if ($signature.Status -ne 'Valid' -or -not $signature.SignerCertificate -or $signature.SignerCertificate.Thumbprint -ne $Thumbprint -or -not $signature.TimeStamperCertificate) {
        Stop-WithMessage "$Label does not have a valid signature, the expected thumbprint, and a timestamp."
    }
}

Assert-SignedFile -FilePath $appExe -Label 'The app executable'
Assert-SignedFile -FilePath $installer -Label 'The installer'

$engineSource = Join-Path $RepoRoot 'vendor\engine'
$engineOutput = Join-Path $signedOutput 'win-unpacked\resources\engine'
$microsoftFiles = @('msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll')
foreach ($sourceFile in Get-ChildItem -LiteralPath $engineSource -File) {
    $enginePath = Join-Path $engineOutput $sourceFile.Name
    if ($microsoftFiles -contains $sourceFile.Name) {
        $signature = Get-AuthenticodeSignature -LiteralPath $enginePath -ErrorAction Stop
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
            Stop-WithMessage "$($sourceFile.Name) does not have a valid Microsoft signature."
        }
    } elseif ($sourceFile.Extension -in '.exe', '.dll') {
        Assert-SignedFile -FilePath $enginePath -Label "The engine file $($sourceFile.Name)"
    } elseif (-not (Test-Path -LiteralPath $enginePath -PathType Leaf)) {
        Stop-WithMessage "$($sourceFile.Name) is missing from the build."
    }
}

$installerItem = Get-Item -LiteralPath $installer
$hash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
$checksumPath = Join-Path $signedOutput 'SHA256SUMS.txt'
$checksumText = "$hash  $($installerItem.Name)`n"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText($checksumPath, $checksumText, $utf8NoBom)

Write-Output "Installer: $($installerItem.FullName)"
Write-Output "Size: $($installerItem.Length)"
Write-Output "SHA-256: $hash"
Write-Output 'Now disconnect SimplySign Desktop.'
exit 0
