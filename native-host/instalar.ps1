# Registra o auxiliar para o Chrome e o Edge (somente no seu usuário, sem administrador).
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'comum.ps1')

function Ok($t)    { Write-Host "  [OK] $t" -ForegroundColor Green }
function Aviso($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Erro($t)  { Write-Host "  [X]  $t" -ForegroundColor Red }

Write-Host ''
Write-Host '=== Conversor de Arquivos - instalação do auxiliar (Fase 2) ===' -ForegroundColor Cyan
Write-Host ''

$hostBat  = Join-Path $PSScriptRoot 'conversor_host.bat'
$manifest = Join-Path $PSScriptRoot "$HOST_NAME.json"
if (-not (Test-Path -LiteralPath $hostBat)) { Erro "Arquivo não encontrado: $hostBat"; exit 1 }

# 1. Desbloqueia os arquivos (se a pasta veio de um ZIP baixado, o Windows marca como "da internet")
Get-ChildItem -LiteralPath $PSScriptRoot -File | ForEach-Object { try { Unblock-File -LiteralPath $_.FullName } catch { } }

# 2. Manifesto do auxiliar: diz ao navegador QUAL programa abrir e QUAL extensão pode usá-lo
$json = [ordered]@{
  name            = $HOST_NAME
  description     = 'Auxiliar do Conversor de Arquivos (LibreOffice)'
  path            = $hostBat
  type            = 'stdio'
  allowed_origins = @("chrome-extension://$EXTENSION_ID/")
} | ConvertTo-Json
[System.IO.File]::WriteAllText($manifest, $json, (New-Object System.Text.UTF8Encoding($false)))  # sem BOM
Ok "Manifesto criado: $manifest"

# 3. Registro (HKCU)
foreach ($r in $REG_KEYS) {
  [void](New-Item -Path $r.chave -Force)
  Set-Item -Path $r.chave -Value $manifest
  Ok "Registrado para o $($r.nome)"
}

# 4. LibreOffice
$s = Find-Soffice
if ($s.path) {
  $tipo = @{ portable = 'Portable (dentro da pasta)'; instalado = 'instalado no Windows'; personalizado = 'caminho personalizado' }[$s.source]
  Ok "LibreOffice encontrado ($tipo): $($s.path)"
} else {
  Aviso 'LibreOffice NÃO encontrado. Escolha uma opção:'
  Write-Host '       a) Instale pelo site oficial: https://www.libreoffice.org/download/'
  Write-Host "       b) Ou extraia o LibreOffice Portable em: $(Join-Path $PSScriptRoot 'libreoffice')"
}

# 5. Autoteste: inicia o auxiliar exatamente como o navegador faria e envia um "ping"
try {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $hostBat
  $psi.Arguments = "chrome-extension://$EXTENSION_ID/"
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $body = [System.Text.Encoding]::UTF8.GetBytes('{"cmd":"ping"}')
  $in = $p.StandardInput.BaseStream
  $in.Write([BitConverter]::GetBytes([int]$body.Length), 0, 4); $in.Write($body, 0, $body.Length); $in.Close()
  $ms = New-Object System.IO.MemoryStream
  $copy = $p.StandardOutput.BaseStream.CopyToAsync($ms)
  $errTask = $p.StandardError.ReadToEndAsync()
  if (-not $p.WaitForExit(20000)) { $p.Kill(); throw 'o auxiliar não respondeu em 20 s' }
  [void]$copy.Wait(5000)
  $out = $ms.ToArray()
  if ($out.Length -lt 5) { throw "resposta vazia. $($errTask.Result)" }
  $n = [BitConverter]::ToInt32($out, 0)
  $resp = [System.Text.Encoding]::UTF8.GetString($out, 4, $n) | ConvertFrom-Json
  if ($resp.type -ne 'pong') { throw "resposta inesperada: $($resp | ConvertTo-Json -Compress)" }
  Ok "Autoteste do auxiliar: respondeu (versão $($resp.version))"
} catch {
  Erro "Autoteste falhou: $_"
  Write-Host '       Verifique se o PowerShell não está bloqueado por política da empresa/antivírus.'
}

Write-Host ''
Write-Host 'Pronto! Recarregue a aba do Conversor de Arquivos e abra "Word/Excel/PowerPoint para PDF".' -ForegroundColor Cyan
Write-Host 'Se mover esta pasta de lugar, rode o instalar.bat de novo.'
