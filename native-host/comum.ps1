# Funções compartilhadas pelo auxiliar e pelo instalador.

$HOST_NAME = 'com.conversor_arquivos.office'
$EXTENSION_ID = 'jkhladaafcmckibfiiblblllifjddbjb'
$BASE = Join-Path $env:TEMP 'conversor-office'   # pasta de trabalho temporária

# Chaves do Registro onde cada navegador procura auxiliares (HKCU = só o seu usuário, sem admin)
$REG_KEYS = @(
  @{ nome = 'Google Chrome';  chave = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HOST_NAME" },
  @{ nome = 'Microsoft Edge'; chave = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HOST_NAME" }
)

<#
  Procura o soffice.exe nesta ordem:
    1. variável de ambiente CONVERSOR_SOFFICE (caminho personalizado)
    2. LibreOffice Portable dentro de native-host\libreoffice\
    3. LibreOffice instalado (Registro e Arquivos de Programas)
  Retorna @{ path = '...'; source = 'personalizado' | 'portable' | 'instalado' } ou path = $null.
#>
function Find-Soffice {
  if ($env:CONVERSOR_SOFFICE -and (Test-Path -LiteralPath $env:CONVERSOR_SOFFICE)) {
    return @{ path = $env:CONVERSOR_SOFFICE; source = 'personalizado' }
  }

  $portableRoot = Join-Path $PSScriptRoot 'libreoffice'
  foreach ($rel in @('App\libreoffice\program\soffice.exe', 'program\soffice.exe', 'LibreOfficePortable\App\libreoffice\program\soffice.exe')) {
    $p = Join-Path $portableRoot $rel
    if (Test-Path -LiteralPath $p) { return @{ path = $p; source = 'portable' } }
  }
  if (Test-Path -LiteralPath $portableRoot) {
    try {
      $f = Get-ChildItem -LiteralPath $portableRoot -Filter 'soffice.exe' -Recurse -Depth 5 -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($f) { return @{ path = $f.FullName; source = 'portable' } }
    } catch { }
  }

  foreach ($k in @('HKLM:\SOFTWARE\LibreOffice\UNO\InstallPath', 'HKLM:\SOFTWARE\WOW6432Node\LibreOffice\UNO\InstallPath', 'HKCU:\SOFTWARE\LibreOffice\UNO\InstallPath')) {
    try {
      $dir = (Get-ItemProperty -LiteralPath $k -ErrorAction Stop).'(default)'
      if ($dir) {
        $p = Join-Path $dir 'soffice.exe'
        if (Test-Path -LiteralPath $p) { return @{ path = $p; source = 'instalado' } }
      }
    } catch { }
  }
  foreach ($pf in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
    if (-not $pf) { continue }
    $p = Join-Path $pf 'LibreOffice\program\soffice.exe'
    if (Test-Path -LiteralPath $p) { return @{ path = $p; source = 'instalado' } }
  }
  return @{ path = $null; source = $null }
}
