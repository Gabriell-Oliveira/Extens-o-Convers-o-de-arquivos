# Remove tudo o que o instalar.ps1 criou.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'comum.ps1')

Write-Host ''
Write-Host '=== Conversor de Arquivos - remoção do auxiliar ===' -ForegroundColor Cyan
foreach ($r in $REG_KEYS) {
  if (Test-Path -Path $r.chave) { Remove-Item -Path $r.chave -Force; Write-Host "  [OK] Removido do $($r.nome)" -ForegroundColor Green }
  else { Write-Host "  [--] Não estava registrado no $($r.nome)" }
}
$manifest = Join-Path $PSScriptRoot "$HOST_NAME.json"
if (Test-Path -LiteralPath $manifest) { Remove-Item -LiteralPath $manifest -Force; Write-Host '  [OK] Manifesto apagado' -ForegroundColor Green }
if (Test-Path -LiteralPath $BASE) {
  try { Remove-Item -LiteralPath $BASE -Recurse -Force; Write-Host "  [OK] Pasta temporária apagada ($BASE)" -ForegroundColor Green }
  catch { Write-Host "  [!]  Não foi possível apagar $BASE (algum arquivo em uso?)" -ForegroundColor Yellow }
}
Write-Host ''
Write-Host 'Auxiliar removido. A extensão continua funcionando (Fase 1); só a conversão de Office fica indisponível.'
