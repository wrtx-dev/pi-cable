# 用 Windows SDK 的 signtool 给 MSIX 签名，并校验包内清单与签名条目。
param(
  [Parameter(Mandatory = $true)]
  [string]$MsixPath
)
$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $MsixPath)) {
  throw "MSIX not found: $MsixPath"
}

$signtool = $env:SIGNTOOL_PATH
if ([string]::IsNullOrWhiteSpace($signtool) -or -not (Test-Path -LiteralPath $signtool)) {
  $signtool = $null
  $roots = @(
    (Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"),
    (Join-Path $env:ProgramFiles "Windows Kits\10\bin")
  ) | Where-Object { Test-Path -LiteralPath $_ }
  foreach ($root in $roots) {
    $found = Get-ChildItem -Path $root -Filter "signtool.exe" -Recurse -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($found) {
      $signtool = $found.FullName
      break
    }
  }
}
if ([string]::IsNullOrWhiteSpace($signtool)) {
  throw "signtool.exe not found (Windows SDK is required; set SIGNTOOL_PATH to override)"
}
if ([string]::IsNullOrWhiteSpace($env:MSIX_CERT_PATH) -or -not (Test-Path -LiteralPath $env:MSIX_CERT_PATH)) {
  throw "MSIX_CERT_PATH is missing or file does not exist"
}

& $signtool sign /fd SHA256 /f $env:MSIX_CERT_PATH /p $env:MSIX_CERT_PASSWORD $MsixPath
if ($LASTEXITCODE -ne 0) {
  throw "signtool sign failed with exit code $LASTEXITCODE"
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($MsixPath)
try {
  $names = @($zip.Entries | ForEach-Object { $_.FullName })
  if (-not ($names | Where-Object { $_ -match '(^|[\\/])AppxManifest\.xml$' })) {
    throw "MSIX package is missing AppxManifest.xml"
  }
  if (-not ($names | Where-Object { $_ -match '(^|[\\/])AppxSignature\.p7x$' })) {
    throw "MSIX package is missing AppxSignature.p7x"
  }
} finally {
  $zip.Dispose()
}

if (-not [string]::IsNullOrWhiteSpace($env:MSIX_CERT_PUBLIC_PATH) -and (Test-Path -LiteralPath $env:MSIX_CERT_PUBLIC_PATH)) {
  $certOut = Join-Path (Split-Path -Parent $MsixPath) "pi-cable-msix-cert.cer"
  Copy-Item -LiteralPath $env:MSIX_CERT_PUBLIC_PATH -Destination $certOut -Force
}

$hash = (Get-FileHash -LiteralPath $MsixPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Host "Signed MSIX: $MsixPath"
Write-Host "SHA256: $hash"
