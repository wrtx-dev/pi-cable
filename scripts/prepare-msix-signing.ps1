# 为 MSIX 准备代码签名证书并写入 GitHub Actions 环境变量。
#
# 若提供 WINDOWS_CERT_PFX_BASE64 / WINDOWS_CERT_PASSWORD（仓库 secrets），使用正式证书；
# 否则生成一次性自签名证书（用于 CI 产出可安装测试的 MSIX，并上传公钥证书）。
param(
  [string]$CertBase64 = "",
  [string]$CertPassword = "",
  [string]$IdentityName = ""
)
$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($CertBase64)) { $CertBase64 = $env:PFX_BASE64 }
if ([string]::IsNullOrWhiteSpace($CertPassword)) { $CertPassword = $env:PFX_PASSWORD }
if ([string]::IsNullOrWhiteSpace($IdentityName)) { $IdentityName = $env:IDENTITY_NAME }

$publisher = "CN=Pi Cable"
$pfxPath = Join-Path $env:RUNNER_TEMP "pi-cable-msix.pfx"
$cerPath = Join-Path $env:RUNNER_TEMP "pi-cable-msix-cert.cer"

if (-not [string]::IsNullOrWhiteSpace($CertBase64)) {
  if ([string]::IsNullOrWhiteSpace($CertPassword)) {
    throw "WINDOWS_CERT_PASSWORD is required when WINDOWS_CERT_PFX_BASE64 is set"
  }
  [System.IO.File]::WriteAllBytes($pfxPath, [Convert]::FromBase64String($CertBase64))
  $cert = New-Object -TypeName System.Security.Cryptography.X509Certificates.X509Certificate2 -ArgumentList @($pfxPath, $CertPassword)
  $publisher = $cert.Subject
  [System.IO.File]::WriteAllBytes($cerPath, $cert.RawData)
  Write-Host "Using provided code-signing certificate: $publisher"
} else {
  if ([string]::IsNullOrWhiteSpace($CertPassword)) {
    $CertPassword = [Guid]::NewGuid().ToString("N") + "Aa1!"
  }
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $publisher `
    -FriendlyName "Pi Cable MSIX self-signed (CI)" `
    -CertStoreLocation "Cert:\CurrentUser\My" `
    -NotAfter (Get-Date).AddYears(1)
  $securePassword = ConvertTo-SecureString -String $CertPassword -Force -AsPlainText
  Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $securePassword | Out-Null
  Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null
  Write-Host "Using generated self-signed code-signing certificate: $publisher"
}

if ([string]::IsNullOrWhiteSpace($IdentityName)) {
  $IdentityName = "com.picable.app"
}

function Add-GitHubEnv([string]$Key, [string]$Value) {
  $line = "$Key=$Value`n"
  [System.IO.File]::AppendAllText($env:GITHUB_ENV, $line, (New-Object System.Text.UTF8Encoding -ArgumentList $false))
}

Add-GitHubEnv "MSIX_PUBLISHER" $publisher
Add-GitHubEnv "MSIX_IDENTITY_NAME" $IdentityName
Add-GitHubEnv "MSIX_CERT_PATH" $pfxPath
Add-GitHubEnv "MSIX_CERT_PASSWORD" $CertPassword
Add-GitHubEnv "MSIX_CERT_PUBLIC_PATH" $cerPath
